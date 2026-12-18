import { evaluateAchievements } from "@alg/core";
import type { Market, SportEvent } from "@alg/core";
import { beforeEach, describe, expect, it } from "vitest";
import {
  createDb,
  createGroup,
  dismissStarterChecklist,
  followUser,
  getAchievementFacts,
  getStarterChecklist,
  grantAchievements,
  listUserAchievements,
  markLeaderboardVisited,
  markOddsGuideRead,
  setFandomPick,
  createContest,
  joinContest,
  migrate,
  placeBet,
  recordActivity,
  schema,
  toggleReaction,
  upsertEventsWithMarkets,
  type Db,
} from "./index";

const SEASON = "2026-12";
const DAY = "2026-12-01";
let db: Db;

const mkEvent = (n: number): { event: SportEvent; markets: Market[] } => ({
  event: { id: `ev${n}`, league: "NBA", homeTeam: "A", awayTeam: "B", startsAt: new Date("2027-01-01T18:00:00Z"), status: "scheduled", homeScore: null, awayScore: null },
  markets: [{ id: `m${n}`, eventId: `ev${n}`, type: "moneyline", status: "open", selections: [{ id: `s${n}`, marketId: `m${n}`, side: "home", americanOdds: -110, line: null }] }],
});
const leg = (n: number) => ({ selectionId: `s${n}`, eventId: `ev${n}`, marketType: "moneyline" as const, side: "home" as const, americanOdds: -110, line: null, impliedProbNoVig: 0.5 });
const place = (userId: string, legs: number[]) =>
  placeBet(db, { userId, seasonId: SEASON, dayId: DAY, stake: 100, potentialPayout: 190 * legs.length, legs: legs.map(leg) });

beforeEach(async () => {
  db = createDb("pglite:memory");
  await migrate(db);
  for (const id of ["a", "b"]) await db.insert(schema.user).values({ id, name: id, email: `${id}@x.test`, displayName: `P_${id}` });
  await upsertEventsWithMarkets(db, [mkEvent(1), mkEvent(2)]);
});

describe("starter checklist", () => {
  it("starts empty and derives each item from existing data", async () => {
    expect((await getStarterChecklist(db, "a")).doneCount).toBe(0);

    await markOddsGuideRead(db, "a", new Date("2026-12-18T10:00:00Z"));
    await place("a", [1]);
    let c = await getStarterChecklist(db, "a");
    expect(c.items.filter((i) => i.done).map((i) => i.id)).toEqual(["read_odds", "first_single"]);

    await place("a", [1, 2]);
    await createGroup(db, { name: "Crew", ownerId: "a" });
    c = await getStarterChecklist(db, "a");
    expect(c.doneCount).toBe(4);
    expect(c.complete).toBe(false);

    await followUser(db, "a", "b");
    c = await getStarterChecklist(db, "a");
    expect(c.complete).toBe(true);
  });

  it("a reaction also counts for the social item", async () => {
    const act = await recordActivity(db, { actorId: "b", kind: "group_join", key: "k1", payload: {}, occurredAt: new Date() });
    expect(act).toBe(true);
    const [row] = await db.select().from(schema.activity);
    await toggleReaction(db, "a", "activity", row!.id, "fire");
    expect((await getStarterChecklist(db, "a")).items.find((i) => i.id === "go_social")!.done).toBe(true);
  });

  it("does not count other players' data", async () => {
    await markOddsGuideRead(db, "b", new Date());
    await place("b", [1]);
    expect((await getStarterChecklist(db, "a")).doneCount).toBe(0);
  });

  it("odds-read is idempotent and keeps the first time", async () => {
    await markOddsGuideRead(db, "a", new Date("2026-12-18T10:00:00Z"));
    await markOddsGuideRead(db, "a", new Date("2026-12-19T10:00:00Z"));
    const [row] = await db.select().from(schema.userOnboarding);
    expect(row!.oddsGuideReadAt!.toISOString()).toBe("2026-12-18T10:00:00.000Z");
  });

  it("dismissal persists per user, is idempotent, and does not alter progress", async () => {
    await place("a", [1]);
    await dismissStarterChecklist(db, "a", new Date());
    await dismissStarterChecklist(db, "a", new Date());
    const a = await getStarterChecklist(db, "a");
    expect(a.dismissed).toBe(true);
    expect(a.doneCount).toBe(1);
    expect((await getStarterChecklist(db, "b")).dismissed).toBe(false);
  });
});

describe("Rookie achievement", () => {
  it("is earned once all seven Rookie quests are done, and only then; granting is idempotent", async () => {
    await markOddsGuideRead(db, "a", new Date());
    await place("a", [1]);
    await place("a", [1, 2]);
    await createGroup(db, { name: "Crew", ownerId: "a" });
    await setFandomPick(db, "a", "NBA", "stardust-comets", new Date());
    await markLeaderboardVisited(db, "a", new Date());
    expect(evaluateAchievements(await getAchievementFacts(db, "a"))).not.toContain("rookie");

    const c = await createContest(db, { name: "T", kind: "tournament", createdBy: "b", startsAt: new Date("2027-01-01T00:00:00Z"), endsAt: new Date("2027-01-08T00:00:00Z"), visibility: "public" });
    await joinContest(db, c.id, "a", new Date("2026-12-30T00:00:00Z"));
    const earned = evaluateAchievements(await getAchievementFacts(db, "a"));
    expect(earned).toContain("rookie");
    expect(await grantAchievements(db, "a", earned, new Date())).toEqual(["founder", "rookie"]); // starting the group also earns Founder
    expect(await grantAchievements(db, "a", earned, new Date())).toEqual([]);
    expect((await listUserAchievements(db, "a")).map((x) => x.achievementId).sort()).toEqual(["founder", "rookie"]);
  });
});
