import { DEFAULT_NOTIFICATION_PREFS, NOTIFICATION_LIST_LIMIT, isCategoryEnabled, type NotificationCategory, type NotificationKind, type NotificationPrefs } from "@alg/core";
import { and, desc, eq, isNull, lt, sql } from "drizzle-orm";
import type { Db } from "../client";
import { notificationPrefs, notifications } from "../schema";

/**
 * Called after a notification row is created (web push delivery registers here). Must not throw or hang;
 * the callee bounds its own work. Kept on globalThis so every server bundle sees the one registration.
 */
export type NotificationCreatedHook = (db: Db, n: { id: string; userId: string; kind: NotificationKind; createdAt: Date }) => Promise<void>;
const hookHolder = globalThis as unknown as { __algNotifyHook?: NotificationCreatedHook };
export function setNotificationCreatedHook(hook: NotificationCreatedHook | null): void {
  hookHolder.__algNotifyHook = hook ?? undefined;
}

export type NotificationRow = typeof notifications.$inferSelect;

export interface NotificationInput {
  userId: string;
  kind: NotificationKind;
  payload?: Record<string, unknown>;
  href?: string | null;
  /** Unique per (user, event): a repeat emit is a no-op. */
  dedupeKey: string;
  createdAt?: Date;
}

export async function getNotificationPrefs(db: Db, userId: string): Promise<NotificationPrefs> {
  const [r] = await db.select().from(notificationPrefs).where(eq(notificationPrefs.userId, userId));
  return r ? { bets: r.bets, competitions: r.competitions, social: r.social, achievements: r.achievements } : { ...DEFAULT_NOTIFICATION_PREFS };
}

export async function setNotificationCategory(db: Db, userId: string, category: NotificationCategory, enabled: boolean): Promise<void> {
  await db
    .insert(notificationPrefs)
    .values({ userId, [category]: enabled })
    .onConflictDoUpdate({ target: notificationPrefs.userId, set: { [category]: enabled } });
}

/**
 * Creates a notification unless its category is muted or the dedupe key already exists.
 * Returns true when a row was created. Throws on database errors; use `notify` from event paths.
 */
export async function createNotification(db: Db, input: NotificationInput): Promise<boolean> {
  const [p] = await db.select().from(notificationPrefs).where(eq(notificationPrefs.userId, input.userId));
  if (p && !isCategoryEnabled(p, input.kind)) return false;
  const rows = await db
    .insert(notifications)
    .values({
      userId: input.userId,
      kind: input.kind,
      payload: input.payload ?? {},
      href: input.href ?? null,
      dedupeKey: input.dedupeKey,
      ...(input.createdAt ? { createdAt: input.createdAt } : {}),
    })
    .onConflictDoNothing()
    .returning({ id: notifications.id, createdAt: notifications.createdAt });
  const row = rows[0];
  if (!row) return false;
  const hook = hookHolder.__algNotifyHook;
  if (hook) {
    try {
      await hook(db, { id: row.id, userId: input.userId, kind: input.kind, createdAt: row.createdAt });
    } catch (e) {
      console.error("[notify] push hook failed", e); // a push problem never fails the notification
    }
  }
  return true;
}

/** Fire-and-forget form for event paths: a notification must never fail the action that caused it. */
export async function notify(db: Db, input: NotificationInput): Promise<boolean> {
  try {
    return await createNotification(db, input);
  } catch (e) {
    console.error("[notify] failed", input.kind, e);
    return false;
  }
}

export async function listNotifications(db: Db, userId: string, limit = NOTIFICATION_LIST_LIMIT): Promise<NotificationRow[]> {
  return db.select().from(notifications).where(eq(notifications.userId, userId)).orderBy(desc(notifications.createdAt), desc(notifications.id)).limit(limit);
}

export async function countUnreadNotifications(db: Db, userId: string): Promise<number> {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
  return r?.n ?? 0;
}

/** Marks one of the user's own notifications read (idempotent). Returns its href, or null if it is not theirs. */
export async function markNotificationRead(db: Db, userId: string, id: string, now: Date): Promise<{ href: string | null } | null> {
  const [row] = await db.select({ href: notifications.href }).from(notifications).where(and(eq(notifications.id, id), eq(notifications.userId, userId)));
  if (!row) return null;
  await db.update(notifications).set({ readAt: now }).where(and(eq(notifications.id, id), eq(notifications.userId, userId), isNull(notifications.readAt)));
  return { href: row.href };
}

export async function markAllNotificationsRead(db: Db, userId: string, now: Date): Promise<number> {
  const rows = await db
    .update(notifications)
    .set({ readAt: now })
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)))
    .returning({ id: notifications.id });
  return rows.length;
}

/** Retention: deletes notifications created before `before`. Returns rows deleted. */
export async function pruneNotifications(db: Db, before: Date): Promise<number> {
  const rows = await db.delete(notifications).where(lt(notifications.createdAt, before)).returning({ id: notifications.id });
  return rows.length;
}
