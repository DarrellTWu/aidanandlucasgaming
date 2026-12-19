import { createTestDb } from "@alg/db/testing";
import { beforeEach, describe, expect, it } from "vitest";
import {
  awardXp,
  equipCosmetic,
  getCosmetics,
  getFlairMany,
  getXpTotal,
  listNotifications,
  listUpcomingEvents,
  listUserAchievements,
  markLeaderboardVisited,
  markOddsGuideRead,
  schema,
  setFandomPick,
  setMainSport,
  setNotificationCategory,
  createGroup,
  createContest,
  joinContest,
  type Db,
  claimProgressRefresh,
} from "@alg/db";
import { XP_REFERRAL, QUEST_TOTAL_XP, XP_FIRST_ACTION_DAILY, XP_SETTLED_BET, XP_SETTLED_BET_DAILY_CAP, XP_SETTLED_BET_WON_BONUS, dayIdFor } from "@alg/core";
import { SimulatedOddsProvider } from "@alg/odds";
import { eq } from "drizzle-orm";
import { placeBetForUser, syncOdds } from "./services";
import { awardSettledBets, refreshProgress } from "./progression-services";
import { grantAchievementsFor } from "./social-services";
import type { SettledBetInfo } from "./social-services";

const NOW = new Date("2026-12-16T12:00:00Z");
const provider = new SimulatedOddsProvider({ seed: "test" });
let db: Db;

const addUser = (id: string) => db.insert(schema.user).values({ id, name: id, email: `${id}@example.com`, displayName: id, ageAttestedAt: NOW });
const upcoming = () => listUpcomingEvents(db, { now: NOW, limit: 100 });
type Ev = Awaited<ReturnType<typeof upcoming>>[number];
const legOf = (ev: Ev) => {
  const sel = ev.markets.find((m) => m.type === "moneyline")!.selections.find((s) => s.side === "home")!;
  return { selectionId: sel.id, eventId: ev.id, americanOdds: sel.americanOdds, line: sel.line };
};
/** XP total ignoring some reasons (streak and mission XP are tested on their own). */
const xpWithout = async (reasons: string[], u: string) => (await db.select().from(schema.xpEntries)).filter((r) => r.userId === u && !reasons.includes(r.reason)).reduce((n, r) => n + r.amount, 0);
const kinds = async (u: string) => (await listNotifications(db, u)).map((n) => n.kind);

beforeEach(async () => {
  db = await createTestDb();
  for (const u of ["alice", "bob"]) await addUser(u);
  await syncOdds(db, provider, NOW);
});

describe("XP ledger", () => {
  it("is idempotent by dedupe key and sums to the total", async () => {
    const a = await awardXp(db, { userId: "alice", amount: 40, reason: "t", dedupeKey: "k1", now: NOW });
    expect(a).toMatchObject({ awarded: true, total: 40, level: 1 });
    const again = await awardXp(db, { userId: "alice", amount: 40, reason: "t", dedupeKey: "k1", now: NOW });
    expect(again).toMatchObject({ awarded: false, total: 40 });
    await awardXp(db, { userId: "alice", amount: 10, reason: "t", dedupeKey: "k2", now: NOW });
    expect(await getXpTotal(db, "alice")).toBe(50);
    expect(await getXpTotal(db, "bob")).toBe(0);
    await expect(awardXp(db, { userId: "alice", amount: 0, reason: "t", dedupeKey: "k3" })).rejects.toThrow();
  });

  it("emits one level_up notification per level crossed, and honours muted categories", async () => {
    await awardXp(db, { userId: "alice", amount: 99, reason: "t", dedupeKey: "a", now: NOW });
    expect(await kinds("alice")).toEqual([]);
    const r = await awardXp(db, { userId: "alice", amount: 1, reason: "t", dedupeKey: "b", now: NOW });
    expect(r).toMatchObject({ level: 2, previousLevel: 1 });
    const [n] = await listNotifications(db, "alice");
    expect(n).toMatchObject({ kind: "level_up", href: "/me/locker" });
    expect(n!.payload).toMatchObject({ level: 2 });
    // a repeat award or a re-run never duplicates it
    await awardXp(db, { userId: "alice", amount: 1, reason: "t", dedupeKey: "b", now: NOW });
    expect(await kinds("alice")).toEqual(["level_up"]);
    // skipping several levels at once still sends one notification, for the level reached
    await awardXp(db, { userId: "alice", amount: 700, reason: "t", dedupeKey: "c", now: NOW });
    expect((await listNotifications(db, "alice")).map((x) => (x.payload as { level: number }).level).sort()).toEqual([2, 5]);
    await setNotificationCategory(db, "bob", "achievements", false);
    await awardXp(db, { userId: "bob", amount: 100, reason: "t", dedupeKey: "a", now: NOW });
    expect(await kinds("bob")).toEqual([]);
    expect(await getXpTotal(db, "bob")).toBe(100); // muted notification, XP still counts
  });
});

