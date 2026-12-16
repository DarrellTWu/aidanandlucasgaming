// Pure contest logic (ADR 0005): status transitions, bet eligibility, ranking, duel outcome, Elo, tiers,
// window presets and system-tournament planning. No I/O.
import { addDaysToDayId, bookHourFor, bookWeekdayFor, dayBounds, dayIdFor, weekBounds } from "./season";
import type { League } from "./types";

export type ContestKind = "duel" | "tournament";
export type ContestStatus = "pending" | "open" | "live" | "final" | "cancelled";

/** Coins every entrant of a contest starts with (separate from the season wallet). */
export const CONTEST_BANKROLL = 1_000;
export const ELO_START = 1_200;
export const ELO_K = 32;

const HOUR = 3_600_000;
const MINUTE = 60_000;

// --- Status -----------------------------------------------------------------

export interface ContestStatusInput {
  kind: ContestKind;
  status: ContestStatus;
  startsAt: Date;
  endsAt: Date;
  now: Date;
  /** Eligible events (start inside the window) not yet final/cancelled. Optional: treated as 0. */
  pendingEvents?: number;
  /** Open (unsettled) bets across all entries. */
  openBets: number;
}

/**
 * The status a contest should have at `now`. Terminal statuses never change. A duel nobody accepted
 * before startsAt is cancelled. Open contests go live at startsAt; live ones become final once the
 * window has closed and nothing is left unsettled. Moves at most one step at a time except the
 * open -> live -> final catch-up, which is applied in sequence.
 */
export function nextContestStatus(i: ContestStatusInput): ContestStatus {
  if (i.status === "final" || i.status === "cancelled") return i.status;
  const t = i.now.getTime();
  if (i.status === "pending") return t >= i.startsAt.getTime() ? "cancelled" : "pending";
  let s: ContestStatus = i.status;
  if (s === "open" && t >= i.startsAt.getTime()) s = "live";
  if (s === "live" && t >= i.endsAt.getTime() && i.openBets === 0 && (i.pendingEvents ?? 0) === 0) s = "final";
  return s;
}

// --- Eligibility --------------------------------------------------------------

export interface ContestWindow {
  startsAt: Date;
  endsAt: Date;
  /** null / empty = every league */
  leagues: readonly League[] | null;
}

/** A leg is eligible when its event starts in [startsAt, endsAt) and matches the league filter. */
export function isEventEligible(c: ContestWindow, e: { league: League; startsAt: Date }): boolean {
  const t = e.startsAt.getTime();
  if (t < c.startsAt.getTime() || t >= c.endsAt.getTime()) return false;
  return !c.leagues || c.leagues.length === 0 || c.leagues.includes(e.league);
}

export type ContestBetError = "contest_closed" | "contest_not_started_accept" | "ineligible_leg";

/** Why a bet on `events` cannot be placed in the contest right now (null = fine). */
export function contestBetError(
  c: ContestWindow & { status: ContestStatus },
  events: { league: League; startsAt: Date }[],
  now: Date,
): { code: ContestBetError; message: string } | null {
  if (c.status === "pending") return { code: "contest_not_started_accept", message: "This duel has not been accepted yet." };
  if (c.status !== "open" && c.status !== "live") return { code: "contest_closed", message: "This contest is closed." };
  if (now.getTime() >= c.endsAt.getTime()) return { code: "contest_closed", message: "This contest has ended." };
  if (events.some((e) => !isEventEligible(c, e))) {
    return { code: "ineligible_leg", message: "Every pick must be on a game that starts inside this contest's window and leagues." };
  }
  return null;
}

// --- Ranking --------------------------------------------------------------------

export interface ContestEntryScoreInput {
  userId: string;
  displayName: string;
  balance: number;
  openStakes: number;
  /** bets placed in this contest (any status) */
  betCount: number;
}

export interface ContestStanding extends ContestEntryScoreInput {
  /** balance + open stakes at cost */
  score: number;
  played: boolean;
  /** Competition ranking (1,2,2,4); null for "did not play" */
  rank: number | null;
}

/** Score = balance + open stakes at cost. Non-bettors rank last (rank null). Ties share a rank. */
export function rankContestEntries(rows: ContestEntryScoreInput[]): ContestStanding[] {
  const scored = rows
    .map((r) => ({ ...r, score: r.balance + r.openStakes, played: r.betCount > 0 }))
    .sort(
      (a, b) =>
        Number(b.played) - Number(a.played) ||
        b.score - a.score ||
        (a.displayName < b.displayName ? -1 : a.displayName > b.displayName ? 1 : 0) ||
        (a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0),
    );
  let rank = 0;
  return scored.map((r, i) => {
    if (!r.played) return { ...r, rank: null };
    if (i === 0 || scored[i - 1]!.score !== r.score) rank = i + 1;
    return { ...r, rank };
  });
}

// --- Duels & Elo ---------------------------------------------------------------------

export type DuelOutcome = "a" | "b" | "draw";

/** Higher final score wins; a player who bet beats one who did not; draw on equal score or if neither bet. */
export function duelOutcome(a: { score: number; played: boolean }, b: { score: number; played: boolean }): DuelOutcome {
  if (a.played !== b.played) return a.played ? "a" : "b";
  if (!a.played) return "draw";
  return a.score === b.score ? "draw" : a.score > b.score ? "a" : "b";
}

/** Zero-sum Elo update (K = 32). The rounded change is applied with opposite signs. */
export function eloUpdate(ratingA: number, ratingB: number, outcome: DuelOutcome, k: number = ELO_K): { a: number; b: number } {
  const expectedA = 1 / (1 + 10 ** ((ratingB - ratingA) / 400));
  const scoreA = outcome === "a" ? 1 : outcome === "draw" ? 0.5 : 0;
  const delta = Math.round(k * (scoreA - expectedA));
  return { a: ratingA + delta, b: ratingB - delta };
}

