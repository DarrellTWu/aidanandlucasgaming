// Pure knockout-bracket logic (ADR 0009): seeding, byes, round windows, advancement. No I/O.
import { duelOutcome, type DuelOutcome } from "./contests";
import { addDaysToDayId, dayBounds, dayIdFor, weekBounds } from "./season";
import type { League } from "./types";

export type BracketCadence = "daily" | "weekly";
export type BracketStatus = "open" | "live" | "final" | "cancelled";

/** NBA brackets play a round per day, NFL a round per week. */
export function cadenceForLeague(league: League): BracketCadence {
  return league === "NFL" ? "weekly" : "daily";
}

/** Stable 32-bit FNV-1a hash; the deterministic stand-in for a random tiebreak. */
export function tiebreakHash(salt: string, id: string): number {
  let h = 0x811c9dc5;
  const s = `${salt}\u0000${id}`;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export function nextPowerOfTwo(n: number): number {
  let p = 1;
  while (p < n) p *= 2;
  return p;
}

export function bracketRoundCount(entrants: number): number {
  return Math.log2(nextPowerOfTwo(Math.max(entrants, 2)));
}

/**
 * Seeds in bracket order for a power-of-two size: adjacent pairs meet in round one and the
 * tree keeps 1 and 2 apart until the final. size 8 -> [1,8,4,5,2,7,3,6].
 */
export function seedOrder(size: number): number[] {
  if (size < 2 || (size & (size - 1)) !== 0) throw new RangeError(`Bracket size must be a power of two: ${size}`);
  let order = [1, 2];
  while (order.length < size) {
    const n = order.length * 2;
    order = order.flatMap((s) => [s, n + 1 - s]);
  }
  return order;
}

export interface SeedInput {
  userId: string;
  /** Duel rating (Elo). */
  rating: number;
}

export interface SeededEntrant extends SeedInput {
  seed: number;
}

/** Highest rating is seed 1; equal ratings are ordered by a deterministic hash of (salt, userId). */
export function seedEntrants(entrants: readonly SeedInput[], salt: string): SeededEntrant[] {
  return [...entrants]
    .sort(
      (a, b) =>
        b.rating - a.rating ||
        tiebreakHash(salt, a.userId) - tiebreakHash(salt, b.userId) ||
        (a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0),
    )
    .map((e, i) => ({ ...e, seed: i + 1 }));
}

export interface PlannedBracketMatch {
  round: number;
  slot: number;
  /** Round 0 only. null on a side = bye (that side's opponent advances) or, in later rounds, "not decided yet". */
  seedA: number | null;
  seedB: number | null;
  bye: boolean;
}

/** The whole tree for `entrants` players: size = next power of two, top seeds get byes. */
export function planBracket(entrants: number): { size: number; rounds: number; matches: PlannedBracketMatch[] } {
  if (entrants < 2) throw new RangeError("A bracket needs at least two entrants.");
  const size = nextPowerOfTwo(entrants);
  const rounds = Math.log2(size);
  const order = seedOrder(size);
  const matches: PlannedBracketMatch[] = [];
  for (let slot = 0; slot < size / 2; slot++) {
    const a = order[slot * 2]!;
    const b = order[slot * 2 + 1]!;
    const seedA = a <= entrants ? a : null;
    const seedB = b <= entrants ? b : null;
    matches.push({ round: 0, slot, seedA, seedB, bye: seedA === null || seedB === null });
  }
  for (let round = 1; round < rounds; round++) {
    for (let slot = 0; slot < size / 2 ** (round + 1); slot++) matches.push({ round, slot, seedA: null, seedB: null, bye: false });
  }
  return { size, rounds, matches };
}

/** Where a winner goes: the next round's match and which side of it. null after the final. */
export function advancesTo(round: number, slot: number, rounds: number): { round: number; slot: number; side: "a" | "b" } | null {
  if (round >= rounds - 1) return null;
  return { round: round + 1, slot: slot >> 1, side: slot % 2 === 0 ? "a" : "b" };
}

export type BracketDecision = "score" | "seed";

export interface MatchSide {
  userId: string;
  seed: number;
}

/** Duel outcome -> who advances. A draw goes to the higher seed (lower seed number). */
export function bracketWinner(a: MatchSide, b: MatchSide, outcome: DuelOutcome): { winner: MatchSide; decidedBy: BracketDecision } {
  if (outcome === "a") return { winner: a, decidedBy: "score" };
  if (outcome === "b") return { winner: b, decidedBy: "score" };
  return { winner: a.seed <= b.seed ? a : b, decidedBy: "seed" };
}

/** Convenience: decide from final duel scores (used by tests and previews). */
export function bracketWinnerFromScores(
  a: MatchSide & { score: number; played: boolean },
  b: MatchSide & { score: number; played: boolean },
) {
  return bracketWinner(a, b, duelOutcome(a, b));
}

export function bracketRoundName(round: number, rounds: number): string {
  const fromEnd = rounds - 1 - round;
  if (fromEnd === 0) return "Final";
  if (fromEnd === 1) return "Semifinals";
  if (fromEnd === 2) return "Quarterfinals";
  return `Round of ${2 ** (fromEnd + 1)}`;
}

/**
 * The window of period `k` (0-based) after `firstStartsAt`: a New York calendar day (daily) or a
 * seven-day span (weekly) starting on the day containing `firstStartsAt`. DST-safe (day arithmetic).
 */
export function periodWindow(cadence: BracketCadence, firstStartsAt: Date, k: number): { startsAt: Date; endsAt: Date } {
  const first = dayIdFor(firstStartsAt);
  const len = cadence === "daily" ? 1 : 7;
  return {
    startsAt: dayBounds(addDaysToDayId(first, k * len)).start,
    endsAt: dayBounds(addDaysToDayId(first, (k + 1) * len)).start,
  };
}

/**
 * The first period at or after `minPeriod` whose window has not ended at `now`. Used when a previous
 * round settled so late that the nominal window is already over.
 */
export function firstLivePeriod(cadence: BracketCadence, firstStartsAt: Date, minPeriod: number, now: Date): number {
  let k = Math.max(0, minPeriod);
  while (periodWindow(cadence, firstStartsAt, k).endsAt.getTime() <= now.getTime()) k++;
  return k;
}

export interface BracketStartOption {
  startsAt: Date;
  /** Day id of the first round's first day. */
  dayId: string;
}

/**
 * First-round start choices: NBA = each of the next three New York days (tomorrow first, so people
 * can still join); NFL = the next three Mondays (strictly after today).
 */
export function bracketStartOptions(league: League, now: Date): BracketStartOption[] {
  const today = dayIdFor(now);
  const out: BracketStartOption[] = [];
  if (cadenceForLeague(league) === "daily") {
    for (let i = 1; i <= 3; i++) {
      const dayId = addDaysToDayId(today, i);
      out.push({ dayId, startsAt: dayBounds(dayId).start });
    }
    return out;
  }
  const nextMonday = weekBounds(now).end; // start of next Monday
  const base = dayIdFor(nextMonday);
  for (let i = 0; i < 3; i++) {
    const dayId = addDaysToDayId(base, 7 * i);
    out.push({ dayId, startsAt: dayBounds(dayId).start });
  }
  return out;
}

/** True when `startsAt` is one of the offered start options. */
export function isValidBracketStart(league: League, startsAt: Date, now: Date): boolean {
  return bracketStartOptions(league, now).some((o) => o.startsAt.getTime() === startsAt.getTime());
}
