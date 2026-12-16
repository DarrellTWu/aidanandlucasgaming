// Pure group-league logic (ADR 0009): month schedule, round-robin pairings with rotating byes,
// standings and playoff seeding. No I/O.
import { CONTEST_LEAD_MS } from "./contests";
import { addDaysToDayId, bookWeekdayFor, dayBounds, seasonBounds, seasonIdFor } from "./season";
import { tiebreakHash } from "./brackets";
import { LEAGUE_MIN_WEEKS, LEAGUE_PLAYOFF_MIN_MEMBERS, LEAGUE_SEMI_DAYS } from "./tuning";

export type LeagueStatus = "open" | "live" | "final" | "cancelled";
export type LeagueStage = "regular" | "semi" | "final";

const HOUR = 3_600_000;

/** Day ids of the Mondays (New York) inside calendar month `monthId` ("2026-12"). */
export function mondaysOfMonth(monthId: string): string[] {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(monthId)) throw new RangeError(`Invalid month id: ${monthId}`);
  const out: string[] = [];
  let id = `${monthId}-01`;
  while (id.startsWith(monthId)) {
    // Noon avoids any DST edge when asking for the weekday of a day id.
    if (bookWeekdayFor(new Date(dayBounds(id).start.getTime() + 12 * HOUR)) === 1) out.push(id);
    id = addDaysToDayId(id, 1);
  }
  return out;
}

export interface LeagueWeek {
  /** Monday day id */
  mondayId: string;
  startsAt: Date;
  endsAt: Date;
}

/**
 * The weeks a league created at `now` for month `monthId` can run: that month's Mondays that are still
 * at least CONTEST_LEAD_MS away (members need time to join). Each week is Monday 00:00 to next Monday 00:00.
 */
export function leagueWeeksFor(monthId: string, now: Date): LeagueWeek[] {
  return mondaysOfMonth(monthId)
    .map((mondayId) => ({ mondayId, startsAt: dayBounds(mondayId).start, endsAt: dayBounds(addDaysToDayId(mondayId, 7)).start }))
    .filter((w) => w.startsAt.getTime() >= now.getTime() + CONTEST_LEAD_MS);
}

/** Months (current, then next) that still have enough Mondays for a league. */
export function leagueMonthOptions(now: Date): { monthId: string; weeks: LeagueWeek[] }[] {
  const current = seasonIdFor(now); // a season id is the New York calendar month, "YYYY-MM"
  const next = seasonIdFor(seasonBounds(current).end);
  return [current, next]
    .map((monthId) => ({ monthId, weeks: leagueWeeksFor(monthId, now) }))
    .filter((o) => o.weeks.length >= LEAGUE_MIN_WEEKS);
}

export interface LeagueShape {
  /** Weeks of regular-season play. */
  regularWeeks: number;
  /** True when the last week is a playoff week. */
  playoffs: boolean;
}

/** With 4+ members and at least two weeks, the last week is playoffs; otherwise every week is regular season. */
export function leagueShape(memberCount: number, weeks: number): LeagueShape {
  const playoffs = memberCount >= LEAGUE_PLAYOFF_MIN_MEMBERS && weeks >= LEAGUE_MIN_WEEKS;
  return { regularWeeks: playoffs ? weeks - 1 : weeks, playoffs };
}

/** Roster in a deterministic shuffled order so the circle method does not favour join order. */
export function shuffleRoster(userIds: readonly string[], salt: string): string[] {
  return [...userIds].sort((a, b) => tiebreakHash(salt, a) - tiebreakHash(salt, b) || (a < b ? -1 : a > b ? 1 : 0));
}

export interface Pairing {
  a: string;
  /** null = bye week for `a` */
  b: string | null;
}

/**
 * Round-robin schedule by the circle method: week w pairs everyone once; across a full cycle every
 * pair meets exactly once. An odd roster gets a phantom player, so one member has a bye each week and
 * the byes rotate (each member sits out once per cycle). Weeks beyond one cycle repeat the cycle.
 */
