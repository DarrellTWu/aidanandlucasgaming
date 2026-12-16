import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import type { Market, SportEvent } from "@alg/core";
import {
  canViewBet,
  createDb,
  createGroup,
  followUser,
  getAchievementFacts,
  getFeedPage,
  getFollowCounts,
  getReactionSummaries,
  getSeasonRecapData,
  getTailCounts,
  getVisibleActivity,
  grantAchievements,
  isFollowing,
  joinGroupByCode,
  listSharedOpenBets,
  listUserAchievements,
  migrate,
  placeBet,
  recordActivity,
  schema,
  setShareOpenPicks,
  settleBet,
  toggleReaction,
  unfollowUser,
  upsertEventsWithMarkets,
  type Db,
} from "./index";

const SEASON = "2026-12";
const DAY = "2026-12-01";
let db: Db;

const addUser = (id: string) =>
  db.insert(schema.user).values({ id, name: id, email: `${id}@x.test`, displayName: `P_${id}` });

const event: SportEvent = {
  id: "ev1",
  league: "NBA",
  homeTeam: "A",
  awayTeam: "B",
  startsAt: new Date("2027-01-01T18:00:00Z"),
  status: "scheduled",
  homeScore: null,
  awayScore: null,
};
const markets: Market[] = [
  {
    id: "m1",
    eventId: "ev1",
    type: "moneyline",
    status: "open",
    selections: [
      { id: "s1", marketId: "m1", side: "home", americanOdds: -150, line: null },
      { id: "s2", marketId: "m1", side: "away", americanOdds: 130, line: null },
    ],
  },
];
const leg = (selectionId = "s1", side: "home" | "away" = "home") => ({
  selectionId,
  eventId: "ev1",
  marketType: "moneyline" as const,
  side,
  americanOdds: side === "home" ? -150 : 130,
  line: null,
  impliedProbNoVig: 0.5,
});
const place = (userId: string, extra: { tailedFromBetId?: string; tailMode?: "tail" | "fade"; selection?: [string, "home" | "away"] } = {}) =>
  placeBet(db, {
    userId,
    seasonId: SEASON,
    dayId: DAY,
    stake: 100,
    potentialPayout: 200,
    legs: [leg(...(extra.selection ?? ["s1", "home"]))],
    tailedFromBetId: extra.tailedFromBetId,
    tailMode: extra.tailMode,
  });

beforeEach(async () => {
  db = createDb("pglite:memory");
  await migrate(db);
  for (const id of ["a", "b", "c", "d"]) await addUser(id);
  await upsertEventsWithMarkets(db, [{ event, markets }]);
});

describe("follows", () => {
  it("follow / unfollow are idempotent, self-follow is a no-op, counts reflect rows", async () => {
    expect(await followUser(db, "a", "b")).toBe(true);
    expect(await followUser(db, "a", "b")).toBe(false);
    expect(await followUser(db, "a", "a")).toBe(false);
    await followUser(db, "c", "b");
    expect(await isFollowing(db, "a", "b")).toBe(true);
    expect(await isFollowing(db, "b", "a")).toBe(false);
    expect(await getFollowCounts(db, "b")).toEqual({ following: 0, followers: 2 });
    expect(await getFollowCounts(db, "a")).toEqual({ following: 1, followers: 0 });
    expect(await unfollowUser(db, "a", "b")).toBe(true);
    expect(await unfollowUser(db, "a", "b")).toBe(false);
    expect((await getFollowCounts(db, "b")).followers).toBe(1);
  });
});

describe("open pick sharing", () => {
  it("defaults off; shared only with group co-members; never contest or settled-private rules", async () => {
    const g = await createGroup(db, { name: "G", ownerId: "a" });
    await joinGroupByCode(db, "b", g.inviteCode);
    const bet = await place("a");
    const open = { userId: "a", status: bet.status, contestId: null };

    expect(await canViewBet(db, "a", open)).toBe(true); // owner
    expect(await canViewBet(db, "b", open)).toBe(false); // default off
    expect(await canViewBet(db, null, open)).toBe(false);
    expect(await listSharedOpenBets(db, "b")).toEqual([]);

    await setShareOpenPicks(db, "a", true);
    expect(await canViewBet(db, "b", open)).toBe(true); // co-member
    expect(await canViewBet(db, "c", open)).toBe(false); // not in a shared group
    expect(await canViewBet(db, null, open)).toBe(false);
    expect(await canViewBet(db, "b", { ...open, contestId: "x" })).toBe(false); // contest picks never shared
    expect(await canViewBet(db, "c", { ...open, status: "won" })).toBe(true); // settled = public

    const shared = await listSharedOpenBets(db, "b");
    expect(shared.map((s) => s.id)).toEqual([bet.id]);
    expect(shared[0]!.displayName).toBe("P_a");
    expect(shared[0]!.legs).toHaveLength(1);
    expect(await listSharedOpenBets(db, "c")).toEqual([]);
    expect(await listSharedOpenBets(db, "a")).toEqual([]); // not your own
    expect((await listSharedOpenBets(db, "b", { groupId: g.id })).length).toBe(1);

    await setShareOpenPicks(db, "a", false);
    expect(await canViewBet(db, "b", open)).toBe(false);
  });
});

