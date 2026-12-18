// Play streak, daily missions and main sport storage (progression.md sections 5, 6, 10). Rules are pure and live in core.
import {
  MISSION_REROLLS_PER_SLOT_PER_DAY,
  MISSION_SLOTS,
  UNDERDOG_MIN_RETURN_RATIO,
  advanceStreak,
  canSetMainSport,
  dayBounds,
  dayIdFor,
  drawMission,
  emptyMissionFacts,
  mainSportAt,
  seasonIdFor,
  type BreakWindow,
  type League,
  type MainChange,
  type MainSportEntry,
  type MissionFacts,
  type MissionKey,
  type StreakState,
  type StreakStep,
} from "@alg/core";
import { and, asc, eq, gte, inArray, isNull, lt, or, sql } from "drizzle-orm";
import type { Db } from "../client";
import { userMainSport, userMissionState, userMissions, userPlaySettings, userStreaks } from "../schema";

const rowsOf = <T>(res: unknown): T[] => (Array.isArray(res) ? res : (res as { rows: T[] }).rows) as T[];

// --- Streak -----------------------------------------------------------------------------------------

const toState = (r: typeof userStreaks.$inferSelect): StreakState => ({ current: r.current, longest: r.longest, freezes: r.freezes, lastDay: r.lastDay });

export async function getStreak(db: Db, userId: string): Promise<StreakState & { breakFromDay: string | null }> {
  const [r] = await db.select().from(userStreaks).where(eq(userStreaks.userId, userId));
  return r ? { ...toState(r), breakFromDay: r.breakFromDay } : { current: 0, longest: 0, freezes: 0, lastDay: null, breakFromDay: null };
}

/** The days a self-chosen break covers (ADR 0010), or null. Without a recorded start, only a break that is still running counts. */
function breakWindow(breakUntil: Date | null, breakFromDay: string | null, lastDay: string | null, today: string, now: Date): BreakWindow | null {
  if (!breakUntil) return null;
  const to = dayIdFor(breakUntil);
  if (breakFromDay) return { from: breakFromDay, to };
  if (breakUntil.getTime() > now.getTime()) return { from: lastDay ?? today, to };
  return null;
}

export interface StreakTouch extends StreakStep {
  previous: StreakState;
}

/**
 * Records a signed-in visit for `now`'s New York day. Idempotent per day. Missed days are settled in
 * `advanceStreak` (freezes, then breaks the streak) and days inside a self-chosen break are skipped.
 */
export async function touchStreak(db: Db, userId: string, now: Date): Promise<StreakTouch | null> {
  const today = dayIdFor(now);
  const [cur] = await db.select({ lastDay: userStreaks.lastDay }).from(userStreaks).where(eq(userStreaks.userId, userId));
  if (cur?.lastDay && cur.lastDay >= today) return null;
  return db.transaction(async (tx) => {
    await tx.insert(userStreaks).values({ userId, updatedAt: now }).onConflictDoNothing();
    const [row] = await tx.select().from(userStreaks).where(eq(userStreaks.userId, userId)).for("update");
    const [settings] = await tx.select({ breakUntil: userPlaySettings.breakUntil }).from(userPlaySettings).where(eq(userPlaySettings.userId, userId));
    const previous = toState(row!);
    const step = advanceStreak(previous, today, breakWindow(settings?.breakUntil ?? null, row!.breakFromDay, previous.lastDay, today, now));
    if (!step.newDay) return null;
    await tx
      .update(userStreaks)
      .set({ current: step.state.current, longest: step.state.longest, freezes: step.state.freezes, lastDay: step.state.lastDay, updatedAt: now })
      .where(eq(userStreaks.userId, userId));
    return { ...step, previous };
  });
}

// --- Main sport ----------------------------------------------------------------------------------------

export async function getMainHistory(db: Db, userId: string): Promise<MainSportEntry[]> {
  const rows = await db.select({ league: userMainSport.league, setAt: userMainSport.setAt }).from(userMainSport).where(eq(userMainSport.userId, userId)).orderBy(asc(userMainSport.setAt));
  return rows;
}