export function roundRobinPairings(userIds: readonly string[], weeks: number): Pairing[][] {
  if (userIds.length < 2) throw new RangeError("A round robin needs at least two players.");
  const BYE = null;
  const players: (string | null)[] = [...userIds];
  if (players.length % 2 === 1) players.push(BYE);
  const n = players.length;
  const cycle: Pairing[][] = [];
  const ring = players.slice(1);
  for (let r = 0; r < n - 1; r++) {
    const row = [players[0]!, ...ring];
    const week: Pairing[] = [];
    for (let i = 0; i < n / 2; i++) {
      const x = row[i] ?? null;
      const y = row[n - 1 - i] ?? null;
      if (x === null && y === null) continue;
      if (x === null) week.push({ a: y!, b: null });
      else if (y === null) week.push({ a: x, b: null });
      else week.push({ a: x, b: y });
    }
    cycle.push(week);
    ring.unshift(ring.pop()!);
  }
  return Array.from({ length: weeks }, (_, w) => cycle[w % cycle.length]!);
}

export interface LeagueResult {
  userAId: string;
  userBId: string | null;
  /** null with a non-bye match = draw */
  winnerUserId: string | null;
  bye?: boolean;
  /** contest profit (final score minus bankroll) */
  profitA: number;
  profitB: number;
}

export interface LeagueStandingRow {
  userId: string;
  rank: number;
  wins: number;
  losses: number;
  draws: number;
  byes: number;
  profit: number;
}

/**
 * Standings over decided regular-season matches: most wins, then fewest losses, then most draws,
 * then total contest profit, then a deterministic hash (so every table has a strict order).
 * Byes count as nothing.
 */
export function leagueStandings(memberIds: readonly string[], results: readonly LeagueResult[], salt: string): LeagueStandingRow[] {
  const rows = new Map<string, LeagueStandingRow>(
    memberIds.map((userId) => [userId, { userId, rank: 0, wins: 0, losses: 0, draws: 0, byes: 0, profit: 0 }]),
  );
  for (const r of results) {
    const a = rows.get(r.userAId);
    if (r.bye || r.userBId === null) {
      if (a) a.byes++;
      continue;
    }
    const b = rows.get(r.userBId);
    if (a) a.profit += r.profitA;
    if (b) b.profit += r.profitB;
    if (r.winnerUserId === null) {
      if (a) a.draws++;
      if (b) b.draws++;
    } else {
      const winner = rows.get(r.winnerUserId);
      const loser = r.winnerUserId === r.userAId ? b : a;
      if (winner) winner.wins++;
      if (loser) loser.losses++;
    }
  }
  const sorted = [...rows.values()].sort(
    (x, y) =>
      y.wins - x.wins ||
      x.losses - y.losses ||
      y.draws - x.draws ||
      y.profit - x.profit ||
      tiebreakHash(salt, x.userId) - tiebreakHash(salt, y.userId) ||
      (x.userId < y.userId ? -1 : 1),
  );
  return sorted.map((r, i) => ({ ...r, rank: i + 1 }));
}

export interface PlayoffSemi {
  slot: number;
  userAId: string;
  userBId: string;
  seedA: number;
  seedB: number;
}

/** Top four by standings: semifinals 1 v 4 and 2 v 3. */
export function playoffSemis(standings: readonly LeagueStandingRow[]): PlayoffSemi[] {
  if (standings.length < LEAGUE_PLAYOFF_MIN_MEMBERS) throw new RangeError("Playoffs need four players.");
  const [s1, s2, s3, s4] = standings;
  return [
    { slot: 0, userAId: s1!.userId, userBId: s4!.userId, seedA: 1, seedB: 4 },
    { slot: 1, userAId: s2!.userId, userBId: s3!.userId, seedA: 2, seedB: 3 },
  ];
}

/** Playoff week windows: semifinals Monday to the start of day LEAGUE_SEMI_DAYS later, final the rest of the week. */
export function playoffWindows(mondayId: string): { semi: { startsAt: Date; endsAt: Date }; final: { startsAt: Date; endsAt: Date } } {
  const mid = dayBounds(addDaysToDayId(mondayId, LEAGUE_SEMI_DAYS)).start;
  return {
    semi: { startsAt: dayBounds(mondayId).start, endsAt: mid },
    final: { startsAt: mid, endsAt: dayBounds(addDaysToDayId(mondayId, 7)).start },
  };
}

export function leagueStageLabel(stage: LeagueStage): string {
  return stage === "regular" ? "Regular season" : stage === "semi" ? "Semifinals" : "Final";
}