describe("refresh throttle", () => {
  it("skips a second unforced refresh within 60 s, runs after the window, and force always runs", async () => {
    await refreshProgress(db, "alice", NOW);
    const total = await getXpTotal(db, "alice");
    expect(total).toBeGreaterThan(0); // streak day XP
    await awardXp(db, { userId: "alice", amount: 1, reason: "t", dedupeKey: "marker", now: NOW });
    // Throttled: nothing runs (the streak touch is also skipped, so no new work happens)
    expect(await refreshProgress(db, "alice", new Date(NOW.getTime() + 30_000))).toEqual({ questsComplete: false });
    expect(await getXpTotal(db, "alice")).toBe(total + 1);
    expect(await claimProgressRefresh(db, "alice", new Date(NOW.getTime() + 30_000), 60_000)).toBe(false);
    expect(await claimProgressRefresh(db, "alice", new Date(NOW.getTime() + 61_000), 60_000)).toBe(true);
    expect(await claimProgressRefresh(db, "alice", new Date(NOW.getTime() + 61_000), 0)).toBe(false); // same instant: already stamped
  });

  it("a new action (here a bet) lifts the throttle so quest progress shows at once", async () => {
    expect(await claimProgressRefresh(db, "alice", NOW, 60_000)).toBe(true);
    expect(await claimProgressRefresh(db, "alice", new Date(NOW.getTime() + 10_000), 60_000)).toBe(false);
    const bet = await placeBetForUser(db, "alice", { stake: 100, legs: [legOf((await upcoming())[0]!)] }, new Date(NOW.getTime() + 20_000));
    expect(bet.ok).toBe(true);
    expect(await claimProgressRefresh(db, "alice", new Date(NOW.getTime() + 30_000), 60_000)).toBe(true);
    expect(await claimProgressRefresh(db, "alice", new Date(NOW.getTime() + 40_000), 60_000)).toBe(false);
  });
});

