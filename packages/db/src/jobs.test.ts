// Multi-instance safety: migration locking, the job lease, and idempotent settlement under concurrency.
import { createTestDb } from "./testing";
import { SEASON_START_BANKROLL, type FuturesMarketSnapshot, type Market, type SportEvent } from "@alg/core";
import { eq } from "drizzle-orm";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { beforeEach, describe, expect, it } from "vitest";
import {
  MIGRATIONS_FOLDER,
  checkLedgerIntegrity,
  getJobLastSync,
  getWalletWithOpenStakes,
  looksPooled,
  migrate,
  placeBet,
  placeFutureBet,
  postgresOptions,
  releaseJobLease,
  schema,
  setJobLastSync,
  settleBet,
  settleFuturesMarket,
  tryAcquireJobLease,
  upsertEventsWithMarkets,
  upsertFuturesMarkets,
  type Db,
} from "./index";

const SEASON = "2026-12";
const DAY1 = "2026-12-01";
let db: Db;

beforeEach(async () => {
  db = await createTestDb();
  await db.insert(schema.user).values({ id: "u1", name: "u1", email: "u1@x.test", displayName: "Player u1" });
});

describe("migrate", () => {
  it("applies every migration once and is a no-op afterwards", async () => {
    const fresh = await createTestDb({ empty: true });
    const total = readMigrationFiles({ migrationsFolder: MIGRATIONS_FOLDER }).length;
    expect(await migrate(fresh)).toBe(total);
    expect(await migrate(fresh)).toBe(0);
    const rows = await fresh.execute(`select count(*)::int as n from "drizzle"."__drizzle_migrations"`);
    // postgres-js returns an array of rows; PGlite returns { rows }.
    const list = Array.isArray(rows) ? (rows as { n: number }[]) : (rows as unknown as { rows: { n: number }[] }).rows;
    expect(list[0]!.n).toBe(total);
  });

  it("concurrent callers apply each migration exactly once", async () => {
    const fresh = await createTestDb({ empty: true });
    const total = readMigrationFiles({ migrationsFolder: MIGRATIONS_FOLDER }).length;
    const applied = await Promise.all([migrate(fresh), migrate(fresh), migrate(fresh)]);
    expect(applied.reduce((a, b) => a + b, 0)).toBe(total);
  });
});

describe("postgres client options", () => {
  it("detects pooled URLs", () => {
    expect(looksPooled("postgres://u:p@ep-cool-123-pooler.us-east-2.aws.neon.tech/db?sslmode=require")).toBe(true);
    expect(looksPooled("postgres://u:p@db.internal:6432/db")).toBe(true);
    expect(looksPooled("postgres://u:p@ep-cool-123.us-east-2.aws.neon.tech/db")).toBe(false);
    expect(looksPooled("not a url")).toBe(false);
  });

  it("turns prepared statements off behind a pooler, with env overrides", () => {
    const pooled = "postgres://u:p@ep-x-pooler.neon.tech/db";
    const direct = "postgres://u:p@ep-x.neon.tech/db";
    expect(postgresOptions(pooled, {})).toMatchObject({ max: 5, prepare: false });
    expect(postgresOptions(direct, {})).toMatchObject({ max: 5, prepare: true });
    expect(postgresOptions(direct, { DB_PREPARE: "0", DB_POOL_MAX: "2" })).toMatchObject({ max: 2, prepare: false });
    expect(postgresOptions(pooled, { DB_PREPARE: "1" }).prepare).toBe(true);
    expect(postgresOptions(direct, { DB_POOL_MAX: "zero" }).max).toBe(5);
  });
});

