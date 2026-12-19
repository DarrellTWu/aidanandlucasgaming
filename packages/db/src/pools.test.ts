import { createTestDb } from "./testing";
import { eq } from "drizzle-orm";
import type { Market, SportEvent } from "@alg/core";
import { beforeEach, describe, expect, it } from "vitest";
import {
  PoolError,
  createGroup,
  createPool,
  getPoolDetail,
  joinGroupByCode,
  joinPool,
  listPoolLobby,
  saveSurvivorPick,
  savePickemPicks,
  savePropPicks,
  schema,
  tickPools,
  upsertEventsWithMarkets,
  type Db,
} from "./index";

const NOW = new Date("2026-12-16T15:00:00Z"); // Wednesday, NY
const D = (s: string) => new Date(s);
const WEEK_START = D("2026-12-14T05:00:00Z");
const WEEK_END = D("2026-12-21T05:00:00Z");
let db: Db;

const addUser = (id: string) => db.insert(schema.user).values({ id, name: id, email: `${id}@x.test`, displayName: `P_${id}` });

function game(id: string, league: "NFL" | "NBA", startsAt: string, over: Partial<SportEvent> = {}): { event: SportEvent; markets: Market[] } {
  const m = (type: Market["type"], sels: [string, "home" | "away" | "over" | "under", number | null][], extra: Partial<Market> = {}): Market => ({
    id: `m-${id}-${extra.playerName ?? type}`,
    eventId: id,
    type,
    status: "open",
    selections: sels.map(([k, side, line]) => ({ id: `s-${id}-${k}`, marketId: `m-${id}-${extra.playerName ?? type}`, side, americanOdds: -110, line })),
    ...extra,
  });
  return {
    event: { id, league, homeTeam: `${id}-home`, awayTeam: `${id}-away`, startsAt: D(startsAt), status: "scheduled", homeScore: null, awayScore: null, ...over },
    markets: [
      m("moneyline", [["ml-h", "home", null], ["ml-a", "away", null]]),
      m("spread", [["sp-h", "home", -3.5], ["sp-a", "away", 3.5]]),
      m("player_prop", [[`${id}-ann-o`, "over", 24.5], [`${id}-ann-u`, "under", 24.5]], { propType: "points", playerName: "Ann" }),
      m("player_prop", [[`${id}-bo-o`, "over", 12.5], [`${id}-bo-u`, "under", 12.5]], { propType: "points", playerName: "Bo" }),
    ].map((x) => ({ ...x, selections: x.selections.map((s) => ({ ...s, id: x.playerName ? s.id.replace(/^s-[^-]+-/, "s-") : s.id })) })),
  };
}

/** Marks a game final (and optionally attaches player stats). */
const finish = (id: string, league: "NFL" | "NBA", startsAt: string, home: number, away: number, playerStats?: SportEvent["playerStats"]) =>
  upsertEventsWithMarkets(db, [
    { event: { id, league, homeTeam: `${id}-home`, awayTeam: `${id}-away`, startsAt: D(startsAt), status: "final", homeScore: home, awayScore: away, playerStats }, markets: [] },
  ]);

const T1 = "2026-12-17T01:15:00Z"; // Thu night (NY), week of Dec 14
const T2 = "2026-12-20T18:00:00Z"; // Sun
const T3 = "2026-12-21T01:00:00Z"; // Sun night NY, still week of Dec 14
const W2 = "2026-12-28T18:00:00Z"; // week of Dec 28... (a round later)

async function survivorPool(extra: { startsAt?: Date; endsAt?: Date } = {}) {
  return createPool(db, {
    kind: "survivor",
    name: "NFL Survivor",
    league: "NFL",
    createdBy: null,
    visibility: "public",
    startsAt: extra.startsAt ?? WEEK_START,
    endsAt: extra.endsAt ?? D("2027-01-01T05:00:00Z"),
    systemKey: "nfl-survivor:2026-12",
    now: NOW,
  });
}

beforeEach(async () => {
  db = await createTestDb();
  for (const id of ["a", "b", "c"]) await addUser(id);
  await upsertEventsWithMarkets(db, [game("g1", "NFL", T1), game("g2", "NFL", T2), game("g3", "NFL", T3), game("g4", "NFL", W2)]);
});