export async function getMainSport(db: Db, userId: string, now: Date): Promise<League | null> {
  return mainSportAt(await getMainHistory(db, userId), now);
}

/** Many users at once (flair). Latest pick per user. */
export async function getMainSports(db: Db, userIds: string[]): Promise<Map<string, League>> {
  const out = new Map<string, League>();
  if (userIds.length === 0) return out;
  const rows = await db.select({ userId: userMainSport.userId, league: userMainSport.league }).from(userMainSport).where(inArray(userMainSport.userId, userIds)).orderBy(asc(userMainSport.setAt));
  for (const r of rows) out.set(r.userId, r.league);
  return out;
}

/** Full main-sport history for many users at once (sport-board prize eligibility). */
export async function getMainHistories(db: Db, userIds: string[]): Promise<Map<string, MainSportEntry[]>> {
  const out = new Map<string, MainSportEntry[]>();
  if (userIds.length === 0) return out;
  const rows = await db.select({ userId: userMainSport.userId, league: userMainSport.league, setAt: userMainSport.setAt }).from(userMainSport).where(inArray(userMainSport.userId, userIds)).orderBy(asc(userMainSport.setAt));
  for (const r of rows) {
    const list = out.get(r.userId) ?? [];
    list.push({ league: r.league, setAt: r.setAt });
    out.set(r.userId, list);
  }
  return out;
}

export type SetMainResult = MainChange;

/** Picks (or switches) the main sport. The first pick is free; after that, one switch per season. */
export async function setMainSport(db: Db, userId: string, league: League, now: Date): Promise<SetMainResult> {
  return db.transaction(async (tx) => {
    await tx.insert(userStreaks).values({ userId, updatedAt: now }).onConflictDoNothing(); // row to lock against double submits
    await tx.select().from(userStreaks).where(eq(userStreaks.userId, userId)).for("update");
    const history = await tx.select({ league: userMainSport.league, setAt: userMainSport.setAt }).from(userMainSport).where(eq(userMainSport.userId, userId)).orderBy(asc(userMainSport.setAt));
    const res = canSetMainSport(history, now, league);
    if (res.ok) await tx.insert(userMainSport).values({ userId, seasonId: seasonIdFor(now), league, setAt: now });
    return res;
  });
}

// --- Missions ---------------------------------------------------------------------------------------------

export type MissionRow = typeof userMissions.$inferSelect;

export async function listActiveMissions(db: Db, userId: string): Promise<MissionRow[]> {
  return db.select().from(userMissions).where(and(eq(userMissions.userId, userId), eq(userMissions.status, "active"))).orderBy(asc(userMissions.slot));
}

export async function getMissionState(db: Db, userId: string): Promise<{ lastDealDay: string | null; lastRerollDay: string | null; dealCount: number }> {
  const [r] = await db.select().from(userMissionState).where(eq(userMissionState.userId, userId));
  return { lastDealDay: r?.lastDealDay ?? null, lastRerollDay: r?.lastRerollDay ?? null, dealCount: r?.dealCount ?? 0 };
}

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

async function lockMissionState(tx: Tx, userId: string) {
  await tx.insert(userMissionState).values({ userId }).onConflictDoNothing();
  const [state] = await tx.select().from(userMissionState).where(eq(userMissionState.userId, userId)).for("update");
  return state!;
}

/**
 * At the start of a New York day, deals one new mission into each empty slot (lazily, on the first visit).
 * Idempotent per day. A full hand gets nothing new. Draws are seeded by user and deal counter, so they are reproducible.
 * Returns the number of missions dealt.
 */