describe("Rookie quests", () => {
  it("awards each quest once as it is completed, and the first action of the day", async () => {
    expect(await refreshProgress(db, "alice", NOW, { force: true })).toEqual({ questsComplete: false });
    expect(await xpWithout(["streak", "mission"], "alice")).toBe(0);

    // a main that is not the league of the first bet, so no double XP here (see "main sport XP")
    await setMainSport(db, "alice", (await upcoming())[0]!.league === "NBA" ? "NFL" : "NBA", NOW);
    await markOddsGuideRead(db, "alice", NOW);
    await refreshProgress(db, "alice", NOW, { force: true });
    expect(await xpWithout(["streak", "mission"], "alice")).toBe(200); // pick teams 100 + learn odds 100
    await refreshProgress(db, "alice", NOW, { force: true });
    expect(await xpWithout(["streak", "mission"], "alice")).toBe(200); // idempotent

    const evs = await upcoming();
    const single = await placeBetForUser(db, "alice", { stake: 100, legs: [legOf(evs[0]!)] }, NOW);
    expect(single.ok).toBe(true);
    await refreshProgress(db, "alice", NOW, { force: true });
    // first bet 150 + first bet of the day 25
    expect(await xpWithout(["streak", "mission"], "alice")).toBe(200 + 150 + XP_FIRST_ACTION_DAILY);

    const parlay = await placeBetForUser(db, "alice", { stake: 100, legs: [legOf(evs[1]!), legOf(evs[2]!)] }, NOW);
    expect(parlay.ok).toBe(true);
    await createGroup(db, { name: "Crew", ownerId: "alice" });
    await markLeaderboardVisited(db, "alice", NOW);
    const c = await createContest(db, { name: "T", kind: "tournament", createdBy: "bob", visibility: "public", startsAt: new Date("2027-01-01T00:00:00Z"), endsAt: new Date("2027-01-08T00:00:00Z") });
    await joinContest(db, c.id, "alice", NOW);
    expect(await refreshProgress(db, "alice", NOW, { force: true })).toEqual({ questsComplete: true });
    // the contest entry carries the real clock, so it is a second New York day: two daily bonuses in all
    const quest = (await db.select().from(schema.xpEntries)).filter((r) => r.reason === "quest");
    expect(quest.reduce((n, r) => n + r.amount, 0)).toBe(QUEST_TOTAL_XP);
    expect(quest).toHaveLength(7);
    expect(await xpWithout(["streak", "mission"], "alice")).toBe(QUEST_TOTAL_XP + 2 * XP_FIRST_ACTION_DAILY);
    // 800 quest XP reaches level 5, and Rookie is granted from the completed line
    expect(await kinds("alice")).toContain("level_up");
    await grantAchievementsFor(db, "alice", NOW);
    expect((await listUserAchievements(db, "alice")).map((a) => a.achievementId)).toContain("rookie");
  });

  it("pays the referrer XP_REFERRAL once when the referred player completes the quests", async () => {
    await addUser("carol");
    await db.update(schema.user).set({ referredByUserId: "carol" }).where(eq(schema.user.id, "alice"));
    await setMainSport(db, "alice", "NBA", NOW);
    await markOddsGuideRead(db, "alice", NOW);
    const evs = await upcoming();
    await placeBetForUser(db, "alice", { stake: 100, legs: [legOf(evs[0]!)] }, NOW);
    await placeBetForUser(db, "alice", { stake: 100, legs: [legOf(evs[1]!), legOf(evs[2]!)] }, NOW);
    await createGroup(db, { name: "Crew", ownerId: "alice" });
    await markLeaderboardVisited(db, "alice", NOW);
    const c = await createContest(db, { name: "T", kind: "tournament", createdBy: "bob", visibility: "public", startsAt: new Date("2027-01-01T00:00:00Z"), endsAt: new Date("2027-01-08T00:00:00Z") });
    await joinContest(db, c.id, "alice", NOW);
    expect(await xpWithout(["streak", "mission", "daily_first"], "carol")).toBe(0);
    expect(await refreshProgress(db, "alice", NOW, { force: true })).toEqual({ questsComplete: true });
    expect(await xpWithout(["streak", "mission", "daily_first"], "carol")).toBe(XP_REFERRAL);
    await refreshProgress(db, "alice", NOW, { force: true });
    expect(await xpWithout(["streak", "mission", "daily_first"], "carol")).toBe(XP_REFERRAL); // once
    const notes = (await kinds("carol")).filter((k) => k === "referral_rookie");
    expect(notes).toHaveLength(1);
  });

  it("pays the first-action bonus once per New York day", async () => {
    const evs = await upcoming();
    await placeBetForUser(db, "alice", { stake: 100, legs: [legOf(evs[0]!)] }, NOW);
    await placeBetForUser(db, "alice", { stake: 100, legs: [legOf(evs[1]!)] }, NOW);
    await refreshProgress(db, "alice", NOW, { force: true });
    await refreshProgress(db, "alice", new Date(NOW.getTime() + 3600_000), { force: true });
    const rows = await db.select().from(schema.xpEntries);
    expect(rows.filter((r) => r.reason === "daily_first")).toHaveLength(1);
    expect(rows.find((r) => r.reason === "daily_first")!.day).toBe(dayIdFor(NOW));
  });
});

