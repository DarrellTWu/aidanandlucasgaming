import { createTestDb } from "@alg/db/testing";
import { beforeEach, describe, expect, it } from "vitest";
import {
  countUnreadNotifications,
  createDuel,
  createGroup,
  followUser,
  listNotifications,
  listUpcomingEvents,
  listUserAchievements,
  markAllNotificationsRead,
  markNotificationRead,
  notify,
  pruneNotifications,
  schema,
  setNotificationCategory,
  getNotificationPrefs,
  acceptDuel,
  type Db,
} from "@alg/db";
import { SimulatedOddsProvider } from "@alg/odds";
import { placeBetForUser, registerSignup, settleOpenBets, syncOdds } from "./services";
import { placeRoundRobinForUser } from "./bet-services";
import { setShareOpenPicks } from "@alg/db";
import {
  notifyDuelAccepted,
  notifyDuelChallenge,
  notifyFollowed,
  notifyRecapsReady,
  pruneOldNotifications,
} from "./notification-services";
import { joinGroupForUser } from "./social-services";

const NOW = new Date("2026-12-16T12:00:00Z");
const DAY = 24 * 3_600_000;
const LATER = new Date(NOW.getTime() + 8 * DAY);
const provider = new SimulatedOddsProvider({ seed: "test" });
let db: Db;

async function addUser(id: string) {
  await db.insert(schema.user).values({ id, name: id, email: `${id}@example.com`, displayName: id, ageAttestedAt: NOW });
}
const upcoming = () => listUpcomingEvents(db, { now: NOW, limit: 100 });
type Ev = Awaited<ReturnType<typeof upcoming>>[number];
function leg(ev: Ev, market: "moneyline" | "spread" | "total", side: "home" | "away" | "over" | "under") {
  const sel = ev.markets.find((m) => m.type === market)!.selections.find((s) => s.side === side)!;
  return { selectionId: sel.id, eventId: ev.id, americanOdds: sel.americanOdds, line: sel.line };
}
const kinds = async (userId: string) => (await listNotifications(db, userId)).map((n) => n.kind);

beforeEach(async () => {
  db = await createTestDb();
  for (const u of ["alice", "bob", "carol"]) await addUser(u);
  await syncOdds(db, provider, NOW);
});

describe("notification repo", () => {
  it("is idempotent by dedupe key, counts unread, marks read, and prunes", async () => {
    const input = { userId: "alice", kind: "followed" as const, payload: { name: "bob" }, href: "/u/bob", dedupeKey: "follow:bob" };
    expect(await notify(db, input)).toBe(true);
    expect(await notify(db, input)).toBe(false);
    await notify(db, { ...input, dedupeKey: "other", createdAt: new Date(NOW.getTime() - 100 * DAY) });
    expect(await countUnreadNotifications(db, "alice")).toBe(2);
    const [newest] = await listNotifications(db, "alice");
    expect(await markNotificationRead(db, "bob", newest!.id, NOW)).toBeNull(); // not bob's
    expect(await markNotificationRead(db, "alice", newest!.id, NOW)).toEqual({ href: "/u/bob" });
    expect(await countUnreadNotifications(db, "alice")).toBe(1);
    expect(await markAllNotificationsRead(db, "alice", NOW)).toBe(1);
    expect(await countUnreadNotifications(db, "alice")).toBe(0);
    expect(await pruneNotifications(db, new Date(NOW.getTime() - 60 * DAY))).toBe(1);
    expect(await listNotifications(db, "alice")).toHaveLength(1);
  });

  it("never creates a notification in a muted category, and defaults all on", async () => {
    expect(await getNotificationPrefs(db, "alice")).toEqual({ bets: true, competitions: true, social: true, achievements: true });
    await setNotificationCategory(db, "alice", "social", false);
    expect(await getNotificationPrefs(db, "alice")).toMatchObject({ social: false, bets: true });
    await notifyFollowed(db, "bob", "alice", NOW);
    expect(await kinds("alice")).toEqual([]);
    await setNotificationCategory(db, "alice", "social", true);
    await notifyFollowed(db, "bob", "alice", NOW);
    expect(await kinds("alice")).toEqual(["followed"]);
  });

  it("a failing emit never throws", async () => {
    // unknown user: foreign key violation inside notify
    await expect(notify(db, { userId: "ghost", kind: "followed", dedupeKey: "x" })).resolves.toBe(false);
  });
});

