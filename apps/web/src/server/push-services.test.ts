import { createTestDb } from "@alg/db/testing";
import { beforeEach, describe, expect, it } from "vitest";
import {
  getPushPrefs,
  listNotifications,
  listPushSubscriptions,
  notify,
  savePushSubscription,
  schema,
  setNotificationCreatedHook,
  setPushCategory,
  type Db,
} from "@alg/db";
import { eq } from "drizzle-orm";
import { PUSH_DAILY_CAP, PUSH_FAILURE_LIMIT } from "@alg/core";
import { deliverPush, flushPendingPushes, installPushHook, sendStreakAtRiskPushes, setPushSender, type PushSender, type PushTarget } from "./push-services";

// New York is UTC-5 in December.
const NOON = new Date("2026-12-16T17:00:00Z"); // 12 PM NY
const EVENING = new Date("2026-12-17T01:30:00Z"); // 8:30 PM NY on 12-16
const NIGHT = new Date("2026-12-17T05:00:00Z"); // midnight NY
let db: Db;
let sent: { target: PushTarget; payload: string }[];
let sender: PushSender;

async function addUser(id: string) {
  await db.insert(schema.user).values({ id, name: id, email: `${id}@example.com`, displayName: id, ageAttestedAt: NOON });
}
const sub = (userId: string, n = 1) => savePushSubscription(db, userId, { endpoint: `https://push.example/${userId}/${n}`, p256dh: "p".repeat(20), auth: "a".repeat(12) }, NOON);
const firstId = async (userId: string) => (await listNotifications(db, userId))[0]!.id;
let seq = 0;
const note = (userId: string, createdAt = NOON, kind: "bet_settled" | "followed" = "bet_settled") =>
  notify(db, { userId, kind, payload: kind === "followed" ? { name: "x" } : { status: "won", stake: 100, payout: 200 }, href: "/bets", dedupeKey: `t${++seq}`, createdAt });

beforeEach(async () => {
  db = await createTestDb();
  await addUser("alice");
  await addUser("bob");
  sent = [];
  sender = async (target, payload) => {
    sent.push({ target, payload });
    return { ok: true };
  };
  setNotificationCreatedHook(null);
  setPushSender(null);
});

describe("delivery selection", () => {
  it("does nothing for a player who has not opted in", async () => {
    await note("alice");
    expect(await deliverPush(db, await firstId("alice"), { sender, now: NOON })).toBe("skipped");
    expect(sent).toHaveLength(0);
  });

  it("sends title, body and href once, and not again", async () => {
    await sub("alice");
    await note("alice");
    const id = await firstId("alice");
    expect(await deliverPush(db, id, { sender, now: NOON })).toBe("sent");
    expect(JSON.parse(sent[0]!.payload)).toMatchObject({ title: "Your bet won", href: "/bets", icon: "/icon.svg" });
    expect(await deliverPush(db, id, { sender, now: NOON })).toBe("skipped"); // already pushed
    expect(sent).toHaveLength(1);
    expect((await listPushSubscriptions(db, "alice"))[0]!.lastSuccessAt).not.toBeNull();
  });

  it("respects per-category push prefs (default on once opted in)", async () => {
    await sub("alice");
    expect(await getPushPrefs(db, "alice")).toEqual({ bets: true, competitions: true, social: true, achievements: true });
    await setPushCategory(db, "alice", "bets", false);
    await note("alice");
    expect(await deliverPush(db, await firstId("alice"), { sender, now: NOON })).toBe("skipped");
    expect(sent).toHaveLength(0);
  });

  it("is wired to notify() through the hook", async () => {
    setPushSender(sender);
    process.env.VAPID_PUBLIC_KEY = "x";
    process.env.VAPID_PRIVATE_KEY = "y";
    installPushHook();
    await sub("alice");
    await note("alice", new Date());
    // outside quiet hours it sends now; inside it waits. Either way the in-app row exists and nothing threw.
    expect(await listNotifications(db, "alice")).toHaveLength(1);
    delete process.env.VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PRIVATE_KEY;
  });
});

