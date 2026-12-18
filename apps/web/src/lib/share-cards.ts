// Pure helpers behind share cards and shared links: origin resolution, ?ref= handling and the shaping of
// card data (so the OG image routes only lay out). No I/O; unit-tested in share-cards.test.ts.
import { DISPLAY_NAME_RE } from "./validation";

/** Cookie that carries a share-link referrer from the landing page to sign-up (30 days). */
export const REF_COOKIE = "alg_ref";
export const REF_COOKIE_MAX_AGE_S = 30 * 24 * 3600;

/** The site's public origin: BETTER_AUTH_URL when set, else the request's forwarded host, else localhost. */
export function resolveOrigin(opts: { envUrl?: string | null; host?: string | null; proto?: string | null }): string {
  for (const candidate of [opts.envUrl, opts.host ? `${opts.proto === "http" || opts.proto === "https" ? opts.proto : "https"}://${opts.host}` : null]) {
    if (!candidate) continue;
    try {
      const u = new URL(candidate);
      if (u.protocol === "http:" || u.protocol === "https:") return u.origin;
    } catch {
      // try the next candidate
    }
  }
  return "http://localhost:3000";
}

/** A valid display name from a `?ref=` value, else null. */
export function sanitizeRef(raw: unknown): string | null {
  const v = Array.isArray(raw) ? raw[0] : raw;
  return typeof v === "string" && DISPLAY_NAME_RE.test(v) ? v : null;
}

/** Adds `?ref=<name>` (or `&ref=`) to a site path. Leaves the path alone without a valid name; replaces an existing ref. */
export function withRef(path: string, refName: string | null | undefined): string {
  const ref = sanitizeRef(refName);
  if (!ref) return path;
  const [base, hash = ""] = path.split("#", 2) as [string, string?];
  const [p, qs = ""] = base.split("?", 2) as [string, string?];
  const params = new URLSearchParams(qs);
  params.set("ref", ref);
  return `${p}?${params.toString()}${hash ? `#${hash}` : ""}`;
}

export const clip = (s: string, max: number): string => (s.length <= max ? s : `${s.slice(0, Math.max(0, max - 1)).trimEnd()}\u2026`);

export const coinsShort = (n: number): string => n.toLocaleString("en-US");
export const signedCoins = (n: number): string => `${n > 0 ? "+" : n < 0 ? "-" : ""}${Math.abs(n).toLocaleString("en-US")}`;
export const americanText = (n: number): string => (n > 0 ? `+${n}` : String(n));

/** American odds for a decimal multiplier (payout / stake), rounded; null when it is not above even money's floor. */
export function americanFromMultiplier(mult: number): number | null {
  if (!Number.isFinite(mult) || mult <= 1) return null;
  return mult >= 2 ? Math.round((mult - 1) * 100) : Math.round(-100 / (mult - 1));
}

export type Stamp = "WON" | "LOST" | "PUSH" | "OPEN" | "VOID" | "CLOSED";
export const STAMP_TONE: Record<Stamp, "win" | "loss" | "neutral"> = { WON: "win", LOST: "loss", PUSH: "neutral", OPEN: "neutral", VOID: "neutral", CLOSED: "neutral" };

export interface BetCardInput {
  status: "open" | "won" | "lost" | "push" | "void" | "closed";
  kind: "standard" | "sgp" | "teaser" | "future";
  stake: number;
  potentialPayout: number;
  payout: number | null;
  legs: { eventLabel: string; pickLabel: string; marketLabel: string; americanOdds: number; result: string }[];
}

export interface BetCardData {
  stamp: Stamp;
  title: string;
  legs: { pick: string; event: string; odds: string; result: string }[];
  moreLegs: number;
  stake: string;
  /** "PAID" / "TO PAY" / "RETURNED" */
  payoutLabel: string;
  payout: string;
  /** Net winnings, signed, only when won or closed with a gain */
  net: string | null;
  combinedOdds: string | null;
}

const MAX_CARD_LEGS = 4;