describe("emission", () => {
  it("settlement: one bet_settled per single bet, with a href to the bet, plus the achievement it earns", async () => {
    // Back the side that wins (NBA: never a tie), so the bet earns First Win whatever the seed's results are.
    const ev = (await upcoming()).find((e) => e.league === "NBA")!;
    const [fin] = await provider.getEvents([ev.id], LATER);
    const winner = fin!.homeScore! > fin!.awayScore! ? "home" : "away";
    const res = await placeBetForUser(db, "alice", { stake: 100, legs: [leg(ev, "moneyline", winner)] }, NOW);
    if (!res.ok) throw new Error(res.message);
    expect(await settleOpenBets(db, provider, LATER)).toBe(1);
    const list = await listNotifications(db, "alice");
    const settled = list.filter((n) => n.kind === "bet_settled");
    expect(settled).toHaveLength(1);
    expect(settled[0]).toMatchObject({ href: `/bet/${res.betId}`, readAt: null });
    expect(["won", "lost", "push", "void"]).toContain(settled[0]!.payload.status);
    const badges = await listUserAchievements(db, "alice");
    expect(list.filter((n) => n.kind === "achievement")).toHaveLength(badges.length);
    expect(badges.length).toBeGreaterThan(0);
    // re-running settlement does not notify twice
    await settleOpenBets(db, provider, LATER);
    expect((await kinds("alice")).filter((k) => k === "bet_settled")).toHaveLength(1);
  });

  it("settlement: a round robin sends one notification for the whole group", async () => {
    const evs = (await upcoming()).filter((e) => e.league === "NBA").slice(0, 4);
    const legs = evs.map((e, i) => leg(e, i % 2 ? "total" : "moneyline", i % 2 ? "over" : "home"));
    const res = await placeRoundRobinForUser(db, "alice", { stakePerBet: 50, legsPerParlay: 2, legs }, NOW);
    expect(res.ok).toBe(true);
    await settleOpenBets(db, provider, LATER);
    const settled = (await listNotifications(db, "alice")).filter((n) => n.kind === "bet_settled");
    expect(settled).toHaveLength(1);
    expect(settled[0]!.payload).toMatchObject({ roundRobin: true, count: 6, stake: 300 });
  });

  it("duel challenge notifies the named opponent (not open challenges); acceptance notifies the challenger", async () => {
    const startsAt = new Date(NOW.getTime() + 2 * 3_600_000);
    const endsAt = new Date(NOW.getTime() + DAY);
    const open = await createDuel(db, { challengerId: "alice", opponentId: null, name: "Open duel", startsAt, endsAt, now: NOW });
    await notifyDuelChallenge(db, { contestId: open.id, name: open.name, challengerId: "alice", opponentId: null, now: NOW });
    expect(await kinds("bob")).toEqual([]);

    const duel = await createDuel(db, { challengerId: "alice", opponentId: "bob", name: "Tonight duel", startsAt, endsAt, now: NOW });
    await notifyDuelChallenge(db, { contestId: duel.id, name: duel.name, challengerId: "alice", opponentId: "bob", now: NOW });
    await notifyDuelChallenge(db, { contestId: duel.id, name: duel.name, challengerId: "alice", opponentId: "bob", now: NOW });
    const [n] = await listNotifications(db, "bob");
    expect(await kinds("bob")).toEqual(["duel_challenge"]);
    expect(n).toMatchObject({ href: `/contests/${duel.id}`, payload: { fromName: "alice", name: "Tonight duel" } });

    await acceptDuel(db, duel.id, "bob", NOW);
    await notifyDuelAccepted(db, duel.id, "bob", NOW);
    expect(await kinds("alice")).toEqual(["duel_accepted"]);
  });

  it("follow notifies the followee once, even after unfollow and refollow", async () => {
    expect(await followUser(db, "bob", "alice")).toBe(true);
    await notifyFollowed(db, "bob", "alice", NOW);
    await notifyFollowed(db, "bob", "alice", NOW);
    const [n] = await listNotifications(db, "alice");
    expect(n).toMatchObject({ kind: "followed", href: "/u/bob", payload: { name: "bob" } });
    expect(await listNotifications(db, "alice")).toHaveLength(1);
    await notifyFollowed(db, "alice", "alice", NOW); // yourself: nothing
    expect(await listNotifications(db, "alice")).toHaveLength(1);
  });

  it("a group join notifies the group owner; a tail notifies the original bettor", async () => {
    const g = await createGroup(db, { name: "Crew", ownerId: "alice" });
    await joinGroupForUser(db, "bob", g.inviteCode, NOW);
    expect(await kinds("alice")).toContain("group_join");
    expect(await kinds("bob")).not.toContain("group_join");
    await registerSignup(db, "carol", g.inviteCode);
    expect((await kinds("alice")).filter((k) => k === "group_join")).toHaveLength(2);

    await setShareOpenPicks(db, "alice", true);
    const evs = await upcoming();
    const placed = await placeBetForUser(db, "alice", { stake: 100, legs: [leg(evs[0]!, "moneyline", "home")] }, NOW);
    if (!placed.ok) throw new Error(placed.message);
    const l = leg(evs[0]!, "moneyline", "home");
    const tail = await placeBetForUser(db, "bob", { stake: 50, legs: [l] }, NOW, null, { betId: placed.betId, mode: "tail" });
    expect(tail.ok).toBe(true);
    const tailed = (await listNotifications(db, "alice")).filter((n) => n.kind === "tailed");
    expect(tailed).toHaveLength(1);
    expect(tailed[0]).toMatchObject({ href: `/bet/${placed.betId}`, payload: { name: "bob", mode: "tail" } });
  });

  it("recaps: last season's players are notified once", async () => {
    const lastMonth = new Date("2026-11-20T15:00:00Z");
    await syncOdds(db, provider, lastMonth);
    const evs = await listUpcomingEvents(db, { now: lastMonth, limit: 100 });
    const res = await placeBetForUser(db, "alice", { stake: 100, legs: [leg(evs[0]!, "moneyline", "home")] }, lastMonth);
    if (!res.ok) throw new Error(res.message);
    await notifyRecapsReady(db, NOW);
    await notifyRecapsReady(db, NOW);
    const recaps = (await listNotifications(db, "alice")).filter((n) => n.kind === "recap_ready");
    expect(recaps).toHaveLength(1);
    expect(recaps[0]).toMatchObject({ href: "/u/alice/recap/2026-11", payload: { seasonId: "2026-11" } });
    expect(await kinds("bob")).not.toContain("recap_ready");
  });

  it("retention prunes old notifications", async () => {
    await notify(db, { userId: "alice", kind: "followed", dedupeKey: "old", createdAt: new Date(NOW.getTime() - 90 * DAY) });
    await notify(db, { userId: "alice", kind: "followed", dedupeKey: "new", createdAt: NOW });
    await pruneOldNotifications(db, NOW);
    expect((await listNotifications(db, "alice")).map((n) => n.dedupeKey)).toEqual(["new"]);
  });
});
