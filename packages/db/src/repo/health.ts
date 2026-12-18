// Healthy-play data (ADR 0010): self-set limits and breaks, own-data activity time, and the summaries built
// from them. Nothing here is shared with other players or any third party.
import {
  BREAK_OPTIONS_HOURS,
  activityCredit,
  addDaysToDayId,
  breakMessage,
  dayBounds,
  dayIdFor,
  isOnBreak,
  realityCheckTriggered,
  resolveBreak,
  weekBounds,
  type BreakOption,
} from "@alg/core";
import { and, eq, gte, inArray, isNull, lt, sql } from "drizzle-orm";
import type { Db } from "../client";
import { bets, userActivityDays, userPlaySettings, userStreaks } from "../schema";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type Q = Tx | Db;

export type PlayLimitCode = "on_break" | "daily_limit";

/** A placement refused by the player's own limits. `message` is kind, player-facing copy. */
export class PlayLimitError extends Error {
  constructor(
    public readonly code: PlayLimitCode,
    message: string,
  ) {
    super(message);
    this.name = "PlayLimitError";
  }
}

export interface PlaySettings {
  dailyBetLimit: number | null;
  reminderMinutes: number | null;
  breakUntil: Date | null;
  reminderDismissedDay: string | null;
  realityCheckDay: string | null;
}

const EMPTY: PlaySettings = { dailyBetLimit: null, reminderMinutes: null, breakUntil: null, reminderDismissedDay: null, realityCheckDay: null };

export async function getPlaySettings(q: Q, userId: string): Promise<PlaySettings> {
  const [row] = await q.select().from(userPlaySettings).where(eq(userPlaySettings.userId, userId));
  return row
    ? {
        dailyBetLimit: row.dailyBetLimit,
        reminderMinutes: row.reminderMinutes,
        breakUntil: row.breakUntil,
        reminderDismissedDay: row.reminderDismissedDay,
        realityCheckDay: row.realityCheckDay,
      }
    : { ...EMPTY };
}

/** Throws PlayLimitError while the player's chosen break is in effect (contest entries, pool picks). */
export async function assertNotOnBreak(q: Q, userId: string, now: Date): Promise<void> {
  const [row] = await q.select({ breakUntil: userPlaySettings.breakUntil }).from(userPlaySettings).where(eq(userPlaySettings.userId, userId));
  if (row && isOnBreak(row.breakUntil, now)) throw new PlayLimitError("on_break", breakMessage(row.breakUntil!));
}

/** Saves the daily bet-count limit and time reminder (null = off). Changing the reminder re-arms today's banner. */
export async function savePlayLimits(
  db: Db,
  userId: string,
  limits: { dailyBetLimit: number | null; reminderMinutes: number | null },
  now: Date,
): Promise<void> {
  await db
    .insert(userPlaySettings)
    .values({ userId, ...limits, updatedAt: now })
    .onConflictDoUpdate({
      target: userPlaySettings.userId,
      set: { ...limits, reminderDismissedDay: null, updatedAt: now },
    });
}

export type StartBreakResult = { ok: true; until: Date } | { ok: false; message: string; until: Date };

/**
 * Starts or extends a break. A break is never shortened or lifted: asking for something that would end
 * before the current break is refused and the current end time is kept.
 */
export async function startBreak(db: Db, userId: string, option: BreakOption, now: Date): Promise<StartBreakResult> {
  if (!(option in BREAK_OPTIONS_HOURS)) throw new RangeError("unknown break option");
  return db.transaction(async (tx) => {
    await tx.insert(userPlaySettings).values({ userId, updatedAt: now }).onConflictDoNothing();
    const [row] = await tx.select().from(userPlaySettings).where(eq(userPlaySettings.userId, userId)).for("update");
    const res = resolveBreak(row!.breakUntil, now, option);
    if (!res.ok)
      return { ok: false as const, until: row!.breakUntil!, message: "Your break is already set for longer than that. A break can be extended but not shortened." };
    await tx.update(userPlaySettings).set({ breakUntil: res.until, updatedAt: now }).where(eq(userPlaySettings.userId, userId));
    // A new break (not an extension of a running one) starts today: its days pause the play streak.
    if (!isOnBreak(row!.breakUntil, now)) {
      await tx.insert(userStreaks).values({ userId, breakFromDay: dayIdFor(now), updatedAt: now }).onConflictDoUpdate({ target: userStreaks.userId, set: { breakFromDay: dayIdFor(now) } });
    }
    return { ok: true as const, until: res.until };
  });
}

export async function dismissReminder(db: Db, userId: string, dayId: string, now: Date): Promise<void> {
  await db
    .insert(userPlaySettings)
    .values({ userId, reminderDismissedDay: dayId, updatedAt: now })
    .onConflictDoUpdate({ target: userPlaySettings.userId, set: { reminderDismissedDay: dayId, updatedAt: now } });
}

export async function dismissRealityCheck(db: Db, userId: string, dayId: string, now: Date): Promise<void> {
  await db
    .insert(userPlaySettings)
    .values({ userId, realityCheckDay: dayId, updatedAt: now })
    .onConflictDoUpdate({ target: userPlaySettings.userId, set: { realityCheckDay: dayId, updatedAt: now } });
}

// ---------------------------------------------------------------------------
// Bet counts, activity
// ---------------------------------------------------------------------------

