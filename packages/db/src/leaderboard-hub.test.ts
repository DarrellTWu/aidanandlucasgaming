import { rankSkill, sharpnessFromSums, yearBounds, type League, type Market, type SportEvent } from "@alg/core";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  createDb,
  followUser,
  getLeaderboardRows,
  getSkillRows,
  getWalletForDay,
  getYearProfitRows,
  listBetsForUser,
  migrate,
  placeBet,
  schema,
  settleBet,
  upsertEventsWithMarkets,
  type Db,
} from "./index";

const SEASON = "2026-12";
const DAY = "2026-12-10";
const FROM = new Date("2026-12-01T05:00:00Z");
const TO = new Date("2027-01-01T05:00:00Z");
const IN = new Date("2026-12-16T15:00:00Z");
let db: Db;

const ev = (id: string, league: League): SportEvent => ({
  id, league, homeTeam: "H", awayTeam: "A", startsAt: new Date("2027-01-01T18:00:00Z"),
  status: "scheduled", homeScore: null, awayScore: null,
});
const market = (eventId: string): Market => ({
  id: `${eventId}-m`, eventId, type: "moneyline", status: "open",
  selections: [{ id: `${eventId}-sel`, marketId: `${eventId}-m`, side: "home", americanOdds: -110, line: null }],
});

async function addUser(id: string) {
  await db.insert(schema.user).values({ id, name: id, email: `${id}@x.test`, displayName: `Player ${id}` });
  await getWalletForDay(db, id, SEASON, DAY);
}

/** Places a one-leg bet on `eventId`, grades it and stamps settled_at. */
async function leg(userId: string, eventId: string, p: number, result: "won" | "lost" | "push" | "void", settledAt = IN, opts: { contestId?: string } = {}) {
  const placed = await placeBet(db, {
    userId, seasonId: SEASON, dayId: DAY, stake: 100, potentialPayout: 200, contestId: opts.contestId,
    legs: [{ selectionId: `${eventId}-sel`, eventId, marketType: "moneyline", side: "home", americanOdds: -110, line: null, impliedProbNoVig: p }],
  });
  const won = result === "won";
  await settleBet(db, {
    betId: placed.id,
    legResults: [{ legId: placed.legs[0]!.id, result }],
    status: result === "void" ? "void" : result,
    payout: won ? 200 : result === "lost" ? 0 : 100,
  });
  await db.update(schema.bets).set({ settledAt }).where(eq(schema.bets.id, placed.id));
  return placed;
}

const byUser = <T extends { userId: string }>(rows: T[]) => Object.fromEntries(rows.map((r) => [r.userId, r]));

beforeEach(async () => {
  db = createDb("pglite:memory");
  await migrate(db);
  await upsertEventsWithMarkets(
    db,
    ["e1", "e2", "e3", "e4"].map((id, i) => ({ event: ev(id, i % 2 ? "NFL" : "NBA"), markets: [market(id)] })),
  ); // e1,e3 NBA; e2,e4 NFL
  for (const u of ["a", "b", "c"]) await addUser(u);
});