describe("pool creation", () => {
  it("system pools are idempotent by key", async () => {
    const p1 = await survivorPool();
    const p2 = await survivorPool();
    expect(p2.id).toBe(p1.id);
    expect(p1).toMatchObject({ status: "live", visibility: "public", createdBy: null });
    expect((await db.select().from(schema.pools)).length).toBe(1);
  });

  it("group pools require membership and are visible only to members", async () => {
    const g = await createGroup(db, { name: "G", ownerId: "a" });
    await expect(
      createPool(db, { kind: "pickem", name: "x", league: "NBA", createdBy: "b", groupId: g.id, visibility: "group", startsAt: NOW, endsAt: WEEK_END, now: NOW }),
    ).rejects.toMatchObject({ code: "forbidden" });
    const p = await createPool(db, { kind: "pickem", name: "Office", league: "NBA", createdBy: "a", groupId: g.id, visibility: "group", startsAt: NOW, endsAt: WEEK_END, confidence: true, now: NOW });
    expect(p.options).toEqual({ confidence: true });
    expect(await getPoolDetail(db, p.id, "b", NOW)).toBeNull();
    await expect(joinPool(db, p.id, "b", NOW)).rejects.toThrow(/not found/);
    await joinGroupByCode(db, "b", g.inviteCode);
    await joinPool(db, p.id, "b", NOW);
    expect((await getPoolDetail(db, p.id, "b", NOW))!.viewerEntered).toBe(true);
    expect((await listPoolLobby(db, "b")).group.map((x) => x.pool.id)).toEqual([p.id]);
    expect((await listPoolLobby(db, "c")).group).toEqual([]);
  });

  it("caps active pools per user", async () => {
    for (let i = 0; i < 5; i++) {
      await createPool(db, { kind: "pickem", name: `p${i}`, league: "NBA", createdBy: "a", visibility: "public", startsAt: NOW, endsAt: WEEK_END, now: NOW });
    }
    await expect(
      createPool(db, { kind: "pickem", name: "p6", league: "NBA", createdBy: "a", visibility: "public", startsAt: NOW, endsAt: WEEK_END, now: NOW }),
    ).rejects.toMatchObject({ code: "limit" });
  });
});