/** Placements by the user on a New York day, season and contest alike. A round robin counts as one. */
export async function countPlacementsOnDay(q: Q, userId: string, dayId: string): Promise<number> {
  const { start, end } = dayBounds(dayId);
  const [row] = await q
    .select({ n: sql<number>`count(distinct coalesce(${bets.groupId}, ${bets.id}))::int` })
    .from(bets)
    .where(and(eq(bets.userId, userId), gte(bets.placedAt, start), lt(bets.placedAt, end)));
  return row?.n ?? 0;
}

/**
 * Records one activity ping. Server-side throttle: pings less than a minute after the previous accepted one
 * are ignored. Time credited follows core `activityCredit`. Returns whether the ping was counted.
 */
export async function recordActivityPing(db: Db, userId: string, now: Date): Promise<boolean> {
  const dayId = dayIdFor(now);
  return db.transaction(async (tx) => {
    const first = await tx
      .insert(userActivityDays)
      .values({ userId, dayId, firstSeenAt: now, lastSeenAt: now, activeSeconds: activityCredit(null, now).creditSeconds })
      .onConflictDoNothing()
      .returning({ userId: userActivityDays.userId });
    if (first.length > 0) return true;
    const [row] = await tx
      .select()
      .from(userActivityDays)
      .where(and(eq(userActivityDays.userId, userId), eq(userActivityDays.dayId, dayId)))
      .for("update");
    if (!row) return false;
    const credit = activityCredit(row.lastSeenAt, now);
    if (!credit.accept) return false;
    await tx
      .update(userActivityDays)
      .set({ lastSeenAt: now, activeSeconds: row.activeSeconds + credit.creditSeconds })
      .where(and(eq(userActivityDays.userId, userId), eq(userActivityDays.dayId, dayId)));
    return true;
  });
}

export async function getActivitySeconds(q: Q, userId: string, dayId: string): Promise<number> {
  const [row] = await q
    .select({ s: userActivityDays.activeSeconds })
    .from(userActivityDays)
    .where(and(eq(userActivityDays.userId, userId), eq(userActivityDays.dayId, dayId)));
  return row?.s ?? 0;
}

// ---------------------------------------------------------------------------
// Summaries
// ---------------------------------------------------------------------------

export interface PlayWeekSummary {
  /** Monday day id of the week summarised (New York) */
  weekId: string;
  daysActive: number;
  activeSeconds: number;
  todaySeconds: number;
  betsPlaced: number;
  coinsStaked: number;
  /** Realized net of season bets settled or closed this week (payout minus stake), coins */
  net: number;
  /** Realized net of season bets settled today */
  netToday: number;
}

const SETTLED = ["won", "lost", "push", "void", "closed"] as const;

async function realizedNet(q: Q, userId: string, start: Date, end: Date): Promise<number> {
  const [row] = await q
    .select({ net: sql<number>`coalesce(sum(coalesce(${bets.payout}, 0) - ${bets.stake}), 0)::float8` })
    .from(bets)
    .where(and(eq(bets.userId, userId), isNull(bets.contestId), inArray(bets.status, [...SETTLED]), gte(bets.settledAt, start), lt(bets.settledAt, end)));
  return row?.net ?? 0;
}

/** Season-wallet net realized on one New York day (what the reality check looks at). */
export async function getNetOnDay(q: Q, userId: string, dayId: string): Promise<number> {
  const { start, end } = dayBounds(dayId);
  return realizedNet(q, userId, start, end);
}

/** The Monday-to-Sunday week containing `now`: time on site, bets placed, coins staked and realized net. */
export async function getPlayWeekSummary(db: Db, userId: string, now: Date): Promise<PlayWeekSummary> {
  const wk = weekBounds(now);
  const today = dayIdFor(now);
  const days = await db
    .select({ dayId: userActivityDays.dayId, s: userActivityDays.activeSeconds })
    .from(userActivityDays)
    .where(and(eq(userActivityDays.userId, userId), gte(userActivityDays.dayId, wk.id), lt(userActivityDays.dayId, addDaysToDayId(wk.id, 7))));
  const [placed] = await db
    .select({
      n: sql<number>`count(distinct coalesce(${bets.groupId}, ${bets.id}))::int`,
      staked: sql<number>`coalesce(sum(${bets.stake}), 0)::float8`,
    })
    .from(bets)
    .where(and(eq(bets.userId, userId), isNull(bets.contestId), gte(bets.placedAt, wk.start), lt(bets.placedAt, wk.end)));
  return {
    weekId: wk.id,
    daysActive: days.length,
    activeSeconds: days.reduce((s, d) => s + d.s, 0),
    todaySeconds: days.find((d) => d.dayId === today)?.s ?? 0,
    betsPlaced: placed?.n ?? 0,
    coinsStaked: placed?.staked ?? 0,
    net: await realizedNet(db, userId, wk.start, wk.end),
    netToday: await getNetOnDay(db, userId, today),
  };
}

/** True when the reality-check card should show: a big one-day loss that has not been dismissed today. */
export async function shouldShowRealityCheck(db: Db, userId: string, now: Date): Promise<boolean> {
  const today = dayIdFor(now);
  const s = await getPlaySettings(db, userId);
  if (s.realityCheckDay === today) return false;
  return realityCheckTriggered(await getNetOnDay(db, userId, today));
}
