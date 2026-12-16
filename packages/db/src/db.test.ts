import { SEASON_GRANT } from "@alg/core";
import type { Market, SportEvent } from "@alg/core";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  InsufficientBalanceError,
  RebuyNotAllowedError,
  checkLedgerIntegrity,
  createDb,
  getLeaderboardRows,
  getOrCreateWallet,
  getSelectionsWithContext,
  getWalletWithOpenStakes,
  listBetsForUser,
  listOpenBetsForEvents,
  listOpenBetsWithLegs,
  listUpcomingEvents,
  migrate,
  placeBet,
  rebuy,
  schema,
  settleBet,
  upsertEventsWithMarkets,
  type Db,
} from "./index";

const SEASON = "2026-12";
let db: Db;

async function addUser(id: string) {
  await db.insert(schema.user).values({
    id,
    name: id,
    email: `${id}@x.test`,
    displayName: `Player ${id}`,
  });
}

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
  {
    id: "m2",
    eventId: "ev1",
    type: "spread",
    status: "open",
    selections: [{ id: "s3", marketId: "m2", side: "home", americanOdds: -110, line: -3.5 }],
  },
];

const leg = (selectionId = "s1") => ({
  selectionId,
  eventId: "ev1",
  marketType: "moneyline" as const,
  side: "home" as const,
  americanOdds: -150,
  line: null,
  impliedProbNoVig: 0.57,
});

const place = (userId: string, stake: number) =>
  placeBet(db, { userId, seasonId: SEASON, stake, potentialPayout: stake * 2, legs: [leg()] });

beforeEach(async () => {
  db = createDb("pglite:memory");
  await migrate(db);
  await addUser("u1");
  await upsertEventsWithMarkets(db, [{ event, markets }]);
});

describe("wallets", () => {
  it("creates once, idempotently, even concurrently", async () => {
    const [a, b, c] = await Promise.all([
      getOrCreateWallet(db, "u1", SEASON),
      getOrCreateWallet(db, "u1", SEASON),
      getOrCreateWallet(db, "u1", SEASON),
    ]);
    expect(a.balance).toBe(SEASON_GRANT);
    expect(new Set([a.id, b.id, c.id]).size).toBe(1);
    const ledger = await db.select().from(schema.ledgerEntries);
    expect(ledger).toHaveLength(1);
    expect(ledger[0]).toMatchObject({ kind: "season_grant", amount: SEASON_GRANT });
  });
});

