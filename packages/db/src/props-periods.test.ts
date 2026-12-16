import type { League, Market, SportEvent } from "@alg/core";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  createDb,
  getEventsByIds,
  getPeriodLeaderboardRows,
  getSelectionsWithContext,
  getWalletForDay,
  listBetsForUser,
  listUpcomingEvents,
  migrate,
  placeBet,
  schema,
  settleBet,
  upsertEventsWithMarkets,
  type Db,
} from "./index";

const SEASON = "2026-12";
const DAY = "2026-12-10";
let db: Db;

const ev = (id: string, league: League = "NBA", o: Partial<SportEvent> = {}): SportEvent => ({
  id, league, homeTeam: "H", awayTeam: "A", startsAt: new Date("2027-01-01T18:00:00Z"),
  status: "scheduled", homeScore: null, awayScore: null, ...o,
});
const propMarket = (eventId: string, player: string, o: Partial<Market> = {}): Market => {
  const id = `${eventId}-prop-points-${player.toLowerCase().replace(/\W+/g, "-")}`;
  return {
    id, eventId, type: "player_prop", status: "open", propType: "points", playerName: player,
    selections: [
      { id: `${id}-over`, marketId: id, side: "over", americanOdds: -115, line: 27.5 },
      { id: `${id}-under`, marketId: id, side: "under", americanOdds: -105, line: 27.5 },
    ],
    ...o,
  };
};
const lineMarket = (eventId: string, type: "moneyline" | "total"): Market => ({
  id: `${eventId}-${type}`, eventId, type, status: "open",
  selections: [{ id: `${eventId}-${type}-home`, marketId: `${eventId}-${type}`, side: "home", americanOdds: -110, line: null }],
});

async function addUser(id: string) {
  await db.insert(schema.user).values({ id, name: id, email: `${id}@x.test`, displayName: `Player ${id}` });
}

beforeEach(async () => {
  db = createDb("pglite:memory");
  await migrate(db);
});

describe("player prop markets", () => {
  it("stores many prop markets plus the game lines for one event", async () => {
    await upsertEventsWithMarkets(db, [
      { event: ev("e1"), markets: [lineMarket("e1", "moneyline"), propMarket("e1", "Rex Thunderfoot"), propMarket("e1", "Milo Quickstep")] },
    ]);
    const [row] = await listUpcomingEvents(db, { now: new Date("2026-12-01T00:00:00Z"), limit: 10 });
    expect(row!.markets).toHaveLength(3);
    const props = row!.markets.filter((m) => m.type === "player_prop");
    expect(props.map((m) => [m.propType, m.playerName]).sort()).toEqual([
      ["points", "Milo Quickstep"],
      ["points", "Rex Thunderfoot"],
    ]);
    expect(props.every((m) => m.selections.length === 2)).toBe(true);
  });

  it("re-syncing is idempotent", async () => {
    const snap = { event: ev("e1"), markets: [lineMarket("e1", "total"), propMarket("e1", "Rex Thunderfoot")] };
    await upsertEventsWithMarkets(db, [snap]);
    await upsertEventsWithMarkets(db, [snap]);
    expect(await db.select().from(schema.markets)).toHaveLength(2);
  });

  it("still forbids duplicate game-line markets and duplicate props for one player", async () => {
    await upsertEventsWithMarkets(db, [{ event: ev("e1"), markets: [lineMarket("e1", "total"), propMarket("e1", "Rex Thunderfoot")] }]);
    await expect(
      db.insert(schema.markets).values({ id: "dup-total", eventId: "e1", type: "total" }),
    ).rejects.toThrow();
    await expect(
      db.insert(schema.markets).values({ id: "dup-prop", eventId: "e1", type: "player_prop", propType: "points", playerName: "Rex Thunderfoot" }),
    ).rejects.toThrow();
    // a different stat for the same player is a different market
    await db.insert(schema.markets).values({ id: "ok-prop", eventId: "e1", type: "player_prop", propType: "rush_yds", playerName: "Rex Thunderfoot" });
  });

  it("rejects a prop market missing its player (check constraint)", async () => {
    await upsertEventsWithMarkets(db, [{ event: ev("e1"), markets: [] }]);
    await expect(db.insert(schema.markets).values({ id: "bad", eventId: "e1", type: "player_prop", propType: "points" })).rejects.toThrow();
  });

  it("persists final player stats and does not wipe them on a later snapshot without stats", async () => {
    const stats = [{ playerName: "Rex Thunderfoot", team: "home" as const, stats: { points: 31 } }];
    await upsertEventsWithMarkets(db, [{ event: ev("e1", "NBA", { status: "final", homeScore: 100, awayScore: 90, playerStats: stats }), markets: [] }]);
    expect((await getEventsByIds(db, ["e1"]))[0]!.playerStats).toEqual(stats);
    await upsertEventsWithMarkets(db, [{ event: ev("e1", "NBA", { status: "final", homeScore: 100, awayScore: 90 }), markets: [] }]);
    expect((await getEventsByIds(db, ["e1"]))[0]!.playerStats).toEqual(stats);
  });

  it("locks prop details on the bet leg and exposes them through selection context", async () => {
    const m = propMarket("e1", "Rex Thunderfoot");
    await upsertEventsWithMarkets(db, [{ event: ev("e1"), markets: [m] }]);
    await addUser("u1");
    const [ctx] = await getSelectionsWithContext(db, [m.selections[0]!.id]);
    expect(ctx!.market).toMatchObject({ type: "player_prop", propType: "points", playerName: "Rex Thunderfoot" });
    await placeBet(db, {
      userId: "u1", seasonId: SEASON, dayId: DAY, stake: 100, potentialPayout: 187,
      legs: [{
        selectionId: m.selections[0]!.id, eventId: "e1", marketType: "player_prop", side: "over", americanOdds: -115,
        line: 27.5, propType: "points", playerName: "Rex Thunderfoot", impliedProbNoVig: 0.52,
      }],
    });
    const [bet] = await listBetsForUser(db, "u1", SEASON);
    expect(bet!.legs[0]).toMatchObject({ marketType: "player_prop", propType: "points", playerName: "Rex Thunderfoot", line: 27.5 });
  });
});