/** What a bet card shows; never includes a balance. */
export function shapeBetCard(b: BetCardInput): BetCardData {
  const stamp: Stamp = b.status === "won" ? "WON" : b.status === "lost" ? "LOST" : b.status === "push" ? "PUSH" : b.status === "void" ? "VOID" : b.status === "closed" ? "CLOSED" : "OPEN";
  const n = b.legs.length;
  const title = b.kind === "sgp" ? "Same-game parlay" : b.kind === "teaser" ? (n > 1 ? `${n}-leg teaser` : "Teaser") : b.kind === "future" ? "Futures bet" : n > 1 ? `${n}-leg parlay` : "Single";
  const settledPayout = b.payout ?? 0;
  const payoutLabel = b.status === "open" ? "TO PAY" : b.status === "won" || b.status === "closed" ? "PAID" : b.status === "lost" ? "PAYOUT" : "RETURNED";
  const payout = b.status === "open" ? b.potentialPayout : b.status === "lost" ? 0 : b.status === "push" || b.status === "void" ? (b.payout ?? b.stake) : settledPayout;
  const net = (b.status === "won" || b.status === "closed") && settledPayout - b.stake > 0 ? settledPayout - b.stake : null;
  return {
    stamp,
    title,
    legs: b.legs.slice(0, MAX_CARD_LEGS).map((l) => ({ pick: clip(l.pickLabel, 34), event: clip(l.eventLabel, 40), odds: americanText(l.americanOdds), result: l.result })),
    moreLegs: Math.max(0, n - MAX_CARD_LEGS),
    stake: coinsShort(b.stake),
    payoutLabel,
    payout: coinsShort(payout),
    net: net === null ? null : signedCoins(net),
    combinedOdds: n > 1 ? (() => { const a = americanFromMultiplier(b.potentialPayout / Math.max(1, b.stake)); return a === null ? null : americanText(a); })() : null,
  };
}

export interface RecapCardInput {
  profit: number | null;
  rank: number | null;
  rankedOf: number;
  biggestHit: { profit: number; pickLabel: string } | null;
  biggestParlay: { profit: number; legs: number } | null;
  favouriteTeam: string | null;
  record: { won: number; lost: number; push: number };
}

export interface RecapCardData {
  profit: string;
  profitPositive: boolean;
  rank: string;
  rankSub: string;
  record: string;
  bestHit: string;
  bestHitSub: string;
  biggestParlay: string;
  biggestParlaySub: string;
  favouriteTeam: string;
}

export function shapeRecapCard(r: RecapCardInput): RecapCardData {
  return {
    profit: r.profit === null ? "-" : signedCoins(r.profit),
    profitPositive: r.profit !== null && r.profit > 0,
    rank: r.rank === null ? "Unranked" : `#${r.rank}`,
    rankSub: r.rank === null ? "play more to rank" : `of ${r.rankedOf}`,
    record: `${r.record.won}-${r.record.lost}-${r.record.push}`,
    bestHit: r.biggestHit ? signedCoins(r.biggestHit.profit) : "None yet",
    bestHitSub: r.biggestHit ? clip(r.biggestHit.pickLabel, 26) : "a hit is coming",
    biggestParlay: r.biggestParlay ? signedCoins(r.biggestParlay.profit) : "None yet",
    biggestParlaySub: r.biggestParlay ? `${r.biggestParlay.legs}-leg parlay` : "build one",
    favouriteTeam: r.favouriteTeam ? clip(r.favouriteTeam, 24) : "Undecided",
  };
}

/** "12.4% of players" -> "12.4%"; null when there is no data. */
export function rarityPercentText(label: string | undefined): string | null {
  const m = label?.match(/^(<?[\d.]+%)/);
  return m ? m[1]! : null;
}

/** "X% of players have this" line for the achievement card. */
export function rarityLine(label: string | undefined): string {
  const p = rarityPercentText(label);
  return p ? `${p} of players have this` : "Be one of the first to earn it";
}

/** Most frequent value (ties: first seen), null for none. */
export function mostFrequent(values: string[]): string | null {
  const counts = new Map<string, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  let best: string | null = null;
  let n = 0;
  for (const [v, c] of counts) if (c > n) { best = v; n = c; }
  return best;
}