export async function dealMissions(db: Db, userId: string, now: Date, main: League | null): Promise<number> {
  const today = dayIdFor(now);
  const state0 = await getMissionState(db, userId);
  if (state0.lastDealDay === today) return 0;
  return db.transaction(async (tx) => {
    const state = await lockMissionState(tx, userId);
    if (state.lastDealDay === today) return 0;
    const held = await tx.select().from(userMissions).where(and(eq(userMissions.userId, userId), eq(userMissions.status, "active")));
    const taken = new Set(held.map((m) => m.slot));
    const exclude: MissionKey[] = held.map((m) => ({ templateId: m.templateId, league: m.league }));
    let count = state.dealCount;
    let dealt = 0;
    for (let slot = 0; slot < MISSION_SLOTS; slot++) {
      if (taken.has(slot)) continue;
      const key = drawMission(`${userId}:${count}`, main, exclude);
      count += 1;
      exclude.push(key);
      await tx.insert(userMissions).values({ userId, slot, templateId: key.templateId, league: key.league, dealtAt: now, dealtDay: today });
      dealt += 1;
    }
    await tx.update(userMissionState).set({ lastDealDay: today, dealCount: count }).where(eq(userMissionState.userId, userId));
    return dealt;
  });
}

export type RerollResult = { ok: true; mission: MissionRow } | { ok: false; reason: "used" | "not_found" };

/** Slots whose mission was rerolled on this New York day (each slot gets MISSION_REROLLS_PER_SLOT_PER_DAY free rerolls a day). */
export async function listRerolledSlotsToday(db: Db | Tx, userId: string, now: Date): Promise<number[]> {
  const rows = await db
    .select({ slot: userMissions.slot })
    .from(userMissions)
    .where(and(eq(userMissions.userId, userId), eq(userMissions.status, "rerolled"), gte(userMissions.rerolledAt, dayBounds(dayIdFor(now)).start)));
  return [...new Set(rows.map((r) => r.slot))];
}

/** Replaces one held mission with a fresh draw. Each slot may be rerolled MISSION_REROLLS_PER_SLOT_PER_DAY (1) time per New York day. */
export async function rerollMission(db: Db, userId: string, missionId: string, now: Date, main: League | null): Promise<RerollResult> {
  const today = dayIdFor(now);
  return db.transaction(async (tx) => {
    const state = await lockMissionState(tx, userId);
    const [mission] = await tx.select().from(userMissions).where(and(eq(userMissions.id, missionId), eq(userMissions.userId, userId), eq(userMissions.status, "active"))).for("update");
    if (!mission) return { ok: false as const, reason: "not_found" as const };
    if (MISSION_REROLLS_PER_SLOT_PER_DAY <= 0 || (await listRerolledSlotsToday(tx, userId, now)).includes(mission.slot)) return { ok: false as const, reason: "used" as const };
    const held = await tx.select().from(userMissions).where(and(eq(userMissions.userId, userId), eq(userMissions.status, "active")));
    const key = drawMission(`${userId}:${state.dealCount}`, main, held.map((m) => ({ templateId: m.templateId, league: m.league })));
    await tx.update(userMissions).set({ status: "rerolled", rerolledAt: now }).where(eq(userMissions.id, mission.id));
    const [fresh] = await tx.insert(userMissions).values({ userId, slot: mission.slot, templateId: key.templateId, league: key.league, dealtAt: now, dealtDay: today }).returning();
    await tx.update(userMissionState).set({ lastRerollDay: today, dealCount: state.dealCount + 1 }).where(eq(userMissionState.userId, userId));
    return { ok: true as const, mission: fresh! };
  });
}

/** Marks an active mission done. Returns false when it was not active (already completed): the caller then awards nothing new. */
export async function markMissionDone(db: Db, missionId: string, now: Date): Promise<boolean> {
  const rows = await db.update(userMissions).set({ status: "done", completedAt: now }).where(and(eq(userMissions.id, missionId), eq(userMissions.status, "active"))).returning({ id: userMissions.id });
  return rows.length > 0;
}