describe("job lease", () => {
  it("only one holder at a time; released leases can be retaken", async () => {
    expect(await tryAcquireJobLease(db, "tick", "a", 60_000)).toBe(true);
    expect(await tryAcquireJobLease(db, "tick", "b", 60_000)).toBe(false);
    expect(await tryAcquireJobLease(db, "other-job", "b", 60_000)).toBe(true);
    await releaseJobLease(db, "tick", "b"); // not the holder: no-op
    expect(await tryAcquireJobLease(db, "tick", "c", 60_000)).toBe(false);
    await releaseJobLease(db, "tick", "a");
    expect(await tryAcquireJobLease(db, "tick", "c", 60_000)).toBe(true);
  });

  it("an expired lease (holder died) can be taken over", async () => {
    expect(await tryAcquireJobLease(db, "tick", "a", 1)).toBe(true);
    await new Promise((r) => setTimeout(r, 20));
    expect(await tryAcquireJobLease(db, "tick", "b", 60_000)).toBe(true);
    await releaseJobLease(db, "tick", "a"); // the old holder finishing late must not free b's lease
    expect(await tryAcquireJobLease(db, "tick", "c", 60_000)).toBe(false);
  });

  it("racing acquirers: exactly one wins", async () => {
    const wins = await Promise.all(["a", "b", "c", "d"].map((h) => tryAcquireJobLease(db, "tick", h, 60_000)));
    expect(wins.filter(Boolean)).toHaveLength(1);
  });

  it("records the last sync time independently of the lease", async () => {
    expect(await getJobLastSync(db, "tick")).toBeNull();
    const at = new Date("2026-12-17T00:00:00Z");
    await setJobLastSync(db, "tick", at);
    expect((await getJobLastSync(db, "tick"))?.toISOString()).toBe(at.toISOString());
    expect(await tryAcquireJobLease(db, "tick", "a", 60_000)).toBe(true);
    expect((await getJobLastSync(db, "tick"))?.toISOString()).toBe(at.toISOString());
  });
});

describe("settlement under concurrency", () => {
  const event: SportEvent = {
    id: "ev1",
    league: "NFL",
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

  it("two settlers racing on one bet credit the wallet once", async () => {
    await upsertEventsWithMarkets(db, [{ event, markets }]);
    const bet = await placeBet(db, {
      userId: "u1",
      seasonId: SEASON,
      dayId: DAY1,
      stake: 100,
      potentialPayout: 166,
      legs: [{ selectionId: "s1", eventId: "ev1", marketType: "moneyline", side: "home", americanOdds: -150, line: null, impliedProbNoVig: 0.57 }],
    });
    const input = { betId: bet.id, legResults: [{ legId: bet.legs[0]!.id, result: "won" as const }], status: "won" as const, payout: 166 };
    const results = await Promise.all([settleBet(db, input), settleBet(db, input), settleBet(db, input)]);
    expect(results.filter(Boolean)).toHaveLength(1);
    const w = await getWalletWithOpenStakes(db, "u1", SEASON);
    expect(w?.balance).toBe(SEASON_START_BANKROLL - 100 + 166);
    expect(await checkLedgerIntegrity(db, w!.id)).toBe(true);
  });

  it("a futures market settles (and pays) once, even when racing", async () => {
    const snap: FuturesMarketSnapshot = {
      id: "fut-nfl-2026-12",
      league: "NFL",
      periodKey: SEASON,
      title: "NFL most wins",
      selections: [
        { id: "fs-a", team: "A", americanOdds: 300 },
        { id: "fs-b", team: "B", americanOdds: 200 },
      ],
    };
    const now = new Date("2026-12-02T00:00:00Z");
    // Two instances' first sync racing to insert the same market must not error.
    await Promise.all([upsertFuturesMarkets(db, [snap], now), upsertFuturesMarkets(db, [snap], now)]);
    const bet = await placeFutureBet(db, { userId: "u1", seasonId: SEASON, dayId: DAY1, selectionId: "fs-a", stake: 100, potentialPayout: 400 });
    const after = new Date("2027-01-02T00:00:00Z");
    const [x, y] = await Promise.all([settleFuturesMarket(db, snap.id, "A", after), settleFuturesMarket(db, snap.id, "A", after)]);
    expect(x.length + y.length).toBe(1);
    expect(await settleFuturesMarket(db, snap.id, "A", after)).toEqual([]);
    const [row] = await db.select().from(schema.bets).where(eq(schema.bets.id, bet.id));
    expect(row?.status).toBe("won");
    const w = await getWalletWithOpenStakes(db, "u1", SEASON);
    expect(w?.balance).toBe(SEASON_START_BANKROLL - 100 + 400);
    expect(await checkLedgerIntegrity(db, w!.id)).toBe(true);
  });
});
