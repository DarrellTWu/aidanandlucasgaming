import {
  FUTURES_MIN_PROB,
  FUTURES_OVERROUND,
  futuresMarketId,
  futuresSelectionId,
  futuresTitle,
  noVigProbabilities,
  seasonBounds,
  seasonIdFor,
  type EventStatus,
  type FuturesMarketSnapshot,
  type FuturesResult,
  type League,
  type LiveState,
  type Market,
  type PlayerStatLine,
  type PropType,
  type Selection,
  type SportEvent,
} from "@alg/core";
import type { LegProbabilityQuery, OddsProvider, ProviderSnapshot } from "./provider";
import { rngFor, sha256Hex, type Rng } from "./prng";

// Every output of this provider is a pure function of (seed, event id, now) — plus the
// requested window for listEvents. There is no mutable state (only memo caches), so call order never matters.
//
// The seed is a secret: whoever holds it can compute every result in advance (ADR 0003). Event and futures ids
// carry a short fingerprint of the seed (`seedFingerprint`), so after a seed rotation an old id can never be
// resolved against a different matchup: the provider reports it as retired instead (`isRetiredEventId`).

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** Fictional names only. Deliberately avoids real NFL/NBA nicknames and real cities' teams. */
const TEAM_NAMES: Record<League, readonly string[]> = {
  NFL: [
    "Harbor City Riptide",
    "Neon Valley Voltwolves",
    "Glacier Peak Yetis",
    "Desert Mesa Scorpions",
    "Foggy Pier Pufferfish",
    "Redwood Ridge Lumberjacks",
    "Capital Dome Sentinels",
    "Sunset Strip Sidewinders",
    "Iron Bay Anchors",
    "Mammoth Springs Muskrats",
    "Cloudtop Condors",
    "Velvet Harbor Octopi",
    "Northwind Narwhals",
    "Copper Canyon Badgers",
    "Lantern Falls Hedgehogs",
    "Ember Bluff Dragonflies",
  ],
  NBA: [
    "Moonlit Marsh Frogs",
    "Stardust Comets",
    "Gravity Falls Gizmos",
    "Rustbelt Rocketeers",
    "Salt Flats Saguaros",
    "Pinecrest Porcupines",
    "Tidewater Turtles",
    "Ironbridge Blacksmiths",
    "Fog Harbor Ferries",
    "Crystal Cave Bats",
    "Solar Flare Foxes",
    "Prairie Storm Bison",
    "Marigold Mountain Mongooses",
    "Sugar Maple Syrups",
    "Silverfin Swordfish",
    "Orchard Hill Owls",
  ],
};

/** Fictional teams per league, for fandom picks. `id` is a stable slug of the name. */
export const SIM_TEAMS: Record<League, readonly { id: string; name: string }[]> = {
  NFL: TEAM_NAMES.NFL.map((name) => ({ id: name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""), name })),
  NBA: TEAM_NAMES.NBA.map((name) => ({ id: name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""), name })),
};

const LEAGUE_CONFIG: Record<
  League,
  {
    prefix: string;
    homeAdvantage: number;
    marginSd: number;
    ratingSd: number;
    paceSd: number;
    baseTotal: number;
    totalSd: number;
    durationMs: number;
  }
> = {
  NFL: {
    prefix: "nfl",
    homeAdvantage: 2,
    marginSd: 13.5,
    ratingSd: 4,
    paceSd: 1.5,
    baseTotal: 44,
    totalSd: 10,
    durationMs: 3 * HOUR_MS + 15 * MINUTE_MS,
  },
  NBA: {
    prefix: "nba",
    homeAdvantage: 2.5,
    marginSd: 12,
    ratingSd: 5,
    paceSd: 3,
    baseTotal: 224,
    totalSd: 17,
    durationMs: 2 * HOUR_MS + 30 * MINUTE_MS,
  },
};

/** Exported so tests can assert core's SGP model mirrors the feed. */
export const SIM_LEAGUE_CONFIG = LEAGUE_CONFIG;

const LEAGUES: readonly League[] = ["NFL", "NBA"];
const BOOK_OVERROUND = 1.045; // ~4.5% total vig on the moneyline, split proportionally
const PROB_MIN = 0.1; // keeps favourite prices inside a sane range
const PROB_MAX = 0.9;
const ODDS_DRIFT_BUCKET_MS = 6 * HOUR_MS;
const MAX_DRIFT_CENTS = 10;
const CANCEL_RATE = 1 / 200;

/** `sim-<league>-<seed fingerprint>-<YYYY-MM-DD>-<index>`; ids from before fingerprints had no `<fp>-` part. */
const ID_PATTERN = /^sim-(nba|nfl)-(?:([0-9a-f]{6})-)?(\d{4}-\d{2}-\d{2})-(\d+)$/;
const FUTURES_ID_PATTERN = /^fut-(nba|nfl)-wins-(?:([0-9a-f]{6})-)?(\d{4}-\d{2})$/;
const FINGERPRINT_HEX = 6;

const fingerprints = new Map<string, string>();
/** First 6 hex characters of SHA-256(seed): identifies the seed in ids without revealing it. */
export function seedFingerprint(seed: string): string {
  let fp = fingerprints.get(seed);
  if (fp === undefined) {
    fp = sha256Hex(seed).slice(0, FINGERPRINT_HEX);
    fingerprints.set(seed, fp);
  }
  return fp;
}

interface Fixture {
  id: string;
  league: League;
  index: number;
  homeIdx: number;
  awayIdx: number;
  startsAt: Date;
  homeTeam: string;
  awayTeam: string;
  /** expected home margin in points (rating difference + home advantage) */
  expectedMargin: number;
  expectedTotal: number;
  cancelled: boolean;
}

// ---------- small math helpers ----------

function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}

/** Abramowitz & Stegun 7.1.26 (max abs error ~1.5e-7). */
function erf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const poly =
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t;
  return sign * (1 - poly * Math.exp(-ax * ax));
}

function normalCdf(z: number): number {
  return 0.5 * (1 + erf(z / Math.SQRT2));
}

function round5(x: number): number {
  return Math.round(x / 5) * 5;
}

