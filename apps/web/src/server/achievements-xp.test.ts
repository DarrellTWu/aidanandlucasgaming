import { createTestDb } from "@alg/db/testing";
import { beforeEach, describe, expect, it } from "vitest";
import {
  awardXp,
  backfillAchievementXp,
  createGroup,
  equipCosmetic,
  getAchievementRarity,
  getActiveGrants,
  getCosmetics,
  getFlairMany,
  getPinnedDiamonds,
  getShowcase,
  getXpBoardRows,
  getXpTotal,
  grantAchievements,
  listUserAchievements,
  pinAchievement,
  schema,
  unpinAchievement,
  type Db,
} from "@alg/db";
import { ACHIEVEMENT_XP, SHOWCASE_MAX, XP_BOARD_FRAME_ID, XP_BOARD_TITLE_ID, achievementById, rankXp } from "@alg/core";
import { awardBoardFinishes } from "./progression-services";
import { grantAchievementsFor } from "./social-services";

const NOW = new Date("2026-12-16T12:00:00Z");
let db: Db;

const addUser = (id: string) => db.insert(schema.user).values({ id, name: id, email: `${id}@example.com`, displayName: id, ageAttestedAt: NOW });
const xpReasons = async (userId: string) =>
  (await db.select().from(schema.xpEntries).where((await import("drizzle-orm")).eq(schema.xpEntries.userId, userId))).map((x) => `${x.reason}:${x.amount}`).sort();

beforeEach(async () => {
  db = await createTestDb();
  for (const u of ["alice", "bob", "carol", "dave"]) await addUser(u);
});

describe("achievement unlock XP", () => {
  it("pays the tier XP once per achievement, however often it is evaluated", async () => {
    await createGroup(db, { name: "Crew", ownerId: "alice" }); // founder (bronze)
    for (let i = 0; i < 10; i++) {
      await addUser(`f${i}`);
      await db.insert(schema.follows).values({ followerId: `f${i}`, followeeId: "alice" }); // influencer (silver)
    }
    const granted = await grantAchievementsFor(db, "alice", NOW);
    expect(granted.sort()).toEqual(["founder", "influencer"]);
    const expected = ACHIEVEMENT_XP.bronze + ACHIEVEMENT_XP.silver;
    expect(await getXpTotal(db, "alice")).toBe(expected);
    expect(await grantAchievementsFor(db, "alice", NOW)).toEqual([]);
    expect(await getXpTotal(db, "alice")).toBe(expected);
    expect((await xpReasons("alice")).filter((r) => r.startsWith("achievement"))).toEqual(["achievement:100", "achievement:50"]);
  });

  it("backfills badges earned before XP existed, once", async () => {
    await grantAchievements(db, "bob", ["first_win", "podium"], NOW); // bronze 50 + silver 100, no XP yet
    expect(await getXpTotal(db, "bob")).toBe(0);
    expect(await backfillAchievementXp(db, "bob", NOW)).toBe(2);
    expect(await getXpTotal(db, "bob")).toBe(150);
    expect(await backfillAchievementXp(db, "bob", NOW)).toBe(0);
    expect(await getXpTotal(db, "bob")).toBe(150);
  });

  it("level milestones chain: unlock XP can lift the level past the next milestone", async () => {
    await awardXp(db, { userId: "carol", amount: 2650, reason: "t", dedupeKey: "t" }); // level 9 (L10 starts at 2,700)
    const granted = await grantAchievementsFor(db, "carol", NOW);
    expect(granted).toEqual([]); // not level 10 yet
    await awardXp(db, { userId: "carol", amount: 60, reason: "t", dedupeKey: "t2" });
    expect(await grantAchievementsFor(db, "carol", NOW)).toContain("level_10");
    expect(await getXpTotal(db, "carol")).toBe(2710 + ACHIEVEMENT_XP.silver);
  });
});

describe("showcase", () => {
  it("pins only earned badges, up to the limit, and unpins", async () => {
    await grantAchievements(db, "alice", ["first_win", "podium", "duelist", "founder", "season_champion"], NOW);
    expect(await pinAchievement(db, "alice", "recruiter")).toBe("not_earned");
    expect(await pinAchievement(db, "alice", "first_win")).toBe("pinned");
    expect(await pinAchievement(db, "alice", "first_win")).toBe("already");
    expect(await pinAchievement(db, "alice", "podium")).toBe("pinned");
    expect(await pinAchievement(db, "alice", "duelist")).toBe("pinned");
    expect(SHOWCASE_MAX).toBe(3);
    expect(await pinAchievement(db, "alice", "founder")).toBe("limit");
    expect(await getShowcase(db, "alice")).toEqual(["first_win", "podium", "duelist"]);
    await unpinAchievement(db, "alice", "podium");
    expect(await pinAchievement(db, "alice", "founder")).toBe("pinned");
    expect(await getShowcase(db, "alice")).toEqual(["first_win", "founder", "duelist"]); // reuses the freed slot
    expect(await getShowcase(db, "bob")).toEqual([]);
  });

  it("a pinned diamond shows on the player's flair; non-diamonds do not", async () => {
    await grantAchievements(db, "alice", ["season_champion", "first_win"], NOW);
    await pinAchievement(db, "alice", "first_win");
    expect((await getFlairMany(db, ["alice"])).get("alice")!.diamond).toBeNull();
    await pinAchievement(db, "alice", "season_champion");
    expect((await getFlairMany(db, ["alice", "bob"])).get("alice")!.diamond).toBe("season_champion");
    expect(achievementById("season_champion")!.tier).toBe("diamond");
    expect([...(await getPinnedDiamonds(db, ["alice", "bob"])).entries()]).toEqual([["alice", "season_champion"]]);
  });
});

