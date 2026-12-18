import { DEFAULT_PUSH_PREFS, dayBounds, dayIdFor, type NotificationCategory, type PushPrefs } from "@alg/core";
import { and, eq, gte, isNotNull, lt, sql } from "drizzle-orm";
import type { Db } from "../client";
import { notificationPrefs, notifications, pushSubscriptions } from "../schema";

export type PushSubscriptionRow = typeof pushSubscriptions.$inferSelect;

export interface PushSubscriptionInput {
  endpoint: string;
  p256dh: string;
  auth: string;
  userAgent?: string | null;
}

/** Opt in (or refresh) one device. An endpoint belongs to one browser profile, so a re-subscribe by another account moves it. */
export async function savePushSubscription(db: Db, userId: string, input: PushSubscriptionInput, now: Date): Promise<void> {
  await db
    .insert(pushSubscriptions)
    .values({ userId, endpoint: input.endpoint, p256dh: input.p256dh, auth: input.auth, userAgent: input.userAgent?.slice(0, 300) ?? null, createdAt: now })
    .onConflictDoUpdate({
      target: pushSubscriptions.endpoint,
      set: { userId, p256dh: input.p256dh, auth: input.auth, userAgent: input.userAgent?.slice(0, 300) ?? null, failureCount: 0 },
    });
}

/** Removes one device (or, with no endpoint, all of the player's devices). Returns rows removed. */
export async function removePushSubscriptions(db: Db, userId: string, endpoint?: string): Promise<number> {
  const rows = await db
    .delete(pushSubscriptions)
    .where(endpoint ? and(eq(pushSubscriptions.userId, userId), eq(pushSubscriptions.endpoint, endpoint)) : eq(pushSubscriptions.userId, userId))
    .returning({ id: pushSubscriptions.id });
  return rows.length;
}

export async function listPushSubscriptions(db: Db, userId: string): Promise<PushSubscriptionRow[]> {
  return db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, userId));
}

export async function hasPushSubscription(db: Db, userId: string): Promise<boolean> {
  const [r] = await db.select({ id: pushSubscriptions.id }).from(pushSubscriptions).where(eq(pushSubscriptions.userId, userId)).limit(1);
  return !!r;
}

export async function deletePushSubscriptionById(db: Db, id: string): Promise<void> {
  await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, id));
}

export async function recordPushSuccess(db: Db, id: string, now: Date): Promise<void> {
  await db.update(pushSubscriptions).set({ lastSuccessAt: now, failureCount: 0 }).where(eq(pushSubscriptions.id, id));
}

/** Counts a failed send; returns the new failure count. */
export async function recordPushFailure(db: Db, id: string): Promise<number> {
  const [r] = await db
    .update(pushSubscriptions)
    .set({ failureCount: sql`${pushSubscriptions.failureCount} + 1` })
    .where(eq(pushSubscriptions.id, id))
    .returning({ n: pushSubscriptions.failureCount });
  return r?.n ?? 0;
}

export async function getPushPrefs(db: Db, userId: string): Promise<PushPrefs> {
  const [r] = await db.select().from(notificationPrefs).where(eq(notificationPrefs.userId, userId));
  return r ? { bets: r.pushBets, competitions: r.pushCompetitions, social: r.pushSocial, achievements: r.pushAchievements } : { ...DEFAULT_PUSH_PREFS };
}

const PUSH_COLUMN = { bets: "pushBets", competitions: "pushCompetitions", social: "pushSocial", achievements: "pushAchievements" } as const;

export async function setPushCategory(db: Db, userId: string, category: NotificationCategory, enabled: boolean): Promise<void> {
  const col = PUSH_COLUMN[category];
  await db
    .insert(notificationPrefs)
    .values({ userId, [col]: enabled })
    .onConflictDoUpdate({ target: notificationPrefs.userId, set: { [col]: enabled } });
}

/** Pushes sent to the player on the New York day containing `now` (for the daily cap). */
export async function countPushedToday(db: Db, userId: string, now: Date): Promise<number> {
  const { start, end } = dayBounds(dayIdFor(now));
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), isNotNull(notifications.pushedAt), gte(notifications.pushedAt, start), lt(notifications.pushedAt, end)));
  return r?.n ?? 0;
}