/** Probability (0,1) -> American odds, rounded to nearest 5. Never inside (-100, 100). */
function toAmerican(prob: number): number {
  if (prob >= 0.5) return -round5((100 * prob) / (1 - prob));
  return round5((100 * (1 - prob)) / prob);
}

function shuffled(rng: Rng, n: number): number[] {
  const a = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

// ---------- time helpers ----------

function dayStartMs(ms: number): number {
  return Math.floor(ms / DAY_MS) * DAY_MS;
}

function isoDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** Start times (minutes after UTC midnight) of the league's games on this day. */
function slotMinutes(league: League, dayMs: number): number[] {
  if (league === "NBA") return [0, 60, 120, 210]; // 00:00, 01:00, 02:00, 03:30
  const dow = new Date(dayMs).getUTCDay();
  if (dow === 0) return [17 * 60, 17 * 60, 20 * 60 + 25, 20 * 60 + 25]; // Sunday
  if (dow === 1 || dow === 5) return [15]; // Monday and Friday 00:15
  return [];
}

// ---------- fixtures ----------

function teamProfile(seed: string, league: League, idx: number): { rating: number; pace: number } {
  const cfg = LEAGUE_CONFIG[league];
  const rating = clamp(
    rngFor(`${seed}|rating|${league}|${idx}`).normal(0, cfg.ratingSd),
    -2 * cfg.ratingSd,
    2 * cfg.ratingSd,
  );
  const pace = clamp(
    rngFor(`${seed}|pace|${league}|${idx}`).normal(0, cfg.paceSd),
    -2 * cfg.paceSd,
    2 * cfg.paceSd,
  );
  return { rating, pace };
}

/** All fixtures of one league on one UTC day. Matchups depend only on (seed, league, date). */
function fixturesForDay(seed: string, league: League, dayMs: number): Fixture[] {
  const minutes = slotMinutes(league, dayMs);
  if (minutes.length === 0) return [];
  const cfg = LEAGUE_CONFIG[league];
  const names = TEAM_NAMES[league];
  const dayKey = isoDay(dayMs);
  const order = shuffled(rngFor(`${seed}|matchups|${league}|${dayKey}`), names.length);

  return minutes.map((minute, index) => {
    const homeIdx = order[2 * index]!;
    const awayIdx = order[2 * index + 1]!;
    const home = teamProfile(seed, league, homeIdx);
    const away = teamProfile(seed, league, awayIdx);
    const id = `sim-${cfg.prefix}-${seedFingerprint(seed)}-${dayKey}-${index}`;
    return {
      id,
      league,
      index,
      homeIdx,
      awayIdx,
      startsAt: new Date(dayMs + minute * MINUTE_MS),
      homeTeam: names[homeIdx]!,
      awayTeam: names[awayIdx]!,
      expectedMargin: home.rating - away.rating + cfg.homeAdvantage,
      expectedTotal: cfg.baseTotal + home.pace + away.pace,
      cancelled: rngFor(`${seed}|cancel|${id}`).next() < CANCEL_RATE,
    };
  });
}

/** `fingerprint` is null for a legacy id (issued before ids carried the seed fingerprint). */
function parseEventId(id: string): { league: League; fingerprint: string | null; dayMs: number } | null {
  const m = ID_PATTERN.exec(id);
  if (!m) return null;
  const dayKey = m[3]!;
  const dayMs = Date.parse(`${dayKey}T00:00:00.000Z`);
  if (Number.isNaN(dayMs) || isoDay(dayMs) !== dayKey) return null;
  return { league: m[1] === "nba" ? "NBA" : "NFL", fingerprint: m[2] ?? null, dayMs };
}

/** The fixture behind `id` under `seed`; null for unknown ids and for ids issued under another seed. */
function findFixture(seed: string, id: string): Fixture | null {
  const parsed = parseEventId(id);
  if (!parsed || parsed.fingerprint !== seedFingerprint(seed)) return null;
  return fixturesForDay(seed, parsed.league, parsed.dayMs).find((f) => f.id === id) ?? null;
}

// ---------- status ----------

function statusAt(f: Fixture, nowMs: number): EventStatus {
  if (f.cancelled) return "cancelled";
  const start = f.startsAt.getTime();
  if (nowMs < start) return "scheduled";
  if (nowMs < start + LEAGUE_CONFIG[f.league].durationMs) return "live";
  return "final";
}

// ---------- scoring process (forward simulation) ----------
//
// A game is generated forward, one scoring step at a time, from i.i.d. per-step outcomes; the final score is
// where the path ends (plus an overtime tie-break). Nothing in play is derived from the final score, and the
// live model prices the remaining steps from the exact distribution of that same process (convolution of the
// per-step table), using the same step count the displayed score uses. So the visible live state carries no
// information the price does not already use (audit D-01/L-01/P-01).
//
// The per-step table is solved per fixture so that, over a full game, margin and total have exactly the mean
// (expectedMargin, expectedTotal) and standard deviation (marginSd, totalSd) the pregame markets assume.

/** Scoring steps per game. NBA: one per game minute. NFL: four "drives" per quarter. */
const LIVE_STEPS: Record<League, number> = { NBA: 48, NFL: 16 };
/** Points the overtime winner adds to a game tied after regulation. */
const OT_POINTS: Record<League, number> = { NBA: 2, NFL: 3 };
/** NFL only: share of regulation ties that are still tied after overtime (the game ends a tie). */
const NFL_OT_TIE_RATE = 0.1;
/** Live markets suspend in the last 5% of the game. */
const LIVE_SUSPEND_ELAPSED = 0.95;

interface StepOutcome {
  /** points the home / away side adds in this step */
  h: number;
  a: number;
  p: number;
}

/** Per-step targets: mean and variance of total (T) and margin (M) for one step of a game. */
function stepTargets(f: Fixture): { n: number; mT: number; mM: number; vT: number; vM: number } {
  const cfg = LEAGUE_CONFIG[f.league];
  const n = LIVE_STEPS[f.league];
  return {
    n,
    mT: f.expectedTotal / n,
    mM: f.expectedMargin / n,
    vT: (cfg.totalSd * cfg.totalSd) / n,
    vM: (cfg.marginSd * cfg.marginSd) / n,
  };
}

/**
 * NBA step: each side scores 0, 2 or 3 of its own (independently), and with probability `s` both sides add 2
 * (a shared pace component, which gives total and margin their different spreads).
 */
function nbaStepTable(f: Fixture): StepOutcome[] {
  const { mT, mM, vT, vM } = stepTargets(f);
  // Shared component 2*Bern(s) on both sides adds 16 s(1-s) to Var(T) and nothing to Var(M).
  const c = clamp((vT - vM) / 4, 0, 1);
  const s = (1 - Math.sqrt(1 - c)) / 2;
  const own = (mean: number): [number, number][] => {
    // points in {0, 2, 3} with mean mu and variance vM/2: 2a + 3b = mu, 4a + 9b = vM/2 + mu^2
    const mu = mean - 2 * s;
    const b = clamp((vM / 2 + mu * mu - 2 * mu) / 3, 0, 1);
    const a = clamp((mu - 3 * b) / 2, 0, 1 - b);
    return [
      [0, 1 - a - b],
      [2, a],
      [3, b],
    ];
  };
  const home = own((mT + mM) / 2);
  const away = own((mT - mM) / 2);
  const out: StepOutcome[] = [];
  for (const [shared, ps] of [
    [0, 1 - s],
    [2, s],
  ] as const)
    for (const [h, ph] of home) for (const [a, pa] of away) out.push({ h: h + shared, a: a + shared, p: ps * ph * pa });
  return out;
}

/**
 * NFL step ("drive"): at most one side scores, a field goal (3) or a touchdown (7), except that with
 * probability `both` each side kicks a field goal. One scorer per step is what makes the margin spread wider
 * than the total spread (negative covariance between the sides).
 */
function nflStepTable(f: Fixture): StepOutcome[] {
  const { mT, mM, vT, vM } = stepTargets(f);
  const eM2 = vM + mM * mM; // E[M^2] = (single-side scoring rate) x E[X^2]
  const both = clamp((vT + mT * mT - eM2) / 36, 0, 0.5); // E[T^2] - E[M^2] = 36 x P(both kick)
  const single = mT - 6 * both; // single-side rate x E[X]
  const ratio = eM2 / single; // E[X^2] / E[X] for X in {3, 7}: (9 + 40 td) / (3 + 4 td)
  const td = clamp((3 * ratio - 9) / (40 - 4 * ratio), 0, 1);
  const ex = 3 + 4 * td;
  const rate = clamp(single / ex, 0, 1 - both);
  const diff = clamp(mM / ex, -rate, rate); // P(home scores) - P(away scores)
  const ph = (rate + diff) / 2;
  const pa = (rate - diff) / 2;
  return [
    { h: 0, a: 0, p: 1 - rate - both },
    { h: 3, a: 0, p: ph * (1 - td) },
    { h: 7, a: 0, p: ph * td },
    { h: 0, a: 3, p: pa * (1 - td) },
    { h: 0, a: 7, p: pa * td },
    { h: 3, a: 3, p: both },
  ];
}

const stepTables = new Map<string, StepOutcome[]>();
function stepTable(f: Fixture): StepOutcome[] {
  const key = `${f.id}|${f.expectedTotal}|${f.expectedMargin}`;
  let t = stepTables.get(key);
  if (!t) {
    t = f.league === "NBA" ? nbaStepTable(f) : nflStepTable(f);
    if (stepTables.size >= 2048) stepTables.delete(stepTables.keys().next().value!);
    stepTables.set(key, t);
  }
  return t;
}

/** Score after `steps` scoring steps of regulation. Only draws those steps: the rest of the game is never touched. */
function regulationScore(seed: string, f: Fixture, steps: number): { home: number; away: number } {
  const table = stepTable(f);
  const rng = rngFor(`${seed}|play|${f.id}`);
  let home = 0;
  let away = 0;
  for (let k = 0; k < steps; k++) {
    let u = rng.next();
    let pick = table[table.length - 1]!;
    for (const o of table) {
      if (u < o.p) {
        pick = o;
        break;
      }
      u -= o.p;
    }
    home += pick.h;
    away += pick.a;
  }
  return { home, away };
}

/** Final score: the end of the regulation path, then overtime if tied. Never changes once final. */
function finalScore(seed: string, f: Fixture): { homeScore: number; awayScore: number } {
  const reg = regulationScore(seed, f, LIVE_STEPS[f.league]);
  let { home, away } = reg;
  if (home === away) {
    const rng = rngFor(`${seed}|ot|${f.id}`);
    const staysTied = f.league === "NFL" && rng.next() < NFL_OT_TIE_RATE;
    if (!staysTied) {
      if (rng.next() < 0.5) home += OT_POINTS[f.league];
      else away += OT_POINTS[f.league];
    }
  }
  return { homeScore: home, awayScore: away };
}

function toSportEvent(seed: string, f: Fixture, nowMs: number): SportEvent {
  const status = statusAt(f, nowMs);
  const score = status === "final" ? finalScore(seed, f) : null;
  return {
    id: f.id,
    league: f.league,
    homeTeam: f.homeTeam,
    awayTeam: f.awayTeam,
    startsAt: f.startsAt,
    status,
    homeScore: score?.homeScore ?? null,
    awayScore: score?.awayScore ?? null,
    playerStats: score ? finalPlayerStats(seed, f, score) : null,
    ...(status === "live" ? { live: liveStateAt(seed, f, nowMs) } : {}),
  };
}

// ---------- live (in-play) ----------

function fractionElapsed(f: Fixture, nowMs: number): number {
  const dur = LEAGUE_CONFIG[f.league].durationMs;
  return clamp((nowMs - f.startsAt.getTime()) / dur, 0, 1);
}

/** Scoring steps completed at `nowMs`. The live score and the live model both use this one clock. */
function stepsDone(f: Fixture, nowMs: number): number {
  const n = LIVE_STEPS[f.league];
  return Math.min(n, Math.floor(fractionElapsed(f, nowMs) * n));
}

function liveStateAt(seed: string, f: Fixture, nowMs: number): LiveState {
  const elapsed = fractionElapsed(f, nowMs);
  const score = regulationScore(seed, f, stepsDone(f, nowMs));
  const minutesTotal = f.league === "NBA" ? 48 : 60;
  const periodMin = minutesTotal / 4;
  const played = elapsed * minutesTotal;
  const period = Math.min(3, Math.floor(played / periodMin));
  const left = Math.max(0, periodMin - (played - period * periodMin));
  const mm = Math.floor(left);
  const ss = Math.floor((left - mm) * 60);
  return {
    homeScore: score.home,
    awayScore: score.away,
    elapsed,
    period: `Q${period + 1}`,
    clock: `${String(mm).padStart(2, "0")}:${String(ss).padStart(2, "0")}`,
  };
}

/** A discrete distribution over integers: `p[i]` is the probability of `i - offset`. */
interface Pmf {
  p: Float64Array;
  offset: number;
}

function pmfAt(d: Pmf, x: number): number {
  return d.p[x + d.offset] ?? 0;
}

/** P(X <= x). */
function pmfCdf(d: Pmf, x: number): number {
  let acc = 0;
  const hi = Math.min(d.p.length - 1, Math.floor(x) + d.offset);
  for (let i = 0; i <= hi; i++) acc += d.p[i]!;
  return Math.min(1, acc);
}

/** Distribution of the sum of `k` i.i.d. steps of `step` (values `v` with probability `p`). */
function convolvePower(step: { v: number; p: number }[], k: number): Pmf {
  const lo = Math.min(0, ...step.map((s) => s.v));
  const hi = Math.max(0, ...step.map((s) => s.v));
  let p = new Float64Array(k * (hi - lo) + 1);
  const offset = -k * lo;
  p[offset] = 1;
  let curLo = offset;
  let curHi = offset;
  for (let i = 0; i < k; i++) {
    const next = new Float64Array(p.length);
    for (let x = curLo; x <= curHi; x++) {
      const px = p[x]!;
      if (px === 0) continue;
      for (const s of step) next[x + s.v] = next[x + s.v]! + px * s.p;
    }
    p = next;
    curLo += lo;
    curHi += hi;
  }
  return { p, offset };
}

function marginal(table: StepOutcome[], key: (o: StepOutcome) => number): { v: number; p: number }[] {
  const m = new Map<number, number>();
  for (const o of table) if (o.p > 0) m.set(key(o), (m.get(key(o)) ?? 0) + o.p);
  return [...m].map(([v, p]) => ({ v, p }));
}

const remainingCache = new Map<string, { total: Pmf; margin: Pmf }>();
/** Exact distribution of the points (total and home margin) still to be scored in the last `k` steps of regulation. */
function remainingDist(f: Fixture, k: number): { total: Pmf; margin: Pmf } {
  const key = `${f.id}|${f.expectedTotal}|${f.expectedMargin}|${k}`;
  let d = remainingCache.get(key);
  if (!d) {
    const table = stepTable(f);
    d = {
      total: convolvePower(marginal(table, (o) => o.h + o.a), k),
      margin: convolvePower(marginal(table, (o) => o.h - o.a), k),
    };
    if (remainingCache.size >= 512) remainingCache.delete(remainingCache.keys().next().value!);
    remainingCache.set(key, d);
  }
  return d;
}

interface LiveModel {
  f: Fixture;
  /** current score (the displayed one) */
  h: number;
  a: number;
  /** scoring steps still to play in regulation */
  k: number;
  suspended: boolean;
}

function liveModel(seed: string, f: Fixture, nowMs: number): LiveModel {
  const done = stepsDone(f, nowMs);
  const score = regulationScore(seed, f, done);
  return {
    f,
    h: score.home,
    a: score.away,
    k: LIVE_STEPS[f.league] - done,
    suspended: fractionElapsed(f, nowMs) >= LIVE_SUSPEND_ELAPSED,
  };
}

/** P(overtime is needed and decides the game) given a regulation tie; the rest of ties stay ties (NFL only). */
function otDecides(f: Fixture): number {
  return f.league === "NFL" ? 1 - NFL_OT_TIE_RATE : 1;
}

/**
 * Probability that the final home margin plus `line` is > 0 (win) and == 0 (push), regulation ties going to
 * overtime. `line` is 0 for the moneyline.
 */
function marginOutcome(m: LiveModel, line: number): { win: number; push: number } {
  const rest = remainingDist(m.f, m.k).margin;
  const cur = m.h - m.a;
  let win = 0;
  let push = 0;
  for (let i = 0; i < rest.p.length; i++) {
    const p = rest.p[i]!;
    if (p === 0) continue;
    const reg = cur + i - rest.offset;
    if (reg !== 0) {
      if (reg + line > 0) win += p;
      else if (reg + line === 0) push += p;
      continue;
    }
    // regulation tie: overtime adds OT_POINTS to one side (half each), or the game stays tied
    const ot = OT_POINTS[m.f.league];
    const decided = otDecides(m.f);
    for (const [margin, q] of [
      [ot, decided / 2],
      [-ot, decided / 2],
      [0, 1 - decided],
    ] as const) {
      if (margin + line > 0) win += p * q;
      else if (margin + line === 0) push += p * q;
    }
  }
  return { win, push };
}

/** Probability the final total is > `line` (win for the over) and == `line` (push). */
function totalOutcome(m: LiveModel, line: number): { over: number; push: number } {
  const rest = remainingDist(m.f, m.k);
  const cur = m.h + m.a;
  // Overtime adds OT_POINTS to the total when regulation ends tied. T and M are treated as independent for
  // this one correction (they are uncorrelated by construction); the effect is at most P(tie) x P(T within OT_POINTS of the line).
  const pTieAdds = pmfAt(rest.margin, -(m.h - m.a)) * otDecides(m.f);
  const ot = OT_POINTS[m.f.league];
  const pRegAbove = (x: number): number => 1 - pmfCdf(rest.total, x - cur); // P(T_reg > x)
  const pRegAt = (x: number): number => pmfAt(rest.total, x - cur);
  const over = (1 - pTieAdds) * pRegAbove(line) + pTieAdds * pRegAbove(line - ot);
  const push = Number.isInteger(line) ? (1 - pTieAdds) * pRegAt(line) + pTieAdds * pRegAt(line - ot) : 0;
  return { over, push };
}

/** Win probability ignoring pushes (a push refunds the stake, so the fair price is set on decided outcomes). */
function decided(win: number, push: number): number {
  const rest = 1 - push;
  return rest > 0 ? clamp(win / rest, 0, 1) : 0.5;
}

/** P(home wins) given the live state, ties after overtime excluded (no clamp). */
function liveHomeWinProb(m: LiveModel): number {
  const { win, push } = marginOutcome(m, 0);
  return decided(win, push);
}

/** P(`side` covers `line`) given the live state, pushes excluded. */
function liveSpreadProb(m: LiveModel, side: "home" | "away", line: number): number {
  if (side === "home") {
    const { win, push } = marginOutcome(m, line);
    return decided(win, push);
  }
  // away covers `line` when away margin + line > 0, i.e. home margin - line < 0
  const { win, push } = marginOutcome(m, -line);
  return decided(1 - win - push, push);
}

function liveOverProb(m: LiveModel, line: number): number {
  const { over, push } = totalOutcome(m, line);
  return decided(over, push);
}

/** The half-point live total line closest to an even over/under. */
function liveTotalLine(m: LiveModel): number {
  const rest = remainingDist(m.f, m.k).total;
  const cur = m.h + m.a;
  let best = cur + 0.5;
  let bestGap = Infinity;
  for (let i = 0; i < rest.p.length; i++) {
    if (rest.p[i]! === 0) continue;
    const line = cur + i - rest.offset + 0.5;
    const gap = Math.abs(liveOverProb(m, line) - 0.5);
    if (gap < bestGap) {
      bestGap = gap;
      best = line;
    }
  }
  return best;
}

function clampQ(q: number): number {
  return clamp(q, 0.015, 0.97);
}

function liveMoneyline(marketId: string, m: LiveModel): Selection[] {
  const pHome = clamp(liveHomeWinProb(m), 0.02, 0.98);
  const qHome = clampQ(pHome * BOOK_OVERROUND);
  const qAway = clampQ((1 - pHome) * BOOK_OVERROUND);
  return [
    { id: `${marketId}-home`, marketId, side: "home", americanOdds: toAmerican(qHome), line: null },
    { id: `${marketId}-away`, marketId, side: "away", americanOdds: toAmerican(qAway), line: null },
  ];
}

function liveTotal(marketId: string, m: LiveModel): Selection[] {
  const line = liveTotalLine(m);
  const pOver = clamp(liveOverProb(m, line), 0.03, 0.97);
  return [
    { id: `${marketId}-over`, marketId, side: "over", americanOdds: toAmerican(clampQ(pOver * BOOK_OVERROUND)), line },
    { id: `${marketId}-under`, marketId, side: "under", americanOdds: toAmerican(clampQ((1 - pOver) * BOOK_OVERROUND)), line },
  ];
}

// ---------- markets ----------

function moneylineSelections(seed: string, f: Fixture, marketId: string, nowMs: number): Selection[] {
  const pHome = clamp(normalCdf(f.expectedMargin / LEAGUE_CONFIG[f.league].marginSd), PROB_MIN, PROB_MAX);
  let qHome = pHome * BOOK_OVERROUND;

  // Deterministic drift of up to +/-10 cents (decimal price) on the home side, changing every
  // 6 hours. Frozen at kickoff: drift is measured from min(now, startsAt).
  const bucket = Math.floor(Math.min(nowMs, f.startsAt.getTime()) / ODDS_DRIFT_BUCKET_MS);
  const cents = rngFor(`${seed}|drift|${f.id}|${bucket}`).int(-MAX_DRIFT_CENTS, MAX_DRIFT_CENTS);
  if (cents !== 0) {
    const decimal = Math.max(1.01, 1 / qHome + cents / 100);
    qHome = 1 / decimal;
  }
  // Away side absorbs the change so the overround is preserved.
  const qAway = BOOK_OVERROUND - qHome;

  return [
    { id: `${marketId}-home`, marketId, side: "home", americanOdds: toAmerican(qHome), line: null },
    { id: `${marketId}-away`, marketId, side: "away", americanOdds: toAmerican(qAway), line: null },
  ];
}

function buildMarkets(seed: string, f: Fixture, nowMs: number): Market[] {
  const status = statusAt(f, nowMs);
  const marketStatus: Market["status"] =
    status === "scheduled" ? "open" : status === "final" ? "settled" : "suspended";

  const mlId = `${f.id}-moneyline`;
  const moneyline: Market = {
    id: mlId,
    eventId: f.id,
    type: "moneyline",
    selections: moneylineSelections(seed, f, mlId, nowMs),
    status: marketStatus,
  };

  // Home line is the expected margin rounded to the nearest 0.5, negated (favourite is negative).
  const spreadId = `${f.id}-spread`;
  const homeLine = -(Math.round(f.expectedMargin * 2) / 2) || 0;
  const awayLine = -homeLine || 0;
  const priceRng = rngFor(`${seed}|spreadprice|${f.id}`);
  const price = (): number => {
    const u = priceRng.next();
    return u < 0.1 ? -105 : u < 0.2 ? -115 : -110;
  };
  const spread: Market = {
    id: spreadId,
    eventId: f.id,
    type: "spread",
    selections: [
      { id: `${spreadId}-home`, marketId: spreadId, side: "home", americanOdds: price(), line: homeLine },
      { id: `${spreadId}-away`, marketId: spreadId, side: "away", americanOdds: price(), line: awayLine },
    ],
    status: marketStatus,
  };

  const totalId = `${f.id}-total`;
  const totalLine = Math.floor(f.expectedTotal) + 0.5;
  const total: Market = {
    id: totalId,
    eventId: f.id,
    type: "total",
    selections: [
      { id: `${totalId}-over`, marketId: totalId, side: "over", americanOdds: -110, line: totalLine },
      { id: `${totalId}-under`, marketId: totalId, side: "under", americanOdds: -110, line: totalLine },
    ],
    status: marketStatus,
  };

  if (status === "live") {
    const m = liveModel(seed, f, nowMs);
    const liveStatus: Market["status"] = m.suspended ? "suspended" : "open";
    moneyline.selections = liveMoneyline(mlId, m);
    moneyline.status = liveStatus;
    moneyline.live = true;
    total.selections = liveTotal(totalId, m);
    total.status = liveStatus;
    total.live = true;
  }

  return [moneyline, spread, total, ...propMarkets(seed, f, marketStatus)];
}


// ---------- players & props ----------

const FIRST_NAMES = [
  "Rex", "Milo", "Jax", "Dex", "Otis", "Finn", "Zane", "Kip", "Rocco", "Tanner", "Blaze", "Cal",
  "Dash", "Ezra", "Gus", "Hank", "Ike", "Jett", "Knox", "Leo", "Mack", "Nash", "Orson", "Pike",
  "Quincy", "Rusty", "Sully", "Tripp", "Vince", "Wade", "Yuri", "Zeke",
] as const;

// 48 surnames: enough for 16 teams x 3 roster slots with no repeats inside a league.
const LAST_NAMES = [
  "Thunderfoot", "Quickstep", "Brightwater", "Stormcrow", "Hollowell", "Ironwood", "Fairweather",
  "Skyhook", "Longstride", "Marblewood", "Nightingale", "Oakenshield", "Pennywhistle", "Quicksilver",
  "Ravenscroft", "Silverton", "Tumbleweed", "Underhill", "Vandermeer", "Wildgoose", "Yarrowby",
  "Zephyrine", "Ashcombe", "Brambleton", "Cinderfell", "Dunmore", "Emberly", "Foxglove", "Greystoke",
  "Highcastle", "Kettleby", "Lightfoot", "Moonshadow", "Northcott", "Pebblebrook", "Redfern",
  "Stonehand", "Thistlewood", "Windermere", "Applegate", "Bellweather", "Crestfall", "Drumlin",
  "Fennimore", "Gallowglass", "Hobbleton", "Juniperson", "Lanternby",
] as const;

interface PropSlot {
  propType: PropType;
  /** typical value for a roster player in this slot */
  mean: number;
  sd: number;
  /** exponent applied to (actual team score / expected team score) when simulating the final stat */
  scoreElasticity: number;
  /** final-stat spread as a fraction of the expected stat (NBA) or an absolute (NFL) */
  noiseSd: number;
}

const ROSTER_SLOTS: Record<League, readonly PropSlot[]> = {
  NBA: [
    { propType: "points", mean: 26, sd: 2.5, scoreElasticity: 1, noiseSd: 7 },
    { propType: "points", mean: 19, sd: 2, scoreElasticity: 1, noiseSd: 5.5 },
    { propType: "points", mean: 14, sd: 1.5, scoreElasticity: 1, noiseSd: 4.5 },
  ],
  NFL: [
    { propType: "pass_yds", mean: 255, sd: 22, scoreElasticity: 0.6, noiseSd: 55 },
    { propType: "rush_yds", mean: 72, sd: 14, scoreElasticity: 0.5, noiseSd: 26 },
  ],
};

interface Player {
  name: string;
  team: "home" | "away";
  propType: PropType;
  /** expected final stat before game-script adjustment */
  expected: number;
  slot: PropSlot;
}

/** The notable players of one team; fictional names, stable for (seed, league, team). */
function rosterFor(seed: string, league: League, teamIdx: number, team: "home" | "away", teamExpScore: number): Player[] {
  const lastOrder = shuffled(rngFor(`${seed}|surnames|${league}`), LAST_NAMES.length);
  const cfg = LEAGUE_CONFIG[league];
  const scoreScale = teamExpScore / (cfg.baseTotal / 2);
  return ROSTER_SLOTS[league].map((slot, i) => {
    const rng = rngFor(`${seed}|player|${league}|${teamIdx}|${i}`);
    const first = FIRST_NAMES[rng.int(0, FIRST_NAMES.length - 1)]!;
    const last = LAST_NAMES[lastOrder[teamIdx * 3 + i]!]!;
    const base = clamp(rng.normal(slot.mean, slot.sd), slot.mean - 2 * slot.sd, slot.mean + 2 * slot.sd);
    return {
      name: `${first} ${last}`,
      team,
      propType: slot.propType,
      expected: base * Math.pow(scoreScale, slot.scoreElasticity),
      slot,
    };
  });
}

function playersFor(seed: string, f: Fixture): Player[] {
  const homeExp = (f.expectedTotal + f.expectedMargin) / 2;
  const awayExp = (f.expectedTotal - f.expectedMargin) / 2;
  return [
    ...rosterFor(seed, f.league, f.awayIdx, "away", awayExp),
    ...rosterFor(seed, f.league, f.homeIdx, "home", homeExp),
  ];
}

/** Final stats track the team's scoring: a blowout or shootout lifts its players' numbers. */
function finalPlayerStats(seed: string, f: Fixture, score: { homeScore: number; awayScore: number }): PlayerStatLine[] {
  const homeExp = (f.expectedTotal + f.expectedMargin) / 2;
  const awayExp = (f.expectedTotal - f.expectedMargin) / 2;
  const players = playersFor(seed, f);
  const values = players.map((p) => {
    const exp = p.team === "home" ? homeExp : awayExp;
    const actual = p.team === "home" ? score.homeScore : score.awayScore;
    const ratio = clamp(actual / Math.max(exp, 1), 0.5, 1.6);
    const mean = p.expected * Math.pow(ratio, p.slot.scoreElasticity);
    const noise = rngFor(`${seed}|stat|${f.id}|${p.name}`).normal(0, p.slot.noiseSd);
    return Math.max(0, Math.round(mean + noise));
  });
  if (f.league === "NBA") {
    // Teammates cannot score more than their team did: scale down proportionally if they would.
    for (const team of ["home", "away"] as const) {
      const idx = players.map((p, i) => (p.team === team ? i : -1)).filter((i) => i >= 0);
      const cap = team === "home" ? score.homeScore : score.awayScore;
      const sum = idx.reduce((t, i) => t + values[i]!, 0);
      if (sum > cap) for (const i of idx) values[i] = Math.floor((values[i]! * cap) / sum);
    }
  }
  return players.map((p, i) => ({ playerName: p.name, team: p.team, stats: { [p.propType]: values[i]! } }));
}

function propMarkets(seed: string, f: Fixture, marketStatus: Market["status"]): Market[] {
  return playersFor(seed, f).map((p) => {
    const slug = p.name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    const id = `${f.id}-prop-${p.propType}-${slug}`;
    const line = Math.floor(p.expected) + 0.5;
    const u = rngFor(`${seed}|propprice|${id}`).next();
    const [over, under] = u < 1 / 3 ? [-110, -110] : u < 2 / 3 ? [-115, -105] : [-105, -115];
    return {
      id,
      eventId: f.id,
      type: "player_prop" as const,
      propType: p.propType,
      playerName: p.name,
      playerTeam: p.team,
      selections: [
        { id: `${id}-over`, marketId: id, side: "over" as const, americanOdds: over, line },
        { id: `${id}-under`, marketId: id, side: "under" as const, americanOdds: under, line },
      ],
      status: marketStatus,
    };
  });
}

// ---------- leg probabilities (close bet) ----------

/** Fair win probability of a leg at its own line, from the model; null when it cannot be priced. */
function modelLegProbability(seed: string, f: Fixture, leg: LegProbabilityQuery, nowMs: number): number | null {
  const cfg = LEAGUE_CONFIG[f.league];
  const status = statusAt(f, nowMs);
  if (status === "final" || status === "cancelled") return null;
  const line = leg.line ?? 0;
  if (status === "live") {
    const m = liveModel(seed, f, nowMs);
    switch (leg.marketType) {
      case "moneyline":
        return leg.side === "home" ? liveHomeWinProb(m) : 1 - liveHomeWinProb(m);
      case "spread":
        return liveSpreadProb(m, leg.side === "home" ? "home" : "away", line);
      case "total": {
        const over = liveOverProb(m, line);
        return leg.side === "over" ? over : 1 - over;
      }
      default:
        return null; // player props are not priced in play
    }
  }
  switch (leg.marketType) {
    case "moneyline": {
      const p = normalCdf(f.expectedMargin / cfg.marginSd);
      return leg.side === "home" ? p : 1 - p;
    }
    case "spread":
      return normalCdf(((leg.side === "home" ? f.expectedMargin : -f.expectedMargin) + line) / cfg.marginSd);
    case "total": {
      const over = 1 - normalCdf((line - f.expectedTotal) / cfg.totalSd);
      return leg.side === "over" ? over : 1 - over;
    }
    case "player_prop": {
      const player = playersFor(seed, f).find((p) => p.name === leg.playerName && p.propType === leg.propType);
      if (!player) return null;
      const over = 1 - normalCdf((line - player.expected) / player.slot.noiseSd);
      return leg.side === "over" ? over : 1 - over;
    }
  }
}

function legFairProbability(seed: string, leg: LegProbabilityQuery, nowMs: number): number | null {
  const f = findFixture(seed, leg.eventId);
  if (!f) return null;
  if (statusAt(f, nowMs) === "scheduled") {
    // Pregame: use the posted market (no-vig) whenever the leg's line is still on the board.
    for (const m of buildMarkets(seed, f, nowMs)) {
      const idx = m.selections.findIndex((s) => s.id === leg.selectionId);
      if (idx >= 0 && m.selections[idx]!.line === leg.line)
        return noVigProbabilities(m.selections.map((s) => s.americanOdds))[idx]!;
    }
  }
  return modelLegProbability(seed, f, leg, nowMs);
}

// ---------- futures: most wins in a book month ----------

interface TeamMonth {
  wins: number;
  diff: number;
  /** win probability of each game still to be decided */
  pending: number[];
}

function monthFixtures(seed: string, league: League, periodKey: string): Fixture[] {
  const { start, end } = seasonBounds(periodKey);
  const out: Fixture[] = [];
  for (let day = dayStartMs(start.getTime()) - DAY_MS; day <= end.getTime() + DAY_MS; day += DAY_MS)
    for (const f of fixturesForDay(seed, league, day)) {
      const t = f.startsAt.getTime();
      if (t >= start.getTime() && t < end.getTime()) out.push(f);
    }
  return out;
}

function monthStandings(seed: string, league: League, periodKey: string, nowMs: number): { teams: TeamMonth[]; complete: boolean } {
  const names = TEAM_NAMES[league];
  const cfg = LEAGUE_CONFIG[league];
  const teams: TeamMonth[] = names.map(() => ({ wins: 0, diff: 0, pending: [] }));
  let complete = true;
  for (const f of monthFixtures(seed, league, periodKey)) {
    const status = statusAt(f, nowMs);
    if (status === "cancelled") continue;
    if (status === "final") {
      const s = finalScore(seed, f);
      teams[f.homeIdx]!.diff += s.homeScore - s.awayScore;
      teams[f.awayIdx]!.diff += s.awayScore - s.homeScore;
      if (s.homeScore > s.awayScore) teams[f.homeIdx]!.wins++;
      else if (s.awayScore > s.homeScore) teams[f.awayIdx]!.wins++;
      continue;
    }
    complete = false;
    const pHome = clamp(normalCdf(f.expectedMargin / cfg.marginSd), PROB_MIN, PROB_MAX);
    teams[f.homeIdx]!.pending.push(pHome);
    teams[f.awayIdx]!.pending.push(1 - pHome);
  }
  return { teams, complete };
}

/** Distribution of the extra wins from independent games (Poisson binomial), index = extra wins. */
function winsPmf(pending: number[]): number[] {
  let pmf = [1];
  for (const p of pending) {
    const next = new Array<number>(pmf.length + 1).fill(0);
    for (let k = 0; k < pmf.length; k++) {
      next[k] = next[k]! + pmf[k]! * (1 - p);
      next[k + 1] = next[k + 1]! + pmf[k]! * p;
    }
    pmf = next;
  }
  return pmf;
}

/**
 * Probability each team finishes the month with the most wins. Independent per-team win totals
 * (a standard approximation); a team tied at the top counts half toward each rival it ties, and the
 * result is normalised. Ties in the real result are broken by point differential (see futuresWinner).
 */
function mostWinsProbabilities(teams: TeamMonth[]): number[] {
  const maxWins = Math.max(...teams.map((t) => t.wins + t.pending.length));
  const pmfs = teams.map((t) => {
    const extra = winsPmf(t.pending);
    const pmf = new Array<number>(maxWins + 2).fill(0);
    extra.forEach((p, k) => (pmf[t.wins + k] = (pmf[t.wins + k] ?? 0) + p));
    return pmf;
  });
  const cdf = pmfs.map((pmf) => {
    let acc = 0;
    return pmf.map((p) => (acc += p));
  });
  const raw = pmfs.map((pmf, i) => {
    let total = 0;
    for (let k = 0; k <= maxWins; k++) {
      if (pmf[k] === 0) continue;
      let beat = 1;
      for (let j = 0; j < pmfs.length; j++) if (j !== i) beat *= (k > 0 ? cdf[j]![k - 1]! : 0) + 0.5 * pmfs[j]![k]!;
      total += pmf[k]! * beat;
    }
    return total;
  });
  const sum = raw.reduce((a, b) => a + b, 0) || 1;
  return raw.map((r) => r / sum);
}

function futuresWinner(league: League, teams: TeamMonth[]): string {
  const names = TEAM_NAMES[league];
  const order = teams.map((t, i) => i).sort((a, b) => teams[b]!.wins - teams[a]!.wins || teams[b]!.diff - teams[a]!.diff || names[a]!.localeCompare(names[b]!));
  return names[order[0]!]!;
}

function futuresMarket(seed: string, league: League, periodKey: string, nowMs: number): FuturesMarketSnapshot {
  const id = futuresMarketId(league, periodKey, seedFingerprint(seed));
  const names = TEAM_NAMES[league];
  const { teams } = monthStandings(seed, league, periodKey, nowMs);
  const probs = mostWinsProbabilities(teams);
  return {
    id,
    league,
    periodKey,
    title: futuresTitle(league),
    selections: names.map((team, i) => ({
      id: futuresSelectionId(id, team),
      team,
      americanOdds: toAmerican(clamp(Math.max(FUTURES_MIN_PROB, probs[i]!) * FUTURES_OVERROUND, 0.01, 0.97)),
    })),
  };
}

function parseFuturesId(id: string): { league: League; fingerprint: string | null; periodKey: string } | null {
  const m = FUTURES_ID_PATTERN.exec(id);
  if (!m) return null;
  return { league: m[1] === "nba" ? "NBA" : "NFL", fingerprint: m[2] ?? null, periodKey: m[3]! };
}

// ---------- provider ----------

export class SimulatedOddsProvider implements OddsProvider {
  private readonly seed: string;
  /** Seed fingerprint carried by every event and futures id this provider issues. */
  readonly fingerprint: string;

  constructor(opts: { seed?: string } = {}) {
    this.seed = opts.seed ?? "default";
    this.fingerprint = seedFingerprint(this.seed);
  }

  isRetiredEventId(id: string): boolean {
    const parsed = parseEventId(id);
    return parsed !== null && parsed.fingerprint !== this.fingerprint;
  }

  isRetiredFuturesMarketId(id: string): boolean {
    const parsed = parseFuturesId(id);
    return parsed !== null && parsed.fingerprint !== this.fingerprint;
  }

  async listEvents(opts: { from: Date; to: Date; now: Date }): Promise<ProviderSnapshot[]> {
    const fromMs = opts.from.getTime();
    const toMs = opts.to.getTime();
    const nowMs = opts.now.getTime();
    if (!(toMs > fromMs)) return [];

    const snapshots: ProviderSnapshot[] = [];
    // Games start on a UTC day, so scan one day either side of the window.
    const lastDay = dayStartMs(toMs);
    for (let day = dayStartMs(fromMs) - DAY_MS; day <= lastDay + DAY_MS; day += DAY_MS) {
      for (const league of LEAGUES) {
        for (const f of fixturesForDay(this.seed, league, day)) {
          const t = f.startsAt.getTime();
          if (t < fromMs || t >= toMs) continue;
          snapshots.push({
            event: toSportEvent(this.seed, f, nowMs),
            markets: buildMarkets(this.seed, f, nowMs),
          });
        }
      }
    }
    snapshots.sort(
      (a, b) =>
        a.event.startsAt.getTime() - b.event.startsAt.getTime() || a.event.id.localeCompare(b.event.id),
    );
    return snapshots;
  }

  async getEvents(ids: string[], now: Date): Promise<SportEvent[]> {
    const nowMs = now.getTime();
    const events: SportEvent[] = [];
    for (const id of ids) {
      const f = findFixture(this.seed, id);
      if (f) events.push(toSportEvent(this.seed, f, nowMs));
    }
    return events;
  }

  async getSnapshots(ids: string[], now: Date): Promise<ProviderSnapshot[]> {
    const nowMs = now.getTime();
    const out: ProviderSnapshot[] = [];
    for (const id of ids) {
      const f = findFixture(this.seed, id);
      if (f) out.push({ event: toSportEvent(this.seed, f, nowMs), markets: buildMarkets(this.seed, f, nowMs) });
    }
    return out;
  }

  async legFairProbability(leg: LegProbabilityQuery, now: Date): Promise<number | null> {
    return legFairProbability(this.seed, leg, now.getTime());
  }

  async listFutures(now: Date): Promise<FuturesMarketSnapshot[]> {
    const nowMs = now.getTime();
    const thisMonth = seasonIdFor(now);
    const nextMonth = seasonIdFor(seasonBounds(thisMonth).end);
    const out: FuturesMarketSnapshot[] = [];
    for (const periodKey of [thisMonth, nextMonth])
      for (const league of LEAGUES) out.push(futuresMarket(this.seed, league, periodKey, nowMs));
    return out;
  }

  async getFuturesResults(marketIds: string[], now: Date): Promise<FuturesResult[]> {
    const out: FuturesResult[] = [];
    for (const marketId of marketIds) {
      const parsed = parseFuturesId(marketId);
      if (!parsed || parsed.fingerprint !== this.fingerprint) continue; // retired markets are voided by the caller
      const { teams, complete } = monthStandings(this.seed, parsed.league, parsed.periodKey, now.getTime());
      const over = now.getTime() >= seasonBounds(parsed.periodKey).end.getTime();
      const done = complete && over;
      out.push({ marketId, complete: done, winnerTeam: done ? futuresWinner(parsed.league, teams) : null });
    }
    return out;
  }
}