describe("getSkillRows", () => {
  it("aggregates won/lost legs with sums feeding core's Sharpness; push/void/open excluded", async () => {
    await leg("a", "e1", 0.5, "won");
    await leg("a", "e2", 0.25, "lost");
    await leg("a", "e3", 0.5, "push");
    await leg("a", "e4", 0.5, "void");
    const rows = byUser(await getSkillRows(db, { from: FROM, to: TO }));
    expect(rows.a).toMatchObject({ n: 2, wins: 1 });
    expect(rows.a!.sumP).toBeCloseTo(0.75);
    expect(rows.a!.sumVar).toBeCloseTo(0.25 + 0.1875);
    const s = sharpnessFromSums(rows.a!);
    expect(s.z).toBeCloseTo((1 - 0.75) / Math.sqrt(0.4375));
    expect(rows.b).toBeUndefined(); // no legs, "all" scope lists only players with legs
  });

  it("clamps p to [0.05, 0.95] in SQL", async () => {
    await leg("a", "e1", 0.001, "won");
    await leg("a", "e2", 0.999, "lost");
    const a = (await getSkillRows(db, { from: FROM, to: TO }))[0]!;
    expect(a.sumP).toBeCloseTo(1.0);
    expect(a.sumVar).toBeCloseTo(2 * 0.05 * 0.95);
  });

  it("dedupes repeated bets on one selection, keeping the earliest placement", async () => {
    await leg("a", "e1", 0.4, "won"); // first placement: p .4
    await leg("a", "e1", 0.7, "won"); // re-bet at a different price: ignored
    await leg("b", "e1", 0.7, "lost"); // another user is independent
    const rows = byUser(await getSkillRows(db, { from: FROM, to: TO }));
    expect(rows.a).toMatchObject({ n: 1, wins: 1 });
    expect(rows.a!.sumP).toBeCloseTo(0.4);
    expect(rows.b).toMatchObject({ n: 1, wins: 0 });
  });

  it("dedupe happens before the period filter (a later re-bet cannot re-count a pick)", async () => {
    await leg("a", "e1", 0.5, "won", new Date("2026-12-10T15:00:00Z"));
    await leg("a", "e1", 0.5, "won", new Date("2026-12-17T15:00:00Z"));
    const week = { from: new Date("2026-12-14T05:00:00Z"), to: new Date("2026-12-21T05:00:00Z") };
    expect(await getSkillRows(db, week)).toEqual([]);
    expect(byUser(await getSkillRows(db, { from: FROM, to: TO })).a).toMatchObject({ n: 1 });
  });

  it("period uses bet settled_at, half-open", async () => {
    const start = new Date("2026-12-14T05:00:00Z");
    const end = new Date("2026-12-21T05:00:00Z");
    await leg("a", "e1", 0.5, "won", start);
    await leg("a", "e2", 0.5, "won", new Date(start.getTime() - 1));
    await leg("a", "e3", 0.5, "won", end);
    expect(byUser(await getSkillRows(db, { from: start, to: end })).a).toMatchObject({ n: 1 });
  });

  it("counts parlay legs separately", async () => {
    const placed = await placeBet(db, {
      userId: "a", seasonId: SEASON, dayId: DAY, stake: 100, potentialPayout: 400,
      legs: ["e1", "e2"].map((id) => ({ selectionId: `${id}-sel`, eventId: id, marketType: "moneyline" as const, side: "home" as const, americanOdds: -110, line: null, impliedProbNoVig: 0.5 })),
    });
    await settleBet(db, {
      betId: placed.id,
      legResults: [{ legId: placed.legs[0]!.id, result: "won" }, { legId: placed.legs[1]!.id, result: "lost" }],
      status: "lost", payout: 0,
    });
    expect(byUser(await getSkillRows(db, { from: FROM, to: TO })).a).toMatchObject({ n: 2, wins: 1 });
  });

  it("includes contest bets as well as season bets", async () => {
    await db.insert(schema.contests).values({
      id: "c1", kind: "tournament", name: "T", visibility: "public", startsAt: new Date("2026-12-01T00:00:00Z"),
      endsAt: new Date("2027-02-01T00:00:00Z"), status: "live",
    });
    await db.insert(schema.wallets).values({ userId: "a", seasonId: SEASON, contestId: "c1", balance: 1000, granted: 1000 });
    await leg("a", "e1", 0.5, "won", IN, { contestId: "c1" });
    await leg("a", "e2", 0.5, "lost");
    expect(byUser(await getSkillRows(db, { from: FROM, to: TO })).a).toMatchObject({ n: 2, wins: 1 });
  });

  it("league scope keeps only legs on that league's events", async () => {
    await leg("a", "e1", 0.5, "won"); // NBA
    await leg("a", "e2", 0.5, "lost"); // NFL
    expect(byUser(await getSkillRows(db, { from: FROM, to: TO, league: "NBA" })).a).toMatchObject({ n: 1, wins: 1 });
    expect(byUser(await getSkillRows(db, { from: FROM, to: TO, league: "NFL" })).a).toMatchObject({ n: 1, wins: 0 });
  });

  it("following (viewer + followees) and group scopes list their whole set, zero legs included", async () => {
    await leg("a", "e1", 0.5, "won");
    await leg("b", "e1", 0.5, "won");
    await followUser(db, "a", "c");
    const f = await getSkillRows(db, { from: FROM, to: TO, players: { kind: "following", viewerId: "a" } });
    expect(f.map((r) => [r.userId, r.n])).toEqual([["a", 1], ["c", 0]]);
    await db.insert(schema.groups).values({ id: "g1", name: "G", ownerId: "a", inviteCode: "CODE1" });
    await db.insert(schema.groupMembers).values([{ groupId: "g1", userId: "b" }, { groupId: "g1", userId: "c" }]);
    const g = await getSkillRows(db, { from: FROM, to: TO, players: { kind: "group", groupId: "g1" } });
    expect(g.map((r) => [r.userId, r.n])).toEqual([["b", 1], ["c", 0]]);
  });

  it("feeds rankSkill end to end", async () => {
    for (const id of ["e1", "e2", "e3", "e4"]) await leg("a", id, 0.5, "won");
    for (const id of ["e1", "e2", "e3", "e4"]) await leg("b", id, 0.5, "lost");
    const ranked = rankSkill(await getSkillRows(db, { from: FROM, to: TO }), 4);
    expect(ranked.map((r) => [r.userId, r.rank])).toEqual([["a", 1], ["b", 2]]);
  });
});

