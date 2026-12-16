// Social loops (tail / fade, reactions, activity). Pure: no I/O.
import type { MarketType, SelectionSide, SportEvent } from "./types";

export type TailMode = "tail" | "fade";
export const TAIL_MODES: readonly TailMode[] = ["tail", "fade"];

/** The parts of a pick needed to flip it. */
export interface PickRef {
  marketType: MarketType;
  side: SelectionSide;
  line: number | null;
}

export function oppositeSide(side: SelectionSide): SelectionSide {
  switch (side) {
    case "home":
      return "away";
    case "away":
      return "home";
    case "over":
      return "under";
    case "under":
      return "over";
  }
}

/**
 * The other side of a pick: home<->away (moneyline, spread) and over<->under (totals, props).
 * Spread lines flip sign (home -3.5 -> away +3.5); a total / prop line is shared by both sides.
 * This is the *nominal* opposite; the price actually offered comes from the market's current selection.
 */
export function oppositeSelection<T extends PickRef>(pick: T): { marketType: MarketType; side: SelectionSide; line: number | null } {
  const side = oppositeSide(pick.side);
  if (pick.marketType === "spread" && pick.line !== null) {
    const flipped = -pick.line;
    return { marketType: pick.marketType, side, line: flipped === 0 ? 0 : flipped };
  }
  return { marketType: pick.marketType, side, line: pick.line };
}

/** True when every event is still scheduled and has not started: the only time a pick can be tailed or faded. */
export function allEventsUpcoming(events: Pick<SportEvent, "status" | "startsAt">[], now: Date): boolean {
  return events.length > 0 && events.every((e) => e.status === "scheduled" && e.startsAt.getTime() > now.getTime());
}

export interface LegKey {
  eventId: string;
  marketId: string;
  side: SelectionSide;
}

const keyOf = (l: LegKey) => `${l.eventId}|${l.marketId}|${l.side}`;

/**
 * Checks a new slip really is a tail (same picks) or fade (every pick flipped) of the original bet.
 * Order does not matter; the leg sets must match exactly, so attribution cannot be claimed for an
 * unrelated slip.
 */
export function matchesTailOrigin(original: LegKey[], next: LegKey[], mode: TailMode): boolean {
  if (original.length === 0 || original.length !== next.length) return false;
  const expected = new Set(original.map((l) => keyOf(mode === "tail" ? l : { ...l, side: oppositeSide(l.side) })));
  if (expected.size !== original.length) return false;
  return next.every((l) => expected.has(keyOf(l))) && new Set(next.map(keyOf)).size === next.length;
}

// --- Reactions ---------------------------------------------------------------

/** Fixed, emoji-free set; each is rendered as an inline SVG icon in the web app. */
export const REACTION_KINDS = ["fire", "clap", "laugh", "ice"] as const;
export type ReactionKind = (typeof REACTION_KINDS)[number];
export const REACTION_LABEL: Record<ReactionKind, string> = { fire: "Fire", clap: "Clap", laugh: "Laugh", ice: "Ice cold" };
export const REACTION_TARGETS = ["activity", "bet"] as const;
export type ReactionTarget = (typeof REACTION_TARGETS)[number];

// --- Activity ----------------------------------------------------------------

export const ACTIVITY_KINDS = ["bet_win", "bet_loss", "duel_result", "tournament_finish", "achievement", "group_join"] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];

/** A settled win this big (profit, coins) or a parlay of at least this many legs is feed-worthy. */
export const NOTABLE_WIN_PROFIT = 1_000;
export const NOTABLE_PARLAY_LEGS = 3;
/** A settled loss this big (stake, coins) is feed-worthy. */
export const NOTABLE_LOSS_STAKE = 500;
/** Tournament finishes at or above this rank (and among at least FEED_MIN_TOURNEY_ENTRANTS) are recorded. */
export const FEED_TOURNAMENT_TOP = 3;
export const FEED_MIN_TOURNEY_ENTRANTS = 4;

export interface SettledBetSummary {
  status: "won" | "lost" | "push" | "void";
  stake: number;
  payout: number;
  legCount: number;
  /** Best leg price for a single, used to flag long shots */
  singleOdds?: number | null;
}

/** Which feed item (if any) a settled bet deserves. Pushes and voids are never news. */
export function activityKindForBet(b: SettledBetSummary): "bet_win" | "bet_loss" | null {
  if (b.status === "won") {
    const profit = b.payout - b.stake;
    if (b.legCount >= NOTABLE_PARLAY_LEGS || profit >= NOTABLE_WIN_PROFIT || (b.legCount === 1 && (b.singleOdds ?? 0) >= 500)) return "bet_win";
    return null;
  }
  if (b.status === "lost" && b.stake >= NOTABLE_LOSS_STAKE) return "bet_loss";
  return null;
}

/** Opaque cursor for feed pagination: `${occurredAtMs}_${id}`. */
export function encodeFeedCursor(c: { occurredAt: Date; id: string }): string {
  return `${c.occurredAt.getTime()}_${c.id}`;
}
export function decodeFeedCursor(raw: string): { occurredAt: Date; id: string } | null {
  const m = /^(\d{1,15})_([A-Za-z0-9_.:-]{1,128})$/.exec(raw);
  if (!m) return null;
  const ms = Number(m[1]);
  return Number.isSafeInteger(ms) ? { occurredAt: new Date(ms), id: m[2]! } : null;
}