describe("settled-bet XP", () => {
  const info = (id: string, userId = "alice", over: Partial<SettledBetInfo> = {}): SettledBetInfo =>
    ({ bet: { id, userId, contestId: null, kind: "single", legs: [], stake: 100 }, status: "won", payout: 190, ...over }) as unknown as SettledBetInfo;

  it("pays 5 XP per settled bet (10 when it won), capped at 10 a day, skipping voids and contest bets", async () => {
    const many = Array.from({ length: 14 }, (_, i) => info(`b${i}`));
    await awardSettledBets(db, many, NOW);
    expect(await getXpTotal(db, "alice")).toBe((XP_SETTLED_BET + XP_SETTLED_BET_WON_BONUS) * XP_SETTLED_BET_DAILY_CAP);
    await awardSettledBets(db, many, NOW); // re-run is a no-op
    expect(await getXpTotal(db, "alice")).toBe((XP_SETTLED_BET + XP_SETTLED_BET_WON_BONUS) * XP_SETTLED_BET_DAILY_CAP);
    // the next NY day has a fresh cap
    await awardSettledBets(db, [info("next1")], new Date(NOW.getTime() + 24 * 3600_000));
    expect(await getXpTotal(db, "alice")).toBe((XP_SETTLED_BET + XP_SETTLED_BET_WON_BONUS) * (XP_SETTLED_BET_DAILY_CAP + 1));
    await awardSettledBets(db, [info("v", "bob", { status: "void" }), info("c", "bob", { bet: { id: "c", userId: "bob", contestId: "x", kind: "single", legs: [], stake: 1 } as never })], NOW);
    expect(await getXpTotal(db, "bob")).toBe(0);
  });
});

describe("cosmetics and flair", () => {
  it("gates equipping by level and falls back to defaults", async () => {
    expect(await equipCosmetic(db, "alice", "avatar", "crown")).toBe(false); // level 3
    expect(await equipCosmetic(db, "alice", "avatar", "bolt")).toBe(true);
    expect(await equipCosmetic(db, "alice", "avatar", "nope")).toBe(false);
    expect(await getCosmetics(db, "alice")).toMatchObject({ avatar: "bolt", frame: "plain", title: "newcomer" });
    await awardXp(db, { userId: "alice", amount: 300, reason: "t", dedupeKey: "x", now: NOW }); // level 3
    expect(await equipCosmetic(db, "alice", "avatar", "crown")).toBe(true);
    expect(await equipCosmetic(db, "alice", "frame", "rookie")).toBe(false); // level 4
  });

  it("shows fandom badges only up to the slots a level has", async () => {
    await setFandomPick(db, "alice", "NFL", "harbor-city-riptide", NOW);
    await setFandomPick(db, "alice", "NBA", "stardust-comets", new Date(NOW.getTime() + 1000));
    expect((await getFlairMany(db, ["alice"])).get("alice")!.fandom).toHaveLength(0); // level 1
    await awardXp(db, { userId: "alice", amount: 100, reason: "t", dedupeKey: "l2", now: NOW });
    expect((await getFlairMany(db, ["alice"])).get("alice")!.fandom).toEqual([{ league: "NFL", teamId: "harbor-city-riptide" }]);
    await awardXp(db, { userId: "alice", amount: 600, reason: "t", dedupeKey: "l5", now: NOW });
    const f = (await getFlairMany(db, ["alice", "bob"]));
    expect(f.get("alice")!.fandom).toHaveLength(2);
    expect(f.get("alice")!.level).toBe(5);
    expect(f.get("bob")).toMatchObject({ level: 1, avatar: "star", frame: "plain", fandom: [] });
    // one favourite per league: picking again replaces
    await setFandomPick(db, "alice", "NFL", "glacier-peak-yetis", NOW);
    expect((await getFlairMany(db, ["alice"])).get("alice")!.fandom.find((x) => x.league === "NFL")!.teamId).toBe("glacier-peak-yetis");
  });
});