/** Missions completed on a New York day (for the "done today" line). */
export async function countMissionsDoneOn(db: Db, userId: string, from: Date, to: Date): Promise<number> {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(userMissions)
    .where(and(eq(userMissions.userId, userId), eq(userMissions.status, "done"), sql`${userMissions.completedAt} >= ${from.toISOString()}::timestamptz`, sql`${userMissions.completedAt} < ${to.toISOString()}::timestamptz`));
  return r?.n ?? 0;
}

// --- Mission facts (everything since `since`) ------------------------------------------------------------


/** Counts what mission progress needs, from existing data, relative to when the mission was dealt. */
export async function getMissionFacts(db: Db, userId: string, since: Date): Promise<MissionFacts> {
  const s = since.toISOString();
  const f = emptyMissionFacts();

  const placed = rowsOf<{ id: string; group_id: string | null; kind: string; tailed: string | null; market_type: string; league: League }>(
    await db.execute(sql`
      select b.id, b.group_id, b.kind, b.tailed_from_bet_id as tailed, bl.market_type, e.league
      from bets b join bet_legs bl on bl.bet_id = b.id join events e on e.id = bl.event_id
      where b.user_id = ${userId} and b.placed_at >= ${s}::timestamptz
    `),
  );
  const byBet = new Map<string, { unit: string; kind: string; tailed: boolean; legs: number; spread: boolean; leagues: Set<League> }>();
  for (const r of placed) {
    const b = byBet.get(r.id) ?? { unit: r.group_id ?? r.id, kind: r.kind, tailed: r.tailed !== null, legs: 0, spread: false, leagues: new Set<League>() };
    b.legs += 1;
    b.spread ||= r.market_type === "spread";
    b.leagues.add(r.league);
    byBet.set(r.id, b);
  }
  // Round robin parlays share a group: count each group once.
  const units = new Map<string, { kind: string; tailed: boolean; legs: number; spread: boolean; leagues: Set<League> }>();
  for (const b of byBet.values()) if (!units.has(b.unit)) units.set(b.unit, b);
  const leaguesSeen = new Set<League>();
  for (const u of units.values()) {
    f.bets += 1;
    if (u.legs > 1) f.parlays += 1;
    if (u.kind === "sgp") f.sgps += 1;
    if (u.spread) f.spreadBets += 1;
    if (u.tailed) f.tails += 1;
    for (const l of u.leagues) {
      leaguesSeen.add(l);
      f.betsByLeague[l] += 1;
    }
  }
  f.leaguesBet = leaguesSeen.size;

  const settled = rowsOf<{ id: string; status: string; stake: string | number; potential: string | number; market_type: string; league: League }>(
    await db.execute(sql`
      select b.id, b.status, b.stake, b.potential_payout as potential, bl.market_type, e.league
      from bets b join bet_legs bl on bl.bet_id = b.id join events e on e.id = bl.event_id
      where b.user_id = ${userId} and b.settled_at >= ${s}::timestamptz and b.status in ('won', 'lost', 'push')
    `),
  );
  const settledBets = new Map<string, { status: string; stake: number; potential: number; prop: boolean; leagues: Set<League> }>();
  for (const r of settled) {
    const b = settledBets.get(r.id) ?? { status: r.status, stake: Number(r.stake), potential: Number(r.potential), prop: false, leagues: new Set<League>() };
    b.prop ||= r.market_type === "player_prop";
    b.leagues.add(r.league);
    settledBets.set(r.id, b);
  }
  for (const b of settledBets.values()) {
    f.settled += 1;
    if (b.status !== "won") continue;
    f.wins += 1;
    if (b.prop) f.propWins += 1;
    if (b.stake > 0 && b.potential / b.stake >= UNDERDOG_MIN_RETURN_RATIO) f.underdogWins += 1;
    for (const l of b.leagues) f.winsByLeague[l] += 1;
  }

  const one = async (q: ReturnType<typeof sql>) => Number(rowsOf<{ n: number | string }>(await db.execute(q))[0]?.n ?? 0);
  f.duelWins = await one(sql`select count(*)::int as n from xp_entries where user_id = ${userId} and reason = 'duel_win' and created_at >= ${s}::timestamptz`);
  f.tournamentEntries = await one(sql`select count(*)::int as n from contest_entries ce join contests c on c.id = ce.contest_id where ce.user_id = ${userId} and c.kind = 'tournament' and ce.joined_at >= ${s}::timestamptz`);
  f.poolPicks = await one(sql`select count(*)::int as n from pool_picks where user_id = ${userId} and picked_at >= ${s}::timestamptz`);
  f.follows = await one(sql`select count(*)::int as n from follows where follower_id = ${userId} and created_at >= ${s}::timestamptz`);
  f.friendReactions = await one(sql`
    select count(*)::int as n from reactions r
    left join activity a on r.target_type = 'activity' and a.id = r.target_id
    left join bets b on r.target_type = 'bet' and b.id = r.target_id
    join follows fo on fo.follower_id = r.user_id and fo.followee_id = coalesce(a.actor_id, b.user_id)
    where r.user_id = ${userId} and r.created_at >= ${s}::timestamptz
  `);
  return f;
}