describe("placeBet", () => {
  it("debits wallet and writes ledger + legs", async () => {
    const bet = await place("u1", 500);
    expect(bet.legs).toHaveLength(1);
    const w = await getWalletWithOpenStakes(db, "u1", SEASON);
    expect(w?.balance).toBe(SEASON_GRANT - 500);
    expect(w?.openStakes).toBe(500);
    const stakes = await db.select().from(schema.ledgerEntries).where(eq(schema.ledgerEntries.kind, "bet_stake"));
    expect(stakes).toMatchObject([{ amount: -500, betId: bet.id }]);
    expect(await checkLedgerIntegrity(db, w!.id)).toBe(true);
  });

  it("rejects insufficient balance and writes nothing", async () => {
    await expect(place("u1", SEASON_GRANT + 1)).rejects.toBeInstanceOf(InsufficientBalanceError);
    expect(await db.select().from(schema.bets)).toHaveLength(0);
    expect(await db.select().from(schema.betLegs)).toHaveLength(0);
    const w = await getWalletWithOpenStakes(db, "u1", SEASON);
    expect(w?.balance).toBe(SEASON_GRANT);
    expect(await db.select().from(schema.ledgerEntries)).toHaveLength(1);
  });

  it("concurrent bets cannot overspend", async () => {
    const results = await Promise.allSettled([place("u1", 6000), place("u1", 6000)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });
});

describe("settleBet", () => {
  it("is idempotent: credits once", async () => {
    const bet = await place("u1", 100);
    const input = {
      betId: bet.id,
      legResults: [{ legId: bet.legs[0]!.id, result: "won" as const }],
      status: "won" as const,
      payout: 167,
    };
    expect(await settleBet(db, input)).toBe(true);
    expect(await settleBet(db, input)).toBe(false);
    const w = await getWalletWithOpenStakes(db, "u1", SEASON);
    expect(w?.balance).toBe(SEASON_GRANT - 100 + 167);
    const payouts = await db.select().from(schema.ledgerEntries).where(eq(schema.ledgerEntries.kind, "bet_payout"));
    expect(payouts).toHaveLength(1);
    const [l] = await db.select().from(schema.betLegs);
    expect(l?.result).toBe("won");
    expect(await checkLedgerIntegrity(db, w!.id)).toBe(true);
  });

  it("refunds on push", async () => {
    const bet = await place("u1", 100);
    await settleBet(db, { betId: bet.id, legResults: [{ legId: bet.legs[0]!.id, result: "push" }], status: "push", payout: 100 });
    const w = await getWalletWithOpenStakes(db, "u1", SEASON);
    expect(w?.balance).toBe(SEASON_GRANT);
    const refunds = await db.select().from(schema.ledgerEntries).where(eq(schema.ledgerEntries.kind, "bet_refund"));
    expect(refunds).toHaveLength(1);
  });

  it("lost bet pays nothing", async () => {
    const bet = await place("u1", 100);
    await settleBet(db, { betId: bet.id, legResults: [], status: "lost", payout: 0 });
    expect((await getWalletWithOpenStakes(db, "u1", SEASON))?.balance).toBe(SEASON_GRANT - 100);
    expect(await listOpenBetsWithLegs(db)).toHaveLength(0);
  });
});

describe("rebuy", () => {
  it("is guarded by balance + open stakes < threshold", async () => {
    const w = await getOrCreateWallet(db, "u1", SEASON);
    await expect(rebuy(db, w.id)).rejects.toBeInstanceOf(RebuyNotAllowedError);

    // lose almost everything, with a lingering open stake keeping us ineligible
    const big = await place("u1", 1000);
    await db.update(schema.wallets).set({ balance: 50 }).where(eq(schema.wallets.id, w.id));
    await expect(rebuy(db, w.id)).rejects.toBeInstanceOf(RebuyNotAllowedError); // 50 + 1000

    await settleBet(db, { betId: big.id, legResults: [], status: "lost", payout: 0 });
    const after = await rebuy(db, w.id);
    expect(after.balance).toBe(SEASON_GRANT);
    expect(after.rebuys).toBe(1);
    const entries = await db.select().from(schema.ledgerEntries).where(eq(schema.ledgerEntries.kind, "rebuy"));
    expect(entries[0]?.amount).toBe(SEASON_GRANT - 50);
  });
});

describe("events & queries", () => {
  it("upserts odds on conflict and lists upcoming", async () => {
    await upsertEventsWithMarkets(db, [
      {
        event: { ...event, status: "live" },
        markets: [{ ...markets[0]!, selections: [{ ...markets[0]!.selections[0]!, americanOdds: -200 }, markets[0]!.selections[1]!] }],
      },
    ]);
    const [ctx] = await getSelectionsWithContext(db, ["s1", "s3"]).then((r) => r.filter((x) => x.selection.id === "s1"));
    expect(ctx?.selection.americanOdds).toBe(-200);
    expect(ctx?.event.status).toBe("live");
    const sp = (await getSelectionsWithContext(db, ["s3"]))[0];
    expect(sp?.selection.line).toBe(-3.5);

    await upsertEventsWithMarkets(db, [{ event, markets }]);
    const up = await listUpcomingEvents(db, { now: new Date("2026-12-31T00:00:00Z"), limit: 10 });
    expect(up).toHaveLength(1);
    expect(up[0]?.markets).toHaveLength(2);
    expect(up[0]?.markets.find((m) => m.id === "m1")?.selections).toHaveLength(2);
    expect(await listUpcomingEvents(db, { now: new Date("2027-02-01T00:00:00Z"), limit: 10 })).toHaveLength(0);
  });

  it("lists bets for user and open bets for events", async () => {
    await place("u1", 100);
    expect(await listBetsForUser(db, "u1", SEASON)).toHaveLength(1);
    expect((await listBetsForUser(db, "u1", SEASON))[0]?.legs).toHaveLength(1);
    expect(await listOpenBetsForEvents(db, ["ev1"])).toHaveLength(1);
    expect(await listOpenBetsForEvents(db, ["nope"])).toHaveLength(0);
  });
});

describe("leaderboard", () => {
  it("aggregates per user", async () => {
    await addUser("u2");
    await place("u1", 100);
    const b2 = await place("u1", 200);
    await settleBet(db, { betId: b2.id, legResults: [], status: "lost", payout: 0 });
    const w2 = await getOrCreateWallet(db, "u2", SEASON);
    const rows = await getLeaderboardRows(db, SEASON);
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.userId === "u1")).toEqual({
      userId: "u1",
      displayName: "Player u1",
      balance: SEASON_GRANT - 300,
      openStakes: 100,
      rebuys: 0,
      settledBets: 1,
    });
    expect(rows.find((r) => r.userId === "u2")).toMatchObject({ balance: w2.balance, openStakes: 0, settledBets: 0 });
    expect(await getLeaderboardRows(db, "1999-01")).toEqual([]);
  });
});

describe("ledger integrity", () => {
  it("holds after a sequence of ops", async () => {
    const w = await getOrCreateWallet(db, "u1", SEASON);
    const a = await place("u1", 1000);
    const b = await place("u1", 1000);
    const c = await place("u1", 1000);
    await settleBet(db, { betId: a.id, legResults: [], status: "won", payout: 1700 });
    await settleBet(db, { betId: b.id, legResults: [], status: "void", payout: 1000 });
    await settleBet(db, { betId: c.id, legResults: [], status: "lost", payout: 0 });
    await db.update(schema.wallets).set({ balance: 40 }).where(eq(schema.wallets.id, w.id));
    await db.insert(schema.ledgerEntries).values({ walletId: w.id, kind: "bet_stake", amount: 40 - (SEASON_GRANT - 3000 + 1700 + 1000), betId: null });
    await rebuy(db, w.id);
    expect(await checkLedgerIntegrity(db, w.id)).toBe(true);
  });

  it("detects drift", async () => {
    const w = await getOrCreateWallet(db, "u1", SEASON);
    await db.update(schema.wallets).set({ balance: 5 }).where(eq(schema.wallets.id, w.id));
    expect(await checkLedgerIntegrity(db, w.id)).toBe(false);
  });
});
