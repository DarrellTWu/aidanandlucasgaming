// Group leagues (ADR 0009): a month of weekly duels among group members, then playoffs. Every matchup
// is a duel contest created by the tick.
import {
  CONTEST_NAME_MAX,
  LEAGUE_MAX_MEMBERS,
  LEAGUE_MIN_MEMBERS,
  LEAGUE_MIN_WEEKS,
  MAX_ACTIVE_LEAGUES_PER_GROUP,
  addDaysToDayId,
  dayBounds,
  dayIdFor,
  leagueShape,
  leagueStandings,
  leagueWeeksFor,
  mondaysOfMonth,
  playoffSemis,
  playoffWindows,
  roundRobinPairings,
  shuffleRoster,
  type LeagueResult,
  type LeagueStage,
  type LeagueStandingRow,
  type League,
} from "@alg/core";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "../client";
import { contestEntries, contests, groupMembers, groups, leagueMatches, leagueMembers, leagues, user } from "../schema";
import { createLinkedDuel, type Tx } from "./contests";

export type LeagueRow = typeof leagues.$inferSelect;
export type LeagueMatch = typeof leagueMatches.$inferSelect;

export type LeagueErrorCode = "not_found" | "invalid" | "forbidden" | "closed" | "full" | "limit";
export class LeagueError extends Error {
  constructor(
    public readonly code: LeagueErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "LeagueError";
  }
}

// ---------------------------------------------------------------------------
// Create / join
// ---------------------------------------------------------------------------

export interface CreateLeagueInput {
  name: string;
  groupId: string;
  createdBy: string;
  /** null = every league */
  leagueFilter: League | null;
  monthId: string;
  now: Date;
}

export async function createLeague(db: Db, input: CreateLeagueInput): Promise<LeagueRow> {
  const name = input.name.trim();
  if (name.length < 1 || name.length > CONTEST_NAME_MAX) throw new LeagueError("invalid", `Name must be 1-${CONTEST_NAME_MAX} characters.`);
  const weeks = leagueWeeksFor(input.monthId, input.now);
  if (weeks.length < LEAGUE_MIN_WEEKS) throw new LeagueError("invalid", `That month has fewer than ${LEAGUE_MIN_WEEKS} weeks left.`);
  return db.transaction(async (tx) => {
    await tx.execute(sql`select 1 from groups where id = ${input.groupId} for update`);
    const [m] = await tx
      .select({ n: sql<number>`1` })
      .from(groupMembers)
      .where(and(eq(groupMembers.groupId, input.groupId), eq(groupMembers.userId, input.createdBy)));
    if (!m) throw new LeagueError("forbidden", "Only group members can create a league.");
    const [active] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(leagues)
      .where(and(eq(leagues.groupId, input.groupId), inArray(leagues.status, ["open", "live"])));
    if ((active?.n ?? 0) >= MAX_ACTIVE_LEAGUES_PER_GROUP) throw new LeagueError("limit", "This group already has a league under way.");
    const [l] = await tx
      .insert(leagues)
      .values({
        name,
        groupId: input.groupId,
        createdBy: input.createdBy,
        leagueFilter: input.leagueFilter,
        monthId: input.monthId,
        startsAt: weeks[0]!.startsAt,
        weeks: weeks.length,
      })
      .returning();
    await tx.insert(leagueMembers).values({ leagueId: l!.id, userId: input.createdBy });
    return l!;
  });
}

/** Group members opt in until the first Monday. Idempotent. */
export async function joinLeague(db: Db, leagueId: string, userId: string, now: Date): Promise<void> {
  await db.transaction(async (tx) => {
    const [l] = await tx.select().from(leagues).where(eq(leagues.id, leagueId)).for("update");
    if (!l) throw new LeagueError("not_found", "That league no longer exists.");
    const [existing] = await tx
      .select({ n: sql<number>`1` })
      .from(leagueMembers)
      .where(and(eq(leagueMembers.leagueId, l.id), eq(leagueMembers.userId, userId)));
    if (existing) return;
    if (l.status !== "open" || now.getTime() >= l.startsAt.getTime()) throw new LeagueError("closed", "The roster locked when the league started.");
    const [m] = await tx
      .select({ n: sql<number>`1` })
      .from(groupMembers)
      .where(and(eq(groupMembers.groupId, l.groupId), eq(groupMembers.userId, userId)));
    if (!m) throw new LeagueError("forbidden", "Only members of the group can join this league.");
    const [n] = await tx.select({ n: sql<number>`count(*)::int` }).from(leagueMembers).where(eq(leagueMembers.leagueId, l.id));
    if ((n?.n ?? 0) >= LEAGUE_MAX_MEMBERS) throw new LeagueError("full", "This league is full.");
    await tx.insert(leagueMembers).values({ leagueId: l.id, userId });
  });
}