describe("tail / fade bookkeeping", () => {
  it("stores origin + mode and counts distinct people per mode", async () => {
    const orig = await place("a");
    const t1 = await place("b", { tailedFromBetId: orig.id, tailMode: "tail" });
    await place("b", { tailedFromBetId: orig.id, tailMode: "tail" }); // same person twice counts once
    await place("c", { tailedFromBetId: orig.id, tailMode: "fade", selection: ["s2", "away"] });
    expect(t1.tailedFromBetId).toBe(orig.id);
    expect(t1.tailMode).toBe("tail");
    expect(orig.tailMode).toBeNull();
    const counts = await getTailCounts(db, [orig.id, t1.id]);
    expect(counts.get(orig.id)).toEqual({ tailed: 1, faded: 1 });
    expect(counts.has(t1.id)).toBe(false);
    expect((await getTailCounts(db, [])).size).toBe(0);
  });
});

describe("activity feed", () => {
  const at = (i: number) => new Date(Date.UTC(2026, 11, 16, 12, 0, i));
  const add = (actorId: string, i: number, extra: { groupId?: string | null; key?: string } = {}) =>
    recordActivity(db, { actorId, kind: "bet_win", key: extra.key ?? `bet:${actorId}:${i}`, groupId: extra.groupId, payload: { i }, occurredAt: at(i) });

  it("is idempotent on key", async () => {
    expect(await add("b", 1, { key: "k" })).toBe(true);
    expect(await add("b", 2, { key: "k" })).toBe(false);
    const [row] = await db.select().from(schema.activity);
    expect(row!.payload).toEqual({ i: 1 });
  });

  it("shows followees and group co-members only, never yourself or strangers", async () => {
    const g = await createGroup(db, { name: "G", ownerId: "a" });
    await joinGroupByCode(db, "c", g.inviteCode);
    await followUser(db, "a", "b");
    await add("a", 1);
    await add("b", 2); // followed
    await add("c", 3); // co-member
    await add("d", 4); // stranger
    const feed = await getFeedPage(db, "a");
    expect(feed.items.map((i) => i.actorName)).toEqual(["P_c", "P_b"]); // newest first, no self, no stranger
    expect(feed.next).toBeNull();
    await unfollowUser(db, "a", "b");
    expect((await getFeedPage(db, "a")).items.map((i) => i.actorName)).toEqual(["P_c"]);
  });

  it("scopes group items to that group's members", async () => {
    const g1 = await createGroup(db, { name: "One", ownerId: "b" });
    const g2 = await createGroup(db, { name: "Two", ownerId: "b" });
    await joinGroupByCode(db, "a", g1.inviteCode);
    await followUser(db, "a", "b");
    await add("b", 1, { groupId: g1.id });
    await add("b", 2, { groupId: g2.id }); // a follows b but is not in Two
    await add("b", 3, { groupId: null });
    const items = (await getFeedPage(db, "a")).items;
    expect(items.map((i) => i.payload.i)).toEqual([3, 1]);
    expect(await getVisibleActivity(db, "a", items[0]!.id)).not.toBeNull();
    const hidden = (await db.select().from(schema.activity).where(eq(schema.activity.key, "bet:b:2")))[0]!;
    expect(await getVisibleActivity(db, "a", hidden.id)).toBeNull();
    expect(await getVisibleActivity(db, "d", items[0]!.id)).toBeNull();
  });

  it("paginates with a stable keyset cursor, including equal timestamps", async () => {
    await followUser(db, "a", "b");
    for (let i = 0; i < 7; i++) await add("b", i < 4 ? 1 : i, { key: `k${i}` }); // four share one timestamp
    const seen: string[] = [];
    let cursor: { occurredAt: Date; id: string } | null = null;
    for (let page = 0; page < 10; page++) {
      const res: Awaited<ReturnType<typeof getFeedPage>> = await getFeedPage(db, "a", { cursor, limit: 3 });
      seen.push(...res.items.map((i) => i.id));
      if (!res.next) break;
      cursor = res.next;
    }
    expect(seen).toHaveLength(7);
    expect(new Set(seen).size).toBe(7);
  });
});