describe("survivor", () => {
  it("joins until the first kickoff, picks, switches, and cannot reuse a team", async () => {
    const pool = await survivorPool();
    await joinPool(db, pool.id, "a", NOW);
    expect(await joinPool(db, pool.id, "a", NOW)).toBe(false); // idempotent
    await expect(saveSurvivorPick(db, { poolId: pool.id, userId: "b", eventId: "g1", side: "home", now: NOW })).rejects.toMatchObject({ code: "forbidden" });
    await saveSurvivorPick(db, { poolId: pool.id, userId: "a", eventId: "g1", side: "home", now: NOW });
    await saveSurvivorPick(db, { poolId: pool.id, userId: "a", eventId: "g2", side: "away", now: NOW }); // change before kickoff
    const picks = await db.select().from(schema.poolPicks);
    expect(picks).toHaveLength(1);
    expect(picks[0]).toMatchObject({ eventId: "g2", team: "g2-away", slotKey: "round:2026-12-14", marketType: "moneyline" });
    // first kickoff passed: no new entrants
    await expect(joinPool(db, pool.id, "b", D("2026-12-17T01:16:00Z"))).rejects.toMatchObject({ code: "closed" });
  });

  it("locks a pick at its game start; an unpicked entrant is out after the first kickoff", async () => {
    const pool = await survivorPool();
    await joinPool(db, pool.id, "a", NOW);
    await joinPool(db, pool.id, "b", NOW);
    await saveSurvivorPick(db, { poolId: pool.id, userId: "a", eventId: "g2", side: "home", now: NOW });
    const during = D("2026-12-17T02:00:00Z"); // g1 started
    // b has no pick and the round's first game began: eliminated, cannot pick
    await expect(saveSurvivorPick(db, { poolId: pool.id, userId: "b", eventId: "g2", side: "home", now: during })).rejects.toMatchObject({ code: "closed" });
    const detail = (await getPoolDetail(db, pool.id, "a", during))!;
    expect(detail.survivor!.entrants.find((e) => e.userId === "b")).toMatchObject({ status: "eliminated", reason: "no_pick" });
    // a may still switch to another unstarted game, but not to the started one
    await expect(saveSurvivorPick(db, { poolId: pool.id, userId: "a", eventId: "g1", side: "home", now: during })).rejects.toMatchObject({ code: "locked" });
    await saveSurvivorPick(db, { poolId: pool.id, userId: "a", eventId: "g3", side: "home", now: during });
    // once the picked game starts, the pick is locked
    await expect(saveSurvivorPick(db, { poolId: pool.id, userId: "a", eventId: "g2", side: "away", now: D("2026-12-21T01:30:00Z") })).rejects.toBeInstanceOf(PoolError);
  });

  it("hides others' picks until their game starts", async () => {
    const pool = await survivorPool();
    await joinPool(db, pool.id, "a", NOW);
    await joinPool(db, pool.id, "b", NOW);
    await saveSurvivorPick(db, { poolId: pool.id, userId: "a", eventId: "g2", side: "home", now: NOW });
    const asB = (await getPoolDetail(db, pool.id, "b", NOW))!;
    expect(asB.picks).toHaveLength(1);
    expect(asB.picks[0]).toMatchObject({ userId: "a", hidden: true, team: null });
    expect(asB.survivor!.entrants.find((e) => e.userId === "a")!.history[0]!.team).toBeNull();
    expect(asB.survivor!.entrants.find((e) => e.userId === "a")!.usedTeams).toEqual([]);
    const asA = (await getPoolDetail(db, pool.id, "a", NOW))!;
    expect(asA.picks[0]).toMatchObject({ hidden: false, team: "g2-home" });
    const later = (await getPoolDetail(db, pool.id, "b", D("2026-12-20T18:30:00Z")))!;
    expect(later.picks[0]).toMatchObject({ hidden: false, team: "g2-home" });
  });

  it("grades via tick, eliminates losers, uses teams across rounds and crowns the last survivor", async () => {
    const pool = await survivorPool();
    for (const u of ["a", "b", "c"]) await joinPool(db, pool.id, u, NOW);
    await saveSurvivorPick(db, { poolId: pool.id, userId: "a", eventId: "g1", side: "home", now: NOW }); // g1 home wins
    await saveSurvivorPick(db, { poolId: pool.id, userId: "b", eventId: "g1", side: "away", now: NOW }); // loses
    await saveSurvivorPick(db, { poolId: pool.id, userId: "c", eventId: "g2", side: "home", now: NOW }); // ties
    await finish("g1", "NFL", T1, 24, 17);
    await finish("g2", "NFL", T2, 20, 20);
    await finish("g3", "NFL", T3, 10, 3);
    const t = D("2026-12-21T06:00:00Z"); // next NY week; round 1 fully final
    expect(await tickPools(db, t)).toBe(1); // a is the sole survivor
    const detail = (await getPoolDetail(db, pool.id, "a", t))!;
    expect(detail.survivor!.entrants.find((e) => e.userId === "b")).toMatchObject({ status: "eliminated", reason: "lost" });
    expect(detail.survivor!.entrants.find((e) => e.userId === "c")).toMatchObject({ status: "eliminated", reason: "tie" });
    expect(detail.survivor!.entrants.find((e) => e.userId === "a")!.status).toBe("winner");
  });

  it("finalizes when one survivor remains, writing ranks; tick is idempotent", async () => {
    const pool = await survivorPool();
    for (const u of ["a", "b", "c"]) await joinPool(db, pool.id, u, NOW);
    await saveSurvivorPick(db, { poolId: pool.id, userId: "a", eventId: "g1", side: "home", now: NOW });
    await saveSurvivorPick(db, { poolId: pool.id, userId: "b", eventId: "g1", side: "away", now: NOW });
    await saveSurvivorPick(db, { poolId: pool.id, userId: "c", eventId: "g1", side: "away", now: NOW });
    await finish("g1", "NFL", T1, 24, 17);
    await finish("g2", "NFL", T2, 20, 21);
    await finish("g3", "NFL", T3, 10, 3);
    const t = D("2026-12-21T06:00:00Z");
    expect(await tickPools(db, t)).toBe(1);
    expect(await tickPools(db, t)).toBe(0);
    const [p] = await db.select().from(schema.pools).where(eq(schema.pools.id, pool.id));
    expect(p!.status).toBe("final");
    const entries = await db.select().from(schema.poolEntries);
    const by = Object.fromEntries(entries.map((e) => [e.userId, e]));
    expect(by.a).toMatchObject({ won: true, finalRank: 1 });
    expect(by.b).toMatchObject({ won: false, finalRank: 2 });
    expect(by.c).toMatchObject({ won: false, finalRank: 2 });
    const grades = await db.select().from(schema.poolPicks);
    expect(grades.map((g) => g.result).sort()).toEqual(["lost", "lost", "won"]);
    await expect(saveSurvivorPick(db, { poolId: pool.id, userId: "a", eventId: "g4", side: "home", now: t })).rejects.toMatchObject({ code: "closed" });
  });

  it("a team cannot be reused in a later round", async () => {
    const pool = await survivorPool();
    await joinPool(db, pool.id, "a", NOW);
    await joinPool(db, pool.id, "b", NOW);
    await saveSurvivorPick(db, { poolId: pool.id, userId: "a", eventId: "g1", side: "home", now: NOW });
    await saveSurvivorPick(db, { poolId: pool.id, userId: "b", eventId: "g1", side: "home", now: NOW });
    await finish("g1", "NFL", T1, 24, 17);
    await finish("g2", "NFL", T2, 24, 17);
    await finish("g3", "NFL", T3, 24, 17);
    // add a round-2 game that features the same team as g1-home
    await upsertEventsWithMarkets(db, [
      { event: { id: "r2", league: "NFL", homeTeam: "g1-home", awayTeam: "x", startsAt: D("2026-12-28T18:00:00Z"), status: "scheduled", homeScore: null, awayScore: null }, markets: [] },
    ]);
    const t = D("2026-12-22T00:00:00Z");
    await expect(saveSurvivorPick(db, { poolId: pool.id, userId: "a", eventId: "r2", side: "home", now: t })).rejects.toThrow(/already used g1-home/);
    await saveSurvivorPick(db, { poolId: pool.id, userId: "a", eventId: "r2", side: "away", now: t });
    // round-1 games are not valid for round 2
    await expect(saveSurvivorPick(db, { poolId: pool.id, userId: "b", eventId: "g2", side: "home", now: t })).rejects.toBeInstanceOf(PoolError);
  });
});