describe("rarity", () => {
  it("counts holders among players with a bet this season", async () => {
    const wallet = async (u: string, season: string) => {
      const [w] = await db.insert(schema.wallets).values({ userId: u, seasonId: season, balance: 10000, granted: 10000 }).returning();
      return w!;
    };
    for (const u of ["alice", "bob"]) {
      const w = await wallet(u, "2026-12");
      await db.insert(schema.bets).values({ userId: u, walletId: w.id, seasonId: "2026-12", stake: 10, potentialPayout: 20, status: "lost", placedAt: NOW });
    }
    await grantAchievements(db, "alice", ["first_win", "podium"], NOW);
    await grantAchievements(db, "carol", ["first_win"], NOW); // holds a badge but has no bet this season: not active
    const r = await getAchievementRarity(db, "2026-12");
    expect(r.active).toBe(2);
    expect(r.holders.get("first_win")).toBe(1);
    expect(r.holders.get("podium")).toBe(1);
    expect(r.holders.get("duelist")).toBeUndefined();
  });
});

describe("board finishes", () => {
  const seedBoards = async () => {
    const mk = async (u: string, season: string, balance: number, bets: { n: number; status: "won" | "lost"; at: Date }) => {
      const [w] = await db.insert(schema.wallets).values({ userId: u, seasonId: season, balance, granted: 10000 }).returning();
      for (let i = 0; i < bets.n; i++) {
        await db.insert(schema.bets).values({
          userId: u,
          walletId: w!.id,
          seasonId: season,
          stake: 100,
          potentialPayout: 200,
          status: bets.status,
          payout: bets.status === "won" ? 200 : 0,
          placedAt: bets.at,
          settledAt: bets.at,
        });
      }
    };
    // Season 2026-11 (closed): alice champion, bob and carol top 10; dave has too few settled bets to be ranked.
    const nov = new Date("2026-11-10T15:00:00Z");
    await mk("alice", "2026-11", 30000, { n: 10, status: "lost", at: nov });
    await mk("bob", "2026-11", 20000, { n: 10, status: "lost", at: nov });
    await mk("carol", "2026-11", 15000, { n: 10, status: "lost", at: nov });
    await mk("dave", "2026-11", 90000, { n: 2, status: "lost", at: nov });
    // Week Dec 7-13 (closed): alice and bob won 5 each (profit +500), carol 5 lost, dave too few.
    const wk = new Date("2026-12-09T15:00:00Z");
    await mk("alice", "2026-12", 10000, { n: 5, status: "won", at: wk });
    await mk("bob", "2026-12", 10000, { n: 6, status: "won", at: wk });
    await mk("carol", "2026-12", 10000, { n: 5, status: "lost", at: wk });
    await mk("dave", "2026-12", 10000, { n: 1, status: "won", at: wk });
  };

  it("pays weekly and season finish XP once, whatever the call count", async () => {
    await seedBoards();
    const touched = await awardBoardFinishes(db, NOW);
    expect(touched.sort()).toEqual(["alice", "bob", "carol"]);
    const reasons = async (u: string) => (await xpReasons(u)).filter((r) => r.startsWith("board_"));
    expect(await reasons("alice")).toEqual(["board_season:5000", "board_week:300"]);
    expect(await reasons("bob")).toEqual(["board_season:2500", "board_week:300"]);
    expect(await reasons("carol")).toEqual(["board_season:2500", "board_week:300"]); // top 10 includes a losing week: rank is rank
    expect(await reasons("dave")).toEqual([]);
    // Re-running (even bypassing the in-process cache) pays nothing more.
    const total = await getXpTotal(db, "alice");
    expect(await awardBoardFinishes(db, NOW)).toEqual([]);
    expect(await awardBoardFinishes(db, new Date(NOW.getTime() + 3600_000), { force: true })).toEqual([]);
    expect(await getXpTotal(db, "alice")).toBe(total);
    // The finishes feed achievements: champion pays its diamond XP on top, exactly once.
    expect(await grantAchievementsFor(db, "alice", NOW)).toEqual(expect.arrayContaining(["season_champion", "season_top10", "season_top100", "weekly_top10"]));
    expect((await listUserAchievements(db, "bob")).length).toBe(0);
    await grantAchievementsFor(db, "bob", NOW);
    expect((await listUserAchievements(db, "bob")).map((a) => a.achievementId)).toEqual(expect.arrayContaining(["season_top10", "weekly_top10"]));
    expect((await listUserAchievements(db, "bob")).map((a) => a.achievementId)).not.toContain("season_champion");
  });

  it("a week with fewer than the minimum settled bets pays nothing", async () => {
    await seedBoards();
    await awardBoardFinishes(db, NOW);
    expect((await xpReasons("dave")).some((r) => r.startsWith("board_week"))).toBe(false);
  });
});

