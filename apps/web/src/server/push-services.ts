import { after } from "next/server";
// Web push delivery (docs/ARCHITECTURE.md "Web push"). Pushes ride on in-app notifications: when notify() creates a
// row and the player has opted in (has a subscription) and left the category on, a push goes out, subject to
// quiet hours and a daily cap. Everything here swallows errors: push never fails or undoes the action behind it.
import * as webpush from "web-push";
import {
  PUSH_FAILURE_LIMIT,
  PUSH_PENDING_MAX_AGE_HOURS,
  PUSH_SEND_TIMEOUT_MS,
  decidePush,
  dayIdFor,
  addDaysToDayId,
  bookHourFor,
  formatNotification,
  isQuietHour,
  notificationCategory,
  isNotificationKind,
  STREAK_AT_RISK_HOUR,
  streakAtRiskEligible,
  type NotificationKind,
} from "@alg/core";
import {
  countPushedToday,
  deletePushSubscriptionById,
  getPushPrefs,
  listPushSubscriptions,
  notify,
  recordPushFailure,
  recordPushSuccess,
  schema,
  setNotificationCreatedHook,
  type Db,
} from "@alg/db";
import { and, eq, gt, lt } from "drizzle-orm";

// --- VAPID ------------------------------------------------------------------------------------

export interface Vapid {
  publicKey: string;
  privateKey: string;
  subject: string;
}

const g = globalThis as unknown as { __algVapid?: Vapid | null; __algPushSender?: PushSender };

/**
 * VAPID keys from the environment. Outside production, missing keys are generated for this process (with a warning;
 * subscriptions from an earlier run stop working). In production, missing keys mean push is disabled: null, never a crash.
 */
export function getVapid(): Vapid | null {
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  if (publicKey && privateKey) return { publicKey, privateKey, subject: process.env.VAPID_SUBJECT?.trim() || "mailto:admin@example.com" };
  if (process.env.NODE_ENV === "production") return null;
  if (g.__algVapid === undefined) {
    const k = webpush.generateVAPIDKeys();
    g.__algVapid = { ...k, subject: process.env.VAPID_SUBJECT?.trim() || "mailto:dev@example.com" };
    console.warn("[push] VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY not set: generated throwaway dev keys (see .env.example)");
  }
  return g.__algVapid;
}

export const pushEnabled = (): boolean => getVapid() !== null;

// --- Sender -----------------------------------------------------------------------------------

export interface PushTarget {
  endpoint: string;
  p256dh: string;
  auth: string;
}
export type PushResult = { ok: true } | { ok: false; statusCode?: number };
/** Sends one payload to one device. Injected in tests. */
export type PushSender = (target: PushTarget, payload: string) => Promise<PushResult>;

export const webPushSender: PushSender = async (t, payload) => {
  const vapid = getVapid();
  if (!vapid) return { ok: false };
  try {
    await webpush.sendNotification({ endpoint: t.endpoint, keys: { p256dh: t.p256dh, auth: t.auth } }, payload, {
      vapidDetails: { subject: vapid.subject, publicKey: vapid.publicKey, privateKey: vapid.privateKey },
      TTL: 6 * 3600,
      timeout: PUSH_SEND_TIMEOUT_MS,
    });
    return { ok: true };
  } catch (e) {
    return { ok: false, statusCode: (e as { statusCode?: number }).statusCode };
  }
};

/** Replace the sender (tests). Pass null to restore the real one. */
export function setPushSender(s: PushSender | null): void {
  g.__algPushSender = s ?? undefined;
}
const currentSender = (): PushSender => g.__algPushSender ?? webPushSender;

function withTimeout<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  let t: ReturnType<typeof setTimeout>;
  return Promise.race([p, new Promise<T>((r) => (t = setTimeout(() => r(fallback), ms)))]).finally(() => clearTimeout(t));
}

// --- Delivery ---------------------------------------------------------------------------------

export interface DeliverOptions {
  sender?: PushSender;
  now?: Date;
  /** Skip the quiet-hours hold (the flusher has already checked) */
  ignoreQuiet?: boolean;
}

export type DeliverOutcome = "sent" | "waiting" | "capped" | "skipped" | "failed";

/** Payload shape the service worker reads. */
export function pushPayload(kind: string, payload: Record<string, unknown>, href: string | null, id: string): string {
  const copy = formatNotification(kind, payload);
  const safeHref = href && href.startsWith("/") && !href.startsWith("//") ? href : "/notifications";
  return JSON.stringify({ title: copy.title, body: copy.body, href: safeHref, icon: "/icon.svg", tag: id });
}