describe("pick'em", () => {
  const N1 = "2026-12-17T00:00:00Z"; // NBA, NY day Dec 16
  const N2 = "2026-12-17T02:00:00Z"; // NBA, same NY day
  const N3 = "2026-12-18T00:00:00Z"; // NBA, NY day Dec 17
  const ROUND = "2026-12-16";
  async function nbaPool(confidence = false) {
    await upsertEventsWithMarkets(db, [game("n1", "NBA", N1), game("n2", "NBA", N2), game("n3", "NBA", N3)]);
    return createPool(db, { kind: "pickem", name: "NBA Pick'em", league: "NBA", createdBy: null, visibility: "public", startsAt: WEEK_START, endsAt: WEEK_END, confidence, systemKey: `nba-pickem:${confidence}`, now: NOW });
  }

  it("locks the spread line at pick time and keeps it when the side is unchanged", async () => {
    const pool = await nbaPool();
    await joinPool(db, pool.id, "a", NOW);
    await savePickemPicks(db, { poolId: pool.id, userId: "a", roundKey: ROUND, picks: [{ eventId: "n1", side: "home" }, { eventId: "n2", side: "away" }], now: NOW });
    // the book moves the line
    await db.update(schema.selections).set({ line: -6.5 }).where(eq(schema.selections.id, "s-n1-sp-h"));
    await savePickemPicks(db, { poolId: pool.id, userId: "a", roundKey: ROUND, picks: [{ eventId: "n1", side: "home" }, { eventId: "n2", side: "home" }], now: NOW });
    const picks = await db.select().from(schema.poolPicks);
    const by = Object.fromEntries(picks.map((p) => [p.eventId, p]));
    expect(by.n1).toMatchObject({ side: "home", line: -3.5, slotKey: "event:n1" }); // original line kept
    expect(by.n2).toMatchObject({ side: "home", line: -3.5 }); // new side: current line
    // switching side gets today's line
    await savePickemPicks(db, { poolId: pool.id, userId: "a", roundKey: ROUND, picks: [{ eventId: "n1", side: "away" }], now: NOW });
    const after = await db.select().from(schema.poolPicks);
    expect(after).toHaveLength(1); // n2 removed
    expect(after[0]).toMatchObject({ eventId: "n1", side: "away", line: 3.5 });
  });

  it("started games keep their pick; changes to them are ignored", async () => {
    const pool = await nbaPool();
    await joinPool(db, pool.id, "a", NOW);
    await savePickemPicks(db, { poolId: pool.id, userId: "a", roundKey: ROUND, picks: [{ eventId: "n1", side: "home" }, { eventId: "n2", side: "home" }], now: NOW });
    const later = D("2026-12-17T00:30:00Z"); // n1 started
    await savePickemPicks(db, { poolId: pool.id, userId: "a", roundKey: ROUND, picks: [{ eventId: "n1", side: "away" }, { eventId: "n2", side: "away" }], now: later });
    const picks = Object.fromEntries((await db.select().from(schema.poolPicks)).map((p) => [p.eventId, p]));
    expect(picks.n1!.side).toBe("home"); // locked
    expect(picks.n2!.side).toBe("away");
    // omitting a started game does not delete it
    await savePickemPicks(db, { poolId: pool.id, userId: "a", roundKey: ROUND, picks: [], now: later });
    expect(await db.select().from(schema.poolPicks)).toHaveLength(1);
  });

  it("rejects games outside the round and duplicates", async () => {
    const pool = await nbaPool();
    await joinPool(db, pool.id, "a", NOW);
    await expect(savePickemPicks(db, { poolId: pool.id, userId: "a", roundKey: ROUND, picks: [{ eventId: "n3", side: "home" }], now: NOW })).rejects.toMatchObject({ code: "invalid" });
    await expect(savePickemPicks(db, { poolId: pool.id, userId: "a", roundKey: ROUND, picks: [{ eventId: "n1", side: "home" }, { eventId: "n1", side: "away" }], now: NOW })).rejects.toMatchObject({ code: "invalid" });
    await expect(savePickemPicks(db, { poolId: pool.id, userId: "a", roundKey: "1999-01-01", picks: [], now: NOW })).rejects.toMatchObject({ code: "invalid" });
  });

  it("confidence mode requires unique points 1..N for the slate", async () => {
    const pool = await nbaPool(true);
    await joinPool(db, pool.id, "a", NOW);
    const save = (picks: { eventId: string; side: "home" | "away"; confidence?: number }[]) =>
      savePickemPicks(db, { poolId: pool.id, userId: "a", roundKey: ROUND, picks, now: NOW });
    await expect(save([{ eventId: "n1", side: "home" }])).rejects.toThrow(/confidence/i);
    await expect(save([{ eventId: "n1", side: "home", confidence: 1 }, { eventId: "n2", side: "home", confidence: 1 }])).rejects.toThrow(/once/);
    await expect(save([{ eventId: "n1", side: "home", confidence: 3 }])).rejects.toThrow(/1 to 2/); // slate has 2 games
    await save([{ eventId: "n1", side: "home", confidence: 2 }, { eventId: "n2", side: "away", confidence: 1 }]);
    expect((await db.select().from(schema.poolPicks)).map((p) => p.confidence).sort()).toEqual([1, 2]);
  });

  it("grades against the locked line, ranks per round and cumulative, and finalizes after the window", async () => {
    const pool = await nbaPool(true);
    for (const u of ["a", "b"]) await joinPool(db, pool.id, u, NOW);
    const pick = (userId: string, roundKey: string, picks: { eventId: string; side: "home" | "away"; confidence: number }[]) =>
      savePickemPicks(db, { poolId: pool.id, userId, roundKey, picks, now: NOW });
    await pick("a", ROUND, [{ eventId: "n1", side: "home", confidence: 2 }, { eventId: "n2", side: "home", confidence: 1 }]);
    await pick("b", ROUND, [{ eventId: "n1", side: "away", confidence: 1 }, { eventId: "n2", side: "away", confidence: 2 }]);
    await pick("a", "2026-12-17", [{ eventId: "n3", side: "away", confidence: 1 }]);
    await pick("b", "2026-12-17", [{ eventId: "n3", side: "home", confidence: 1 }]);
    await finish("n1", "NBA", N1, 110, 100); // home -3.5 wins; away +3.5 loses
    await finish("n2", "NBA", N2, 100, 101); // home -3.5 loses
    await finish("n3", "NBA", N3, 100, 99); // home -3.5 loses (by 1); away +3.5 wins
    // other events in the pool window must be final too
    for (const [id, st] of [["g1", T1], ["g2", T2], ["g3", T3], ["g4", W2]] as const) await upsertEventsWithMarkets(db, [{ event: { id, league: "NFL", homeTeam: `${id}-home`, awayTeam: `${id}-away`, startsAt: D(st), status: "final", homeScore: 1, awayScore: 0 }, markets: [] }]);
    const mid = D("2026-12-19T00:00:00Z");
    expect(await tickPools(db, mid)).toBe(0); // window not over
    let d = (await getPoolDetail(db, pool.id, "a", mid))!;
    expect(d.pickem!.overall.map((r) => [r.userId, r.score])).toEqual([["a", 3], ["b", 2]]);
    expect(d.pickem!.byRound[ROUND]!.map((r) => [r.userId, r.score])).toEqual([["a", 2], ["b", 2]]);
    expect(d.pickem!.byRound[ROUND]!.map((r) => r.rank)).toEqual([1, 1]);
    expect(await tickPools(db, WEEK_END)).toBe(1);
    d = (await getPoolDetail(db, pool.id, "a", WEEK_END))!;
    expect(d.pool.status).toBe("final");
    const entries = Object.fromEntries((await db.select().from(schema.poolEntries)).map((e) => [e.userId, e]));
    expect(entries.a).toMatchObject({ won: true, finalRank: 1, finalScore: 3 });
    expect(entries.b).toMatchObject({ won: false, finalRank: 2 });
  });
});