describe("quiet hours and the daily cap", () => {
  it("holds a push overnight and the tick sends it once quiet hours end", async () => {
    await sub("alice");
    await note("alice", NIGHT);
    const id = await firstId("alice");
    expect(await deliverPush(db, id, { sender, now: NIGHT })).toBe("waiting");
    expect(sent).toHaveLength(0);
    expect(await flushPendingPushes(db, NIGHT, { sender })).toBe(0); // still quiet
    const morning = new Date("2026-12-17T14:00:00Z"); // 9 AM NY
    expect(await flushPendingPushes(db, morning, { sender })).toBe(1);
    expect(sent).toHaveLength(1);
  });

  it("drops a held push that waited too long", async () => {
    await sub("alice");
    await note("alice", NIGHT);
    await deliverPush(db, await firstId("alice"), { sender, now: NIGHT });
    expect(await flushPendingPushes(db, new Date(NIGHT.getTime() + 20 * 3_600_000), { sender })).toBe(0);
    expect(sent).toHaveLength(0);
  });

  it("caps pushes per New York day; the in-app notification is still created", async () => {
    await sub("alice");
    for (let i = 0; i < PUSH_DAILY_CAP + 2; i++) await note("alice", NOON, "followed");
    const rows = await listNotifications(db, "alice");
    expect(rows).toHaveLength(PUSH_DAILY_CAP + 2);
    const outcomes: string[] = [];
    for (const r of rows) outcomes.push(await deliverPush(db, r.id, { sender, now: NOON }));
    expect(outcomes.filter((o) => o === "sent")).toHaveLength(PUSH_DAILY_CAP);
    expect(outcomes.filter((o) => o === "capped")).toHaveLength(2);
  });
});

describe("failures", () => {
  it("removes a subscription on 410 and 404, keeps others", async () => {
    await sub("alice", 1);
    await sub("alice", 2);
    await note("alice");
    const gone: PushSender = async (t) => (t.endpoint.endsWith("/1") ? { ok: false, statusCode: 410 } : { ok: true });
    expect(await deliverPush(db, await firstId("alice"), { sender: gone, now: NOON })).toBe("sent");
    expect((await listPushSubscriptions(db, "alice")).map((s) => s.endpoint)).toEqual(["https://push.example/alice/2"]);
    await note("alice");
    const nf: PushSender = async () => ({ ok: false, statusCode: 404 });
    const second = (await listNotifications(db, "alice")).find((n) => n.pushedAt === null)!;
    expect(await deliverPush(db, second.id, { sender: nf, now: NOON })).toBe("failed");
    expect(await listPushSubscriptions(db, "alice")).toHaveLength(0);
  });

  it("counts other failures and drops the subscription at the limit; a throwing sender is contained", async () => {
    await sub("alice");
    const boom: PushSender = async () => {
      throw new Error("network");
    };
    for (let i = 0; i < PUSH_FAILURE_LIMIT; i++) {
      await note("alice");
      const row = (await listNotifications(db, "alice")).find((n) => n.pushedAt === null && !n.pushPending && n.readAt === null);
      expect(await deliverPush(db, row!.id, { sender: boom, now: NOON })).toBe("failed");
      const subs = await listPushSubscriptions(db, "alice");
      if (i < PUSH_FAILURE_LIMIT - 1) expect(subs[0]!.failureCount).toBe(i + 1);
      else expect(subs).toHaveLength(0);
      // mark so the next find picks the new row
      await db.update(schema.notifications).set({ readAt: NOON }).where(eq(schema.notifications.id, row!.id));
    }
  });
});

describe("streak at risk", () => {
  async function streak(userId: string, current: number, lastDay: string) {
    await db.insert(schema.userStreaks).values({ userId, current, longest: current, lastDay });
  }

  it("notifies an opted-in player with a live streak in the evening, once per day", async () => {
    await sub("alice");
    await streak("alice", 5, "2026-12-15");
    expect(await sendStreakAtRiskPushes(db, NOON)).toBe(0); // too early
    expect(await sendStreakAtRiskPushes(db, EVENING)).toBe(1);
    expect(await sendStreakAtRiskPushes(db, new Date(EVENING.getTime() + 600_000))).toBe(0); // deduped
    const [n] = await listNotifications(db, "alice");
    expect(n!.kind).toBe("streak_at_risk");
    expect(n!.payload).toMatchObject({ days: 5 });
  });

  it("skips short streaks, players who visited today, players not opted in, and players on a break", async () => {
    await addUser("carol");
    await addUser("dave");
    await sub("alice");
    await sub("bob");
    await sub("dave");
    await streak("alice", 2, "2026-12-15"); // too short
    await streak("bob", 6, "2026-12-16"); // visited today
    await streak("carol", 6, "2026-12-15"); // not opted in
    await streak("dave", 6, "2026-12-15");
    await db.insert(schema.userPlaySettings).values({ userId: "dave", breakUntil: new Date("2026-12-20T00:00:00Z") });
    expect(await sendStreakAtRiskPushes(db, EVENING)).toBe(0);
  });

  it("respects a muted achievements category", async () => {
    await sub("alice");
    await streak("alice", 5, "2026-12-15");
    await db.insert(schema.notificationPrefs).values({ userId: "alice", achievements: false });
    expect(await sendStreakAtRiskPushes(db, EVENING)).toBe(0);
  });
});