// --- Main sport XP helpers -----------------------------------------------------------------------------------

/** League of each event id. */
export async function getEventLeagues(db: Db, eventIds: string[]): Promise<Map<string, League>> {
  const out = new Map<string, League>();
  const ids = [...new Set(eventIds)];
  if (ids.length === 0) return out;
  const rows = rowsOf<{ id: string; league: League }>(await db.execute(sql`select id, league from events where id in (${sql.join(ids.map((i) => sql`${i}`), sql`, `)})`));
  for (const r of rows) out.set(r.id, r.league);
  return out;
}

/** Leagues of every leg of the player's first bet in [from, to) (a New York day), or null when there was none. */
export async function firstBetLeagues(db: Db, userId: string, from: Date, to: Date): Promise<League[] | null> {
  const rows = rowsOf<{ league: League }>(
    await db.execute(sql`
      select e.league from bet_legs bl join events e on e.id = bl.event_id
      where bl.bet_id = (select id from bets where user_id = ${userId} and placed_at >= ${from.toISOString()}::timestamptz and placed_at < ${to.toISOString()}::timestamptz order by placed_at asc, id asc limit 1)
    `),
  );
  return rows.length ? rows.map((r) => r.league) : null;
}

/**
 * True when the player did something quests or missions look at (bet, competition or pool entry, pool pick, group
 * join, follow, reaction) after the last refresh, so their progress shows on the next render instead of up to a
 * throttle window later.
 */
function actedSinceRefresh(userId: string) {
  const r = sql`"user_streaks"."refreshed_at"`;
  return sql`(exists (select 1 from bets where user_id = ${userId} and placed_at > ${r})
    or exists (select 1 from contest_entries where user_id = ${userId} and joined_at > ${r})
    or exists (select 1 from pool_entries where user_id = ${userId} and joined_at > ${r})
    or exists (select 1 from pool_picks where user_id = ${userId} and updated_at > ${r})
    or exists (select 1 from group_members where user_id = ${userId} and joined_at > ${r})
    or exists (select 1 from follows where follower_id = ${userId} and created_at > ${r})
    or exists (select 1 from reactions where user_id = ${userId} and created_at > ${r}))`;
}

/**
 * Claims the right to run a full progress refresh: true when none ran for this user within `windowMs` before `now`.
 * One atomic upsert, so concurrent renders (or instances) can't both claim it.
 */
export async function claimProgressRefresh(db: Db, userId: string, now: Date, windowMs: number): Promise<boolean> {
  const threshold = new Date(now.getTime() - windowMs);
  const rows = await db
    .insert(userStreaks)
    .values({ userId, refreshedAt: now, updatedAt: now })
    .onConflictDoUpdate({
      target: userStreaks.userId,
      set: { refreshedAt: now },
      setWhere: or(isNull(userStreaks.refreshedAt), lt(userStreaks.refreshedAt, threshold), actedSinceRefresh(userId)),
    })
    .returning({ userId: userStreaks.userId });
  return rows.length > 0;
}