/** A member leaves before the roster locks. The creator cannot leave (nothing else would own it). */
export async function leaveLeague(db: Db, leagueId: string, userId: string, now: Date): Promise<void> {
  await db.transaction(async (tx) => {
    const [l] = await tx.select().from(leagues).where(eq(leagues.id, leagueId)).for("update");
    if (!l) throw new LeagueError("not_found", "That league no longer exists.");
    if (l.status !== "open" || now.getTime() >= l.startsAt.getTime()) throw new LeagueError("closed", "The roster is locked.");
    await tx.delete(leagueMembers).where(and(eq(leagueMembers.leagueId, l.id), eq(leagueMembers.userId, userId)));
  });
}

// ---------------------------------------------------------------------------
// Tick
// ---------------------------------------------------------------------------

export interface LeagueTickResult {
  locked: number;
  cancelled: number;
  matchesCreated: number;
  matchesResolved: number;
  finalized: { leagueId: string; championUserId: string }[];
}

const WEEK_DAYS = 7;
const lengthDays = (stage: LeagueStage, semiDays: number) => (stage === "regular" ? WEEK_DAYS : stage === "semi" ? semiDays : WEEK_DAYS - semiDays);

export async function tickLeagues(db: Db, now: Date): Promise<LeagueTickResult> {
  const result: LeagueTickResult = { locked: 0, cancelled: 0, matchesCreated: 0, matchesResolved: 0, finalized: [] };
  const active = await db.select({ id: leagues.id }).from(leagues).where(inArray(leagues.status, ["open", "live"]));
  for (const { id } of active) {
    await db.transaction(async (tx) => {
      const [l0] = await tx.select().from(leagues).where(eq(leagues.id, id)).for("update");
      if (!l0) return;
      let l = l0;
      if (l.status === "open") {
        if (now.getTime() < l.startsAt.getTime()) return;
        const members = await tx.select({ userId: leagueMembers.userId }).from(leagueMembers).where(eq(leagueMembers.leagueId, l.id));
        if (members.length < LEAGUE_MIN_MEMBERS) {
          await tx.update(leagues).set({ status: "cancelled", finalizedAt: now }).where(eq(leagues.id, l.id));
          result.cancelled++;
          return;
        }
        await lockLeague(tx, l, members.map((m) => m.userId), now);
        result.locked++;
        const [fresh] = await tx.select().from(leagues).where(eq(leagues.id, id));
        l = fresh!;
      }
      if (l.status !== "live") return;
      const r = await advanceLeague(tx, l, now);
      result.matchesCreated += r.created;
      result.matchesResolved += r.resolved;
      if (r.champion) result.finalized.push({ leagueId: l.id, championUserId: r.champion });
    });
  }
  return result;
}

const scheduleMondays = (l: LeagueRow) => mondaysOfMonth(l.monthId).filter((id) => dayBounds(id).start.getTime() >= l.startsAt.getTime()).slice(0, l.weeks);

async function lockLeague(tx: Tx, l: LeagueRow, memberIds: string[], now: Date): Promise<void> {
  const mondays = scheduleMondays(l);
  const shape = leagueShape(memberIds.length, mondays.length);
  const pairings = roundRobinPairings(shuffleRoster(memberIds, l.id), shape.regularWeeks);
  const rows: (typeof leagueMatches.$inferInsert)[] = [];
  pairings.forEach((week, w) => {
    const startsAt = dayBounds(mondays[w]!).start;
    const endsAt = dayBounds(addDaysToDayId(mondays[w]!, WEEK_DAYS)).start;
    week.forEach((p, slot) => {
      rows.push({
        leagueId: l.id,
        stage: "regular",
        week: w,
        slot,
        userAId: p.a,
        userBId: p.b,
        windowStartsAt: startsAt,
        windowEndsAt: endsAt,
        resolved: p.b === null,
        profitA: p.b === null ? 0 : null,
        profitB: p.b === null ? 0 : null,
        resolvedAt: p.b === null ? now : null,
      });
    });
  });
  await tx.insert(leagueMatches).values(rows);
  await tx.update(leagues).set({ status: "live", playoffs: shape.playoffs, lockedAt: now }).where(eq(leagues.id, l.id));
}