describe("getYearProfitRows", () => {
  const { start, end } = yearBounds(2026);

  it("sums per-month season-wallet profit (balance + open stakes - granted) across the year; season wallets only", async () => {
    // Dec: a won +100 (200 payout on 100 stake), b has an open bet (stake counts back), c idle.
    await leg("a", "e1", 0.5, "won");
    await placeBet(db, {
      userId: "b", seasonId: SEASON, dayId: DAY, stake: 300, potentialPayout: 600,
      legs: [{ selectionId: "e2-sel", eventId: "e2", marketType: "moneyline", side: "home", americanOdds: -110, line: null, impliedProbNoVig: 0.5 }],
    });
    // Nov wallet for a: +500 over granted; contest wallet must not count.
    await db.insert(schema.wallets).values({ userId: "a", seasonId: "2026-11", balance: 10_500, granted: 10_000 });
    await db.insert(schema.contests).values({
      id: "c1", kind: "tournament", name: "T", visibility: "public", startsAt: new Date("2026-12-01T00:00:00Z"),
      endsAt: new Date("2027-02-01T00:00:00Z"), status: "live",
    });
    await db.insert(schema.wallets).values({ userId: "a", seasonId: SEASON, contestId: "c1", balance: 99_999, granted: 1 });
    // Previous year does not count.
    await db.insert(schema.wallets).values({ userId: "c", seasonId: "2025-12", balance: 50_000, granted: 10_000 });
    const rows = byUser(await getYearProfitRows(db, 2026, { settledFrom: start, settledTo: end }));
    expect(rows.a).toMatchObject({ profit: 100 + 500, settledBets: 1 });
    expect(rows.b).toMatchObject({ profit: 0, settledBets: 0 });
    expect(rows.c).toMatchObject({ profit: 0 });
  });

  it("is consistent with the monthly board for a single month", async () => {
    await leg("a", "e1", 0.5, "won");
    await leg("b", "e2", 0.5, "lost");
    const month = byUser(await getLeaderboardRows(db, SEASON));
    const year = byUser(await getYearProfitRows(db, 2026, { settledFrom: start, settledTo: end }));
    for (const u of ["a", "b", "c"]) expect(year[u]!.profit).toBe(month[u]!.openStakes + month[u]!.balance - month[u]!.granted);
  });

  it("league scope: realized profit on all-league bets settled in the year; following scope filters players", async () => {
    await leg("a", "e1", 0.5, "won"); // NBA +100
    await leg("a", "e2", 0.5, "lost"); // NFL -100
    await leg("a", "e3", 0.5, "won", new Date("2025-12-20T00:00:00Z")); // last year, ignored
    const nba = byUser(await getYearProfitRows(db, 2026, { settledFrom: start, settledTo: end, league: "NBA" }));
    expect(nba.a).toMatchObject({ profit: 100, settledBets: 1 });
    await followUser(db, "b", "c");
    const f = await getYearProfitRows(db, 2026, { settledFrom: start, settledTo: end, players: { kind: "following", viewerId: "b" } });
    expect(f.map((r) => r.userId)).toEqual(["b", "c"]);
  });
});

describe("getLeaderboardRows following scope", () => {
  it("includes the viewer and the people they follow", async () => {
    await followUser(db, "a", "b");
    const rows = await getLeaderboardRows(db, SEASON, { players: { kind: "following", viewerId: "a" } });
    expect(rows.map((r) => r.userId).sort()).toEqual(["a", "b"]);
  });
});