describe("reactions", () => {
  it("allows one per user per item; same kind toggles off, another kind replaces", async () => {
    expect(await toggleReaction(db, "a", "bet", "x", "fire")).toBe("fire");
    expect(await toggleReaction(db, "b", "bet", "x", "fire")).toBe("fire");
    expect(await toggleReaction(db, "c", "bet", "x", "ice")).toBe("ice");
    let s = (await getReactionSummaries(db, "bet", ["x", "y"], "a")).get("x")!;
    expect(s.counts).toEqual({ fire: 2, clap: 0, laugh: 0, ice: 1 });
    expect(s.mine).toBe("fire");

    expect(await toggleReaction(db, "a", "bet", "x", "clap")).toBe("clap"); // replace
    s = (await getReactionSummaries(db, "bet", ["x"], "a")).get("x")!;
    expect(s.counts).toEqual({ fire: 1, clap: 1, laugh: 0, ice: 1 });
    expect(await toggleReaction(db, "a", "bet", "x", "clap")).toBeNull(); // toggle off
    s = (await getReactionSummaries(db, "bet", ["x"], "a")).get("x")!;
    expect(s.mine).toBeNull();
    expect(s.counts.clap).toBe(0);

    // same id under another target type is a separate item
    await toggleReaction(db, "a", "activity", "x", "laugh");
    expect((await getReactionSummaries(db, "bet", ["x"], "a")).get("x")!.counts.laugh).toBe(0);
    expect((await getReactionSummaries(db, "activity", ["x"], null)).get("x")!.counts.laugh).toBe(1);
    expect((await getReactionSummaries(db, "bet", ["y"], "a")).get("y")!.counts).toEqual({ fire: 0, clap: 0, laugh: 0, ice: 0 });
    await expect(toggleReaction(db, "a", "bet", "x", "💥" as never)).rejects.toThrow();
  });
});

describe("achievements storage", () => {
  it("grants idempotently and reports only new grants", async () => {
    const now = new Date("2026-12-16T12:00:00Z");
    expect(await grantAchievements(db, "a", ["first_win", "long_shot"], now)).toEqual(["first_win", "long_shot"]);
    expect(await grantAchievements(db, "a", ["first_win", "duelist"], now)).toEqual(["duelist"]);
    expect(await grantAchievements(db, "b", ["first_win"], now)).toEqual(["first_win"]);
    expect((await listUserAchievements(db, "a")).map((r) => r.achievementId).sort()).toEqual(["duelist", "first_win", "long_shot"]);
    expect(await listUserAchievements(db, "a", { start: new Date("2026-12-17T00:00:00Z"), end: new Date("2027-01-01T00:00:00Z") })).toEqual([]);
  });

  it("gathers facts: settled season bets, tailers, referrals", async () => {
    const orig = await place("a");
    for (const u of ["b", "c", "d"]) await place(u, { tailedFromBetId: orig.id, tailMode: "tail" });
    await place("b", { tailedFromBetId: orig.id, tailMode: "fade", selection: ["s2", "away"] }); // fades are not tailers
    const faded = await place("a", { selection: ["s2", "away"], tailedFromBetId: orig.id, tailMode: "fade" });
    await settleBet(db, { betId: faded.id, legResults: [{ legId: faded.legs[0]!.id, result: "won" }], status: "won", payout: 260 });

    const facts = await getAchievementFacts(db, "a");
    expect(facts.maxTailers).toBe(3);
    expect(facts.bets).toHaveLength(1); // the open bet is not a settled fact
    expect(facts.bets[0]!).toMatchObject({ status: "won", tailMode: "fade" });
    expect(facts.bets[0]!.legs[0]).toMatchObject({ league: "NBA", americanOdds: 130 });
    expect((await getAchievementFacts(db, "b")).maxTailers).toBe(0);
  });

  it("builds recap numbers for a season", async () => {
    const w = await place("a");
    const l = await place("a", { selection: ["s2", "away"] });
    await settleBet(db, { betId: w.id, legResults: [{ legId: w.legs[0]!.id, result: "won" }], status: "won", payout: 300 });
    await settleBet(db, { betId: l.id, legResults: [{ legId: l.legs[0]!.id, result: "lost" }], status: "lost", payout: 0 });
    const window = { start: new Date("2026-12-01T05:00:00Z"), end: new Date("2027-01-01T05:00:00Z") };
    const recap = await getSeasonRecapData(db, "a", SEASON, window);
    expect(recap.record).toEqual({ won: 1, lost: 1, push: 0 });
    expect(recap.biggestHit).toEqual({ betId: w.id, profit: 200 });
    expect(recap.sports).toEqual([{ league: "NBA", profit: 100, bets: 2 }]);
    expect(recap.duels).toEqual({ won: 0, lost: 0, draw: 0 });
    expect((await getSeasonRecapData(db, "a", "2026-11", window)).biggestHit).toBeNull();
  });
});