async function profitOf(tx: Tx, contestId: string, userId: string, bankroll: number): Promise<number> {
  const [e] = await tx
    .select({ score: contestEntries.finalScore })
    .from(contestEntries)
    .where(and(eq(contestEntries.contestId, contestId), eq(contestEntries.userId, userId)));
  return e?.score === null || e?.score === undefined ? 0 : e.score - bankroll;
}

async function advanceLeague(tx: Tx, l: LeagueRow, now: Date): Promise<{ created: number; resolved: number; champion: string | null }> {
  let created = 0;
  let resolved = 0;
  let champion: string | null = null;
  const mondays = scheduleMondays(l);
  const semiDays = playoffSemiDays(mondays.at(-1)!);

  for (let pass = 0; pass < 3; pass++) {
    const rows = await tx.select().from(leagueMatches).where(eq(leagueMatches.leagueId, l.id)).orderBy(asc(leagueMatches.week), asc(leagueMatches.slot));

    // 1. Resolve duels that finished.
    for (const m of rows) {
      if (m.resolved || !m.contestId || !m.userAId || !m.userBId) continue;
      const [c] = await tx
        .select({ status: contests.status, winnerUserId: contests.winnerUserId, bankroll: contests.bankroll })
        .from(contests)
        .where(eq(contests.id, m.contestId));
      if (!c || (c.status !== "final" && c.status !== "cancelled")) continue;
      let winner = c.status === "final" ? c.winnerUserId : null;
      if (!winner && m.stage !== "regular") winner = (m.seedA ?? 99) <= (m.seedB ?? 99) ? m.userAId : m.userBId; // playoff draw: higher seed
      const profitA = await profitOf(tx, m.contestId, m.userAId, c.bankroll);
      const profitB = await profitOf(tx, m.contestId, m.userBId, c.bankroll);
      await tx.update(leagueMatches).set({ resolved: true, winnerUserId: winner, profitA, profitB, resolvedAt: now }).where(eq(leagueMatches.id, m.id));
      Object.assign(m, { resolved: true, winnerUserId: winner, profitA, profitB });
      resolved++;
    }

    // 2. Create duels whose window has begun.
    for (const m of rows) {
      if (m.resolved || m.contestId || !m.userAId || !m.userBId) continue;
      let { windowStartsAt: startsAt, windowEndsAt: endsAt } = m;
      if (endsAt.getTime() <= now.getTime()) {
        // Runs late (e.g. downtime): play the rest of the span from today.
        startsAt = dayBounds(dayIdFor(now)).start;
        endsAt = dayBounds(addDaysToDayId(dayIdFor(now), lengthDays(m.stage, semiDays))).start;
      }
      if (startsAt.getTime() > now.getTime()) continue;
      const c = await createLinkedDuel(tx, {
        name: `${l.name} · ${m.stage === "regular" ? `Week ${m.week + 1}` : m.stage === "semi" ? "Semifinal" : "Final"}`,
        leagueId: l.id,
        groupId: l.groupId,
        leagues: l.leagueFilter ? [l.leagueFilter] : null,
        startsAt,
        endsAt,
        userAId: m.userAId,
        userBId: m.userBId,
        now,
      });
      await tx.update(leagueMatches).set({ contestId: c.id, windowStartsAt: startsAt, windowEndsAt: endsAt }).where(eq(leagueMatches.id, m.id));
      m.contestId = c.id;
      created++;
    }

    // 3. Advance the stage.
    const regular = rows.filter((m) => m.stage === "regular");
    if (!regular.every((m) => m.resolved)) break;
    const semis = rows.filter((m) => m.stage === "semi");
    const final = rows.find((m) => m.stage === "final");
    if (!l.playoffs) {
      champion = (await standingsFor(tx, l))[0]!.userId;
      break;
    }
    if (final?.resolved) {
      champion = final.winnerUserId;
      break;
    }
    const win = playoffWindows(mondays.at(-1)!);
    if (semis.length === 0) {
      const standings = await standingsFor(tx, l);
      await tx.insert(leagueMatches).values(
        playoffSemis(standings).map((s) => ({
          leagueId: l.id,
          stage: "semi" as const,
          week: mondays.length - 1,
          slot: s.slot,
          userAId: s.userAId,
          userBId: s.userBId,
          seedA: s.seedA,
          seedB: s.seedB,
          windowStartsAt: win.semi.startsAt,
          windowEndsAt: win.semi.endsAt,
        })),
      );
      continue;
    }
    if (!final && semis.every((m) => m.resolved)) {
      const [s0, s1] = semis;
      const seedOf = (m: LeagueMatch) => (m.winnerUserId === m.userAId ? m.seedA : m.seedB);
      await tx.insert(leagueMatches).values({
        leagueId: l.id,
        stage: "final",
        week: mondays.length - 1,
        slot: 0,
        userAId: s0!.winnerUserId,
        userBId: s1!.winnerUserId,
        seedA: seedOf(s0!),
        seedB: seedOf(s1!),
        windowStartsAt: win.final.startsAt,
        windowEndsAt: win.final.endsAt,
      });
      continue;
    }
    break;
  }

  if (champion) {
    await tx.update(leagues).set({ status: "final", championUserId: champion, finalizedAt: now }).where(eq(leagues.id, l.id));
  }
  return { created, resolved, champion };
}