describe("XP board", () => {
  it("sums XP in a window, filters by players and ranks with ties", async () => {
    const at = (d: string) => new Date(`${d}T15:00:00Z`);
    await awardXp(db, { userId: "alice", amount: 200, reason: "t", dedupeKey: "a1", now: at("2026-12-09") });
    await awardXp(db, { userId: "alice", amount: 100, reason: "t", dedupeKey: "a2", now: at("2026-12-15") });
    await awardXp(db, { userId: "bob", amount: 300, reason: "t", dedupeKey: "b1", now: at("2026-12-15") });
    await awardXp(db, { userId: "carol", amount: 50, reason: "t", dedupeKey: "c1", now: at("2026-11-20") });
    const all = rankXp(await getXpBoardRows(db));
    expect(all.map((r) => [r.userId, r.xp, r.rank])).toEqual([["alice", 300, 1], ["bob", 300, 1], ["carol", 50, 3]]);
    const week = rankXp(await getXpBoardRows(db, { from: at("2026-12-14"), to: at("2026-12-21") }));
    expect(week.map((r) => [r.userId, r.xp, r.rank])).toEqual([["bob", 300, 1], ["alice", 100, 2]]);
    await createGroup(db, { name: "G", ownerId: "carol" });
    await db.insert(schema.follows).values({ followerId: "carol", followeeId: "bob" });
    const following = await getXpBoardRows(db, { players: { kind: "following", viewerId: "carol" } });
    expect(following.map((r) => r.userId).sort()).toEqual(["bob", "carol"]);
  });

  it("closing a week gives the top finishers the Grinder title for the next week, and a closed month the Marathon frame", async () => {
    const wk = (d: string) => new Date(`2026-12-${d}T15:00:00Z`);
    await awardXp(db, { userId: "alice", amount: 400, reason: "t", dedupeKey: "w1", now: wk("09") });
    await awardXp(db, { userId: "bob", amount: 300, reason: "t", dedupeKey: "w2", now: wk("10") });
    await awardXp(db, { userId: "carol", amount: 200, reason: "t", dedupeKey: "w3", now: wk("11") });
    await awardXp(db, { userId: "dave", amount: 100, reason: "t", dedupeKey: "w4", now: wk("12") });
    // November: four players, only the top three get the frame.
    for (const [u, n] of [["alice", 4], ["bob", 3], ["carol", 2], ["dave", 1]] as const) {
      await awardXp(db, { userId: u, amount: n * 100, reason: "t", dedupeKey: `nov-${u}`, now: new Date("2026-11-10T15:00:00Z") });
    }
    await awardBoardFinishes(db, NOW);
    expect((await getActiveGrants(db, "alice", NOW)).has(`title:${XP_BOARD_TITLE_ID}`)).toBe(true);
    expect((await getActiveGrants(db, "dave", NOW)).has(`title:${XP_BOARD_TITLE_ID}`)).toBe(true); // top 10 of a small field
    expect((await getCosmetics(db, "alice")).title).toBe(XP_BOARD_TITLE_ID);
    expect((await getFlairMany(db, ["alice"], )).get("alice")!.titleId).toBe(XP_BOARD_TITLE_ID);
    expect((await getActiveGrants(db, "alice", NOW)).has(`frame:${XP_BOARD_FRAME_ID}`)).toBe(true);
    expect((await getActiveGrants(db, "carol", NOW)).has(`frame:${XP_BOARD_FRAME_ID}`)).toBe(true);
    expect((await getActiveGrants(db, "dave", NOW)).has(`frame:${XP_BOARD_FRAME_ID}`)).toBe(false);
    // Re-running does not re-equip over the player's own choice.
    await equipCosmetic(db, "alice", "title", "newcomer");
    await awardBoardFinishes(db, NOW, { force: true });
    expect((await getCosmetics(db, "alice")).title).toBe("newcomer");
    // The title is for one week: expired grants cannot be equipped.
    const later = new Date("2026-12-30T12:00:00Z");
    expect((await getActiveGrants(db, "alice", later)).has(`title:${XP_BOARD_TITLE_ID}`)).toBe(false);
  });

  it("award cosmetics cannot be equipped without a grant", async () => {
    expect(await equipCosmetic(db, "bob", "title", XP_BOARD_TITLE_ID)).toBe(false);
    expect(await equipCosmetic(db, "bob", "frame", XP_BOARD_FRAME_ID)).toBe(false);
  });
});