describe("getPeriodLeaderboardRows", () => {
  const WEEK_START = new Date("2026-12-14T05:00:00Z");
  const WEEK_END = new Date("2026-12-21T05:00:00Z");

  /** Places a single bet on `league`'s event and settles it with the given status/payout at `settledAt`. */
  async function bet(userId: string, league: League, stake: number, status: "won" | "lost" | "push" | "void", payout: number, settledAt: Date) {
    const eventId = `ev-${league}`;
    const sel = `${eventId}-moneyline-home`;
    const placed = await placeBet(db, {
      userId, seasonId: SEASON, dayId: DAY, stake, potentialPayout: payout,
      legs: [{ selectionId: sel, eventId, marketType: "moneyline", side: "home", americanOdds: -110, line: null, impliedProbNoVig: 0.5 }],
    });
    await settleBet(db, { betId: placed.id, legResults: [], status, payout });
    await db.update(schema.bets).set({ settledAt }).where(eq(schema.bets.id, placed.id));
    return placed;
  }

  beforeEach(async () => {
    await upsertEventsWithMarkets(db, [
      { event: ev("ev-NBA", "NBA"), markets: [lineMarket("ev-NBA", "moneyline")] },
      { event: ev("ev-NFL", "NFL"), markets: [lineMarket("ev-NFL", "moneyline")] },
    ]);
    for (const u of ["a", "b", "c"]) {
      await addUser(u);
      await getWalletForDay(db, u, SEASON, DAY);
    }
  });

  const byUser = (rows: Awaited<ReturnType<typeof getPeriodLeaderboardRows>>) =>
    Object.fromEntries(rows.map((r) => [r.userId, [r.profit, r.settledBets]]));
  const inWeek = new Date("2026-12-16T15:00:00Z");

  it("season scope: realized profit on won/lost/push, void and open excluded, zero rows for idle players", async () => {
    await bet("a", "NBA", 100, "won", 250, inWeek); // +150
    await bet("a", "NFL", 200, "lost", 0, inWeek); // -200
    await bet("a", "NBA", 50, "push", 50, inWeek); // 0 but counts
    await bet("a", "NBA", 80, "void", 80, inWeek); // ignored
    await placeBet(db, {
      userId: "a", seasonId: SEASON, dayId: DAY, stake: 70, potentialPayout: 140,
      legs: [{ selectionId: "ev-NBA-moneyline-home", eventId: "ev-NBA", marketType: "moneyline", side: "home", americanOdds: -110, line: null, impliedProbNoVig: 0.5 }],
    }); // open: ignored
    expect(byUser(await getPeriodLeaderboardRows(db, SEASON))).toEqual({ a: [-50, 3], b: [0, 0], c: [0, 0] });
  });

  it("weekly scope uses settled_at in [start, end) in the half-open sense", async () => {
    await bet("a", "NBA", 100, "won", 300, WEEK_START); // included (== start)
    await bet("a", "NBA", 100, "won", 300, new Date(WEEK_START.getTime() - 1)); // previous week
    await bet("b", "NBA", 100, "lost", 0, new Date(WEEK_END.getTime() - 1)); // included
    await bet("b", "NBA", 100, "lost", 0, WEEK_END); // next week
    const rows = await getPeriodLeaderboardRows(db, SEASON, { settledFrom: WEEK_START, settledTo: WEEK_END });
    expect(byUser(rows)).toEqual({ a: [200, 1], b: [-100, 1], c: [0, 0] });
  });

  it("league scope counts only bets whose legs are all in that league (parlays mixing leagues excluded)", async () => {
    await bet("a", "NBA", 100, "won", 200, inWeek);
    await bet("a", "NFL", 100, "lost", 0, inWeek);
    const mixed = await placeBet(db, {
      userId: "b", seasonId: SEASON, dayId: DAY, stake: 100, potentialPayout: 400,
      legs: ["NBA", "NFL"].map((l) => ({
        selectionId: `ev-${l}-moneyline-home`, eventId: `ev-${l}`, marketType: "moneyline" as const, side: "home" as const,
        americanOdds: -110, line: null, impliedProbNoVig: 0.5,
      })),
    });
    await settleBet(db, { betId: mixed.id, legResults: [], status: "won", payout: 400 });
    expect(byUser(await getPeriodLeaderboardRows(db, SEASON, { league: "NBA" }))).toEqual({ a: [100, 1], b: [0, 0], c: [0, 0] });
    expect(byUser(await getPeriodLeaderboardRows(db, SEASON, { league: "NFL" }))).toEqual({ a: [-100, 1], b: [0, 0], c: [0, 0] });
    expect(byUser(await getPeriodLeaderboardRows(db, SEASON))).toEqual({ a: [0, 2], b: [300, 1], c: [0, 0] });
  });

  it("only counts bets from the requested season and honours the group filter", async () => {
    await bet("a", "NBA", 100, "won", 200, inWeek);
    await db.insert(schema.groups).values({ id: "g1", name: "G", ownerId: "a", inviteCode: "CODE1" });
    await db.insert(schema.groupMembers).values({ groupId: "g1", userId: "a" });
    expect(byUser(await getPeriodLeaderboardRows(db, SEASON, { groupId: "g1" }))).toEqual({ a: [100, 1] });
    expect(await getPeriodLeaderboardRows(db, "2026-11")).toEqual([]);
  });
});