function playoffSemiDays(lastMonday: string): number {
  const w = playoffWindows(lastMonday);
  return Math.round((w.semi.endsAt.getTime() - w.semi.startsAt.getTime()) / 86_400_000);
}

async function memberIdsOf(q: Tx | Db, leagueId: string): Promise<string[]> {
  const rows = await q.select({ userId: leagueMembers.userId }).from(leagueMembers).where(eq(leagueMembers.leagueId, leagueId));
  return rows.map((r) => r.userId);
}

/** Regular-season standings (decided matches only). */
async function standingsFor(q: Tx | Db, l: LeagueRow): Promise<LeagueStandingRow[]> {
  const ids = await memberIdsOf(q, l.id);
  const rows = await q
    .select()
    .from(leagueMatches)
    .where(and(eq(leagueMatches.leagueId, l.id), eq(leagueMatches.stage, "regular"), eq(leagueMatches.resolved, true)));
  const results: LeagueResult[] = rows.map((m) => ({
    userAId: m.userAId!,
    userBId: m.userBId,
    winnerUserId: m.winnerUserId,
    bye: m.userBId === null,
    profitA: m.profitA ?? 0,
    profitB: m.profitB ?? 0,
  }));
  return leagueStandings(ids, results, l.id);
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

export interface LeagueListItem {
  league: LeagueRow;
  members: number;
  groupName: string;
  championName: string | null;
  joined: boolean;
}

async function toListItems(db: Db, list: LeagueRow[], viewerId: string | null): Promise<LeagueListItem[]> {
  if (list.length === 0) return [];
  const ids = list.map((l) => l.id);
  const counts = await db
    .select({ leagueId: leagueMembers.leagueId, n: sql<number>`count(*)::int` })
    .from(leagueMembers)
    .where(inArray(leagueMembers.leagueId, ids))
    .groupBy(leagueMembers.leagueId);
  const mine = viewerId
    ? await db.select({ leagueId: leagueMembers.leagueId }).from(leagueMembers).where(and(inArray(leagueMembers.leagueId, ids), eq(leagueMembers.userId, viewerId)))
    : [];
  const gs = await db.select({ id: groups.id, name: groups.name }).from(groups).where(inArray(groups.id, [...new Set(list.map((l) => l.groupId))]));
  const uids = [...new Set(list.map((l) => l.championUserId).filter((x): x is string => !!x))];
  const us = uids.length ? await db.select({ id: user.id, name: user.displayName }).from(user).where(inArray(user.id, uids)) : [];
  return list.map((league) => ({
    league,
    members: counts.find((c) => c.leagueId === league.id)?.n ?? 0,
    groupName: gs.find((g) => g.id === league.groupId)?.name ?? "Group",
    championName: us.find((u) => u.id === league.championUserId)?.name ?? null,
    joined: mine.some((m) => m.leagueId === league.id),
  }));
}

export async function listGroupLeagues(db: Db, groupId: string, viewerId: string | null, limit = 12): Promise<LeagueListItem[]> {
  const rows = await db.select().from(leagues).where(eq(leagues.groupId, groupId)).orderBy(desc(leagues.createdAt)).limit(limit);
  return toListItems(db, rows, viewerId);
}

/** Leagues the user is in, plus open/live ones in their groups. */
export async function listLeaguesForUser(db: Db, userId: string, limit = 30): Promise<LeagueListItem[]> {
  const rows = await db
    .select()
    .from(leagues)
    .where(
      sql`${leagues.id} in (select league_id from league_members where user_id = ${userId})
        or (${leagues.status} in ('open','live') and ${leagues.groupId} in (select group_id from group_members where user_id = ${userId}))`,
    )
    .orderBy(desc(leagues.createdAt))
    .limit(limit);
  return toListItems(db, rows, userId);
}

export interface LeagueMatchDetail {
  id: string;
  stage: LeagueStage;
  week: number;
  slot: number;
  userA: { id: string; name: string; seed: number | null } | null;
  userB: { id: string; name: string; seed: number | null } | null;
  bye: boolean;
  resolved: boolean;
  winnerUserId: string | null;
  scoreA: number | null;
  scoreB: number | null;
  contestId: string | null;
  contestStatus: string | null;
  windowStartsAt: Date;
  windowEndsAt: Date;
}

export interface LeagueDetail {
  league: LeagueRow;
  groupName: string;
  championName: string | null;
  members: { userId: string; displayName: string }[];
  standings: (LeagueStandingRow & { displayName: string })[];
  matches: LeagueMatchDetail[];
  /** Mondays of the schedule as day ids. */
  mondays: string[];
}

export async function getLeagueDetail(db: Db, leagueId: string): Promise<LeagueDetail | null> {
  const [league] = await db.select().from(leagues).where(eq(leagues.id, leagueId));
  if (!league) return null;
  const members = await db
    .select({ userId: leagueMembers.userId, displayName: user.displayName })
    .from(leagueMembers)
    .innerJoin(user, eq(user.id, leagueMembers.userId))
    .where(eq(leagueMembers.leagueId, leagueId))
    .orderBy(asc(leagueMembers.joinedAt));
  const name = new Map(members.map((m) => [m.userId, m.displayName]));
  const rows = await db.select().from(leagueMatches).where(eq(leagueMatches.leagueId, leagueId)).orderBy(asc(leagueMatches.week), asc(leagueMatches.slot));
  const cids = rows.map((r) => r.contestId).filter((x): x is string => !!x);
  const cs = cids.length ? await db.select({ id: contests.id, status: contests.status }).from(contests).where(inArray(contests.id, cids)) : [];
  const scores = cids.length
    ? await db.select({ contestId: contestEntries.contestId, userId: contestEntries.userId, score: contestEntries.finalScore }).from(contestEntries).where(inArray(contestEntries.contestId, cids))
    : [];
  const scoreOf = (cid: string | null, uid: string | null) => (cid && uid ? (scores.find((s) => s.contestId === cid && s.userId === uid)?.score ?? null) : null);
  const side = (id: string | null, seed: number | null) => (id ? { id, name: name.get(id) ?? "Player", seed } : null);
  const [g] = await db.select({ name: groups.name }).from(groups).where(eq(groups.id, league.groupId));
  const standings = league.lockedAt ? await standingsFor(db, league) : members.map((m, i) => ({ userId: m.userId, rank: i + 1, wins: 0, losses: 0, draws: 0, byes: 0, profit: 0 }));
  return {
    league,
    groupName: g?.name ?? "Group",
    championName: league.championUserId ? (name.get(league.championUserId) ?? null) : null,
    members,
    standings: standings.map((s) => ({ ...s, displayName: name.get(s.userId) ?? "Player" })),
    matches: rows.map((m) => ({
      id: m.id,
      stage: m.stage,
      week: m.week,
      slot: m.slot,
      userA: side(m.userAId, m.seedA),
      userB: side(m.userBId, m.seedB),
      bye: m.stage === "regular" && m.userBId === null,
      resolved: m.resolved,
      winnerUserId: m.winnerUserId,
      scoreA: scoreOf(m.contestId, m.userAId),
      scoreB: scoreOf(m.contestId, m.userBId),
      contestId: m.contestId,
      contestStatus: cs.find((c) => c.id === m.contestId)?.status ?? null,
      windowStartsAt: m.windowStartsAt,
      windowEndsAt: m.windowEndsAt,
    })),
    mondays: scheduleMondays(league),
  };
}

export async function getLeagueLinkForContest(db: Db, contestId: string): Promise<{ leagueId: string; name: string; label: string } | null> {
  const [r] = await db
    .select({ leagueId: leagues.id, name: leagues.name, stage: leagueMatches.stage, week: leagueMatches.week })
    .from(leagueMatches)
    .innerJoin(leagues, eq(leagues.id, leagueMatches.leagueId))
    .where(eq(leagueMatches.contestId, contestId));
  return r ? { leagueId: r.leagueId, name: r.name, label: r.stage === "regular" ? `Week ${r.week + 1}` : r.stage === "semi" ? "Semifinal" : "Final" } : null;
}