export type DuelTier = "Bronze" | "Silver" | "Gold" | "Platinum" | "Diamond";

export function tierForRating(rating: number): DuelTier {
  if (rating < 1100) return "Bronze";
  if (rating < 1200) return "Silver";
  if (rating < 1300) return "Gold";
  if (rating < 1450) return "Platinum";
  return "Diamond";
}

// --- Window presets ---------------------------------------------------------------------

export type WindowPreset = "tonight" | "weekend" | "week";
/** Lead time so an invited/open duel can still be accepted before it starts. */
export const CONTEST_LEAD_MS = 30 * MINUTE;

/**
 * Presets (all New York time): tonight = 6 PM today (or in 30 min if later) to 6 AM tomorrow;
 * weekend = Saturday 12 AM to Monday 12 AM (starting in 30 min if already under way);
 * week = 30 minutes from now for 7 days. Only games that START in the window count.
 */
export function contestWindowFor(preset: WindowPreset, now: Date): { startsAt: Date; endsAt: Date } {
  const soonest = new Date(now.getTime() + CONTEST_LEAD_MS);
  const today = dayIdFor(now);
  if (preset === "week") return { startsAt: soonest, endsAt: new Date(soonest.getTime() + 7 * 24 * HOUR) };
  if (preset === "tonight") {
    const sixPm = new Date(dayBounds(today).start.getTime() + 18 * HOUR); // DST drift of an hour is harmless here
    const startsAt = sixPm.getTime() >= soonest.getTime() ? sixPm : soonest;
    return { startsAt, endsAt: new Date(dayBounds(addDaysToDayId(today, 1)).start.getTime() + 6 * HOUR) };
  }
  const dow = bookWeekdayFor(now); // 0 = Sunday
  const daysToSaturday = dow === 6 ? 0 : dow === 0 ? 0 : 6 - dow;
  const satStart = dayBounds(addDaysToDayId(today, daysToSaturday)).start;
  const weekendStart = dow === 0 ? dayBounds(addDaysToDayId(today, -1)).start : satStart;
  const startsAt = weekendStart.getTime() >= soonest.getTime() ? weekendStart : soonest;
  const mondayOffset = dow === 0 ? 1 : 8 - dow; // Monday after this weekend
  return { startsAt, endsAt: dayBounds(addDaysToDayId(today, mondayOffset)).start };
}

// --- System tournaments -----------------------------------------------------------------------

export interface PlannedTournament {
  /** Stable idempotency key, e.g. "nba-night:2026-12-16" */
  key: string;
  name: string;
  leagues: League[];
  startsAt: Date;
  endsAt: Date;
}

interface PlanEvent {
  league: League;
  startsAt: Date;
}

/**
 * Flagship tournaments implied by the synced fixtures (ADR 0005):
 *  - "NBA Night": NBA games starting 6 PM-midnight (New York) on a calendar day; window = first start
 *    to last start + 3 h.
 *  - "NFL Sunday Open": that Sunday's NFL games; window = first start to last start + 3.5 h.
 * Only tournaments whose first game is still ahead of `now` are planned (entry is still possible).
 * Looks at the current NY day and the next two (NBA), and this and next week's Sunday (NFL).
 */
export function planSystemTournaments(events: PlanEvent[], now: Date): PlannedTournament[] {
  const out: PlannedTournament[] = [];
  const today = dayIdFor(now);

  for (let i = 0; i <= 2; i++) {
    const dayId = addDaysToDayId(today, i);
    const { start, end } = dayBounds(dayId);
    const night = events
      .filter((e) => e.league === "NBA" && e.startsAt >= start && e.startsAt < end && bookHourFor(e.startsAt) >= 18)
      .map((e) => e.startsAt.getTime())
      .sort((a, b) => a - b);
    if (night.length === 0 || night[0]! <= now.getTime()) continue;
    out.push({
      key: `nba-night:${dayId}`,
      name: "NBA Night",
      leagues: ["NBA"],
      startsAt: new Date(night[0]!),
      endsAt: new Date(night[night.length - 1]! + 3 * HOUR),
    });
  }

  const monday = weekBounds(now).id;
  for (const weekOffset of [0, 1]) {
    const sunday = addDaysToDayId(monday, 6 + 7 * weekOffset);
    const { start, end } = dayBounds(sunday);
    const games = events
      .filter((e) => e.league === "NFL" && e.startsAt >= start && e.startsAt < end)
      .map((e) => e.startsAt.getTime())
      .sort((a, b) => a - b);
    if (games.length === 0 || games[0]! <= now.getTime()) continue;
    out.push({
      key: `nfl-sunday:${sunday}`,
      name: "NFL Sunday Open",
      leagues: ["NFL"],
      startsAt: new Date(games[0]!),
      endsAt: new Date(games[games.length - 1]! + 3.5 * HOUR),
    });
  }
  return out;
}

// --- Visibility ----------------------------------------------------------------------------------

/**
 * Whether a viewer may see a pick in a contest. Your own picks always; anyone's once the game has
 * started or the bet has settled. Others' open picks on unstarted games stay hidden.
 */
export function isPickVisible(i: { isOwner: boolean; betStatus: string; eventStartsAt: Date | null; now: Date }): boolean {
  if (i.isOwner || i.betStatus !== "open") return true;
  return i.eventStartsAt !== null && i.eventStartsAt.getTime() <= i.now.getTime();
}