describe("prop pick'em", () => {
  const ROUND = "2026-12-14";
  // Each game exposes selections: s-<id>-<id>-ann-o etc.
  async function propPool() {
    return createPool(db, { kind: "prop_pickem", name: "Props", league: "NFL", createdBy: null, visibility: "public", startsAt: WEEK_START, endsAt: WEEK_END, systemKey: "props", now: NOW });
  }
  const selId = async (marketPlayer: string, event: string, side: "over" | "under") => {
    const rows = await db
      .select({ id: schema.selections.id })
      .from(schema.selections)
      .innerJoin(schema.markets, eq(schema.markets.id, schema.selections.marketId))
      .where(eq(schema.markets.eventId, event));
    return rows.map((r) => r.id).find((id) => id === `s-${event}-${marketPlayer}-${side === "over" ? "o" : "u"}`)!;
  };

  it("saves 2-6 picks, locks at the first game, and scores with the points table", async () => {
    const pool = await propPool();
    await joinPool(db, pool.id, "a", NOW);
    await joinPool(db, pool.id, "b", NOW);
    const ann1 = await selId("ann", "g2", "over");
    const bo1 = await selId("bo", "g2", "under");
    const ann2 = await selId("ann", "g3", "over");
    expect([ann1, bo1, ann2].every(Boolean)).toBe(true);
    await savePropPicks(db, { poolId: pool.id, userId: "a", roundKey: ROUND, selectionIds: [ann1, bo1, ann2], now: NOW });
    await savePropPicks(db, { poolId: pool.id, userId: "b", roundKey: ROUND, selectionIds: [ann1, bo1], now: NOW });
    const rows = await db.select().from(schema.poolPicks);
    expect(rows).toHaveLength(5);
    expect(rows.find((r) => r.userId === "a" && r.eventId === "g3")).toMatchObject({ marketType: "player_prop", side: "over", line: 24.5, propType: "points", playerName: "Ann" });
    // editing before kickoff is fine; too many / duplicate markets are not
    await savePropPicks(db, { poolId: pool.id, userId: "b", roundKey: ROUND, selectionIds: [ann1, bo1, ann2], now: NOW });
    await expect(savePropPicks(db, { poolId: pool.id, userId: "b", roundKey: ROUND, selectionIds: [ann1, await selId("ann", "g2", "under")], now: NOW })).rejects.toThrow(/one side/);
    await expect(savePropPicks(db, { poolId: pool.id, userId: "b", roundKey: ROUND, selectionIds: Array(7).fill(0).map((_, i) => `x${i}`), now: NOW })).rejects.toThrow(/at most 6/);
    await expect(savePropPicks(db, { poolId: pool.id, userId: "b", roundKey: ROUND, selectionIds: ["nope"], now: NOW })).rejects.toThrow(/no longer on the board/);
    // once the first game has started the entry is frozen
    const started = D("2026-12-20T18:05:00Z");
    await expect(savePropPicks(db, { poolId: pool.id, userId: "b", roundKey: ROUND, selectionIds: [ann1, bo1], now: started })).rejects.toMatchObject({ code: "locked" });
    await savePropPicks(db, { poolId: pool.id, userId: "b", roundKey: ROUND, selectionIds: [ann1, bo1, ann2], now: started }); // identical: no-op
    await addUser("c2");
    await joinPool(db, pool.id, "c2", NOW);
    await savePropPicks(db, { poolId: pool.id, userId: "c2", roundKey: ROUND, selectionIds: [ann1, bo1], now: NOW });
    // grade: Ann 30 (over 24.5 wins), Bo 10 (under 12.5 wins), Ann g3: 20 (over 24.5 loses)
    await finish("g2", "NFL", T2, 20, 10, [{ playerName: "Ann", team: "home", stats: { points: 30 } }, { playerName: "Bo", team: "away", stats: { points: 10 } }]);
    await finish("g3", "NFL", T3, 20, 10, [{ playerName: "Ann", team: "home", stats: { points: 20 } }, { playerName: "Bo", team: "away", stats: { points: 10 } }]);
    // Entries for a and b are both 3 picks with one loss -> 0; c2 has a clean 2-pick entry on g2.
    await finish("g1", "NFL", T1, 1, 0);
    await finish("g4", "NFL", W2, 1, 0);
    await db.update(schema.pools).set({ endsAt: D("2026-12-21T05:00:00Z") }).where(eq(schema.pools.id, pool.id));
    expect(await tickPools(db, D("2026-12-21T05:00:00Z"))).toBe(1);
    const e = Object.fromEntries((await db.select().from(schema.poolEntries)).map((x) => [x.userId, x]));
    expect(e.c2).toMatchObject({ won: true, finalRank: 1, finalScore: 3 });
    expect(e.a).toMatchObject({ won: false, finalScore: 0, finalRank: 2 });
  });
});

describe("lobby and ticking", () => {
  it("lists featured system pools, mine, and advances status over time", async () => {
    const future = await createPool(db, { kind: "pickem", name: "Soon", league: "NBA", createdBy: null, visibility: "public", startsAt: D("2026-12-18T05:00:00Z"), endsAt: WEEK_END, systemKey: "soon", now: NOW });
    expect(future.status).toBe("open");
    await joinPool(db, future.id, "a", NOW);
    const lobby = await listPoolLobby(db, "a");
    expect(lobby.featured.map((f) => f.pool.id)).toEqual([future.id]);
    expect(lobby.featured[0]).toMatchObject({ entrants: 1, entered: true });
    expect(lobby.mine).toHaveLength(1);
    expect((await listPoolLobby(db, null)).mine).toEqual([]);
    await tickPools(db, D("2026-12-18T06:00:00Z"));
    const [p] = await db.select().from(schema.pools).where(eq(schema.pools.id, future.id));
    expect(p!.status).toBe("live");
  });
});