/** Decide and (maybe) send the push for one stored notification. Idempotent: a notification is pushed at most once. */
export async function deliverPush(db: Db, notificationId: string, opts: DeliverOptions = {}): Promise<DeliverOutcome> {
  const now = opts.now ?? new Date();
  const sender = opts.sender ?? currentSender();
  const [n] = await db.select().from(schema.notifications).where(eq(schema.notifications.id, notificationId));
  if (!n || n.pushedAt || !isNotificationKind(n.kind)) return "skipped";
  const subs = await listPushSubscriptions(db, n.userId);
  if (subs.length === 0) return "skipped"; // not opted in
  const prefs = await getPushPrefs(db, n.userId);
  if (!prefs[notificationCategory(n.kind)]) {
    if (n.pushPending) await db.update(schema.notifications).set({ pushPending: false }).where(eq(schema.notifications.id, n.id));
    return "skipped";
  }
  const decision = decidePush(now, await countPushedToday(db, n.userId, now));
  if (decision === "wait" && !opts.ignoreQuiet) {
    if (!n.pushPending) await db.update(schema.notifications).set({ pushPending: true }).where(eq(schema.notifications.id, n.id));
    return "waiting";
  }
  if (decision === "drop") {
    if (n.pushPending) await db.update(schema.notifications).set({ pushPending: false }).where(eq(schema.notifications.id, n.id));
    return "capped";
  }
  const body = pushPayload(n.kind, n.payload, n.href, n.id);
  let anyOk = false;
  for (const s of subs) {
    const r = await withTimeout(sender({ endpoint: s.endpoint, p256dh: s.p256dh, auth: s.auth }, body).catch((): PushResult => ({ ok: false })), PUSH_SEND_TIMEOUT_MS, { ok: false } as PushResult);
    if (r.ok) {
      anyOk = true;
      await recordPushSuccess(db, s.id, now);
    } else if (r.statusCode === 404 || r.statusCode === 410) {
      await deletePushSubscriptionById(db, s.id);
    } else if ((await recordPushFailure(db, s.id)) >= PUSH_FAILURE_LIMIT) {
      await deletePushSubscriptionById(db, s.id);
    }
  }
  await db
    .update(schema.notifications)
    .set({ pushPending: false, ...(anyOk ? { pushedAt: now } : {}) })
    .where(eq(schema.notifications.id, n.id));
  return anyOk ? "sent" : "failed";
}

/** Registers delivery on notify(). Safe to call repeatedly. The hook is bounded and never throws. */
export function installPushHook(): void {
  setNotificationCreatedHook(async (db, n) => {
    if (!pushEnabled()) return;
    const run = async () => {
      try {
        await withTimeout(deliverPush(db, n.id, { now: new Date() }), PUSH_SEND_TIMEOUT_MS * 2, "failed" as DeliverOutcome);
      } catch (e) {
        console.error("[push] delivery failed", n.kind, e);
      }
    };
    // Inside a request, deliver after the response is sent so a bet, follow or settlement never waits on a push
    // service. Outside a request scope (scripts, tests) after() throws, so deliver inline.
    try {
      after(run);
    } catch {
      await run();
    }
  });
}

/** Tick: sends pushes held back by quiet hours once they end; drops ones that waited too long. */
export async function flushPendingPushes(db: Db, now: Date, opts: { sender?: PushSender } = {}): Promise<number> {
  try {
    const cutoff = new Date(now.getTime() - PUSH_PENDING_MAX_AGE_HOURS * 3_600_000);
    await db.update(schema.notifications).set({ pushPending: false }).where(and(eq(schema.notifications.pushPending, true), isNullOrOld(cutoff)));
    if (isQuietHour(now)) return 0;
    const pending = await db
      .select({ id: schema.notifications.id })
      .from(schema.notifications)
      .where(and(eq(schema.notifications.pushPending, true), gt(schema.notifications.createdAt, cutoff)))
      .orderBy(schema.notifications.createdAt)
      .limit(500);
    let sent = 0;
    for (const p of pending) if ((await deliverPush(db, p.id, { now, sender: opts.sender })) === "sent") sent += 1;
    return sent;
  } catch (e) {
    console.error("[push] flush failed", e);
    return 0;
  }
}
const isNullOrOld = (cutoff: Date) => lt(schema.notifications.createdAt, cutoff);

/**
 * Tick, evening New York: players with a live streak of at least the minimum who haven't visited today and are not on a
 * break get one "streak at risk" notification a day (deduped), which pushes like any other. Only opted-in players
 * (with a subscription) are considered, so nobody gets bell noise from a feature they didn't turn on.
 */
export async function sendStreakAtRiskPushes(db: Db, now: Date): Promise<number> {
  try {
    if (bookHourFor(now) < STREAK_AT_RISK_HOUR) return 0;
    const today = dayIdFor(now);
    const rows = await db
      .select({
        userId: schema.userStreaks.userId,
        current: schema.userStreaks.current,
        lastDay: schema.userStreaks.lastDay,
        breakUntil: schema.userPlaySettings.breakUntil,
      })
      .from(schema.userStreaks)
      .innerJoin(schema.pushSubscriptions, eq(schema.pushSubscriptions.userId, schema.userStreaks.userId))
      .leftJoin(schema.userPlaySettings, eq(schema.userPlaySettings.userId, schema.userStreaks.userId))
      .where(eq(schema.userStreaks.lastDay, addDaysToDayId(today, -1)));
    const seen = new Set<string>();
    let created = 0;
    for (const r of rows) {
      if (seen.has(r.userId)) continue;
      seen.add(r.userId);
      const onBreak = !!r.breakUntil && r.breakUntil.getTime() > now.getTime();
      if (!streakAtRiskEligible({ now, current: r.current, lastDay: r.lastDay, onBreak })) continue;
      if (await notify(db, { userId: r.userId, kind: "streak_at_risk" satisfies NotificationKind, payload: { days: r.current }, href: "/", dedupeKey: `streak-risk:${today}`, createdAt: now })) created += 1;
    }
    return created;
  } catch (e) {
    console.error("[push] streak at risk failed", e);
    return 0;
  }
}
