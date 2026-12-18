import { createTestDb } from "@alg/db/testing";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  PlayLimitError,
  acceptDuel,
  createContest,
  createDuel,
  createPool,
  getActivitySeconds,
  getPlaySettings,
  getPlayWeekSummary,
  getWalletForDay,
  joinContest,
  joinPool,
  listFuturesMarkets,
  listUpcomingEvents,
  recordActivityPing,
  saveSurvivorPick,
  schema,
  shouldShowRealityCheck,
  upsertEventsWithMarkets,
  type Db,
} from "@alg/db";
import { SimulatedOddsProvider } from "@alg/odds";
import { dayIdFor, seasonIdFor, type MarketType } from "@alg/core";
import { closeBetForUser, placeFutureForUser, placeLiveBetForUser, placeRoundRobinForUser, placeSgpForUser, placeTeaserForUser } from "./bet-services";
import { dismissRealityCheckForUser, saveLimitsForUser, takeBreakForUser } from "./health-services";
import { placeBetForUser, syncOdds } from "./services";
import { syncFutures } from "./futures-services";

const NOW = new Date("2026-12-16T12:00:00Z");
const MIN = 60_000;
const HOUR = 3_600_000;
const provider = new SimulatedOddsProvider({ seed: "health" });
let db: Db;

const addUser = (id: string) => db.insert(schema.user).values({ id, name: id, email: `${id}@example.com`, displayName: id, ageAttestedAt: NOW });

type Ev = Awaited<ReturnType<typeof listUpcomingEvents>>[number];
function pick(ev: Ev, type: MarketType, side: string) {
  const m = ev.markets.find((x) => x.type === type)!;
  const s = m.selections.find((x) => x.side === side)!;
  return { selectionId: s.id, eventId: ev.id, americanOdds: s.americanOdds, line: s.line };
}
const upcoming = async (league: "NBA" | "NFL" = "NBA") => (await listUpcomingEvents(db, { now: NOW, limit: 200 })).filter((e) => e.league === league);

beforeEach(async () => {
  db = await createTestDb();
  await addUser("alice");
  await addUser("bob");
  await syncOdds(db, provider, NOW);
  await syncFutures(db, provider, NOW);
});

const openBets = async (userId = "alice") => (await db.select().from(schema.bets).where(eq(schema.bets.userId, userId))).length;

describe("break refuses every placement path (server-side)", () => {
  it("season single, parlay, SGP, teaser, round robin, futures, live, tail-style and contest bets; browsing and closing still work", async () => {
    const evs = await upcoming();
    const [a, b, c] = evs;
    // an open bet placed before the break, to close during it
    const before = await placeBetForUser(db, "alice", { stake: 100, legs: [pick(a!, "moneyline", "home")] }, NOW);
    expect(before.ok).toBe(true);
    const t = await createContest(db, { kind: "tournament", name: "T", createdBy: null, visibility: "public", startsAt: new Date(NOW.getTime() + HOUR), endsAt: new Date(NOW.getTime() + 20 * HOUR), now: NOW });
    await joinContest(db, t.id, "alice", NOW);

    const res = await takeBreakForUser(db, "alice", "24h", NOW);
    expect(res.ok).toBe(true);
    const count = await openBets();

    const refused = (r: { ok: boolean; code?: string; message?: string }) => {
      expect(r.ok).toBe(false);
      if (!r.ok) {
        expect(r.code).toBe("on_break");
        expect(r.message).toMatch(/break/i);
      }
    };
    refused(await placeBetForUser(db, "alice", { stake: 100, legs: [pick(b!, "moneyline", "home")] }, NOW));
    refused(await placeBetForUser(db, "alice", { stake: 100, legs: [pick(b!, "moneyline", "home"), pick(c!, "moneyline", "away")] }, NOW));
    refused(await placeBetForUser(db, "alice", { stake: 100, legs: [pick(b!, "moneyline", "home")] }, NOW, t.id));
    refused(await placeSgpForUser(db, "alice", { stake: 100, legs: [pick(b!, "total", "over"), pick(b!, "moneyline", "home")] }, NOW));
    refused(await placeTeaserForUser(db, "alice", { stake: 100, legs: [pick(b!, "spread", "home"), pick(c!, "spread", "away")] }, NOW));
    refused(
      await placeRoundRobinForUser(db, "alice", { stakePerBet: 10, legsPerParlay: 2, legs: [pick(a!, "moneyline", "home"), pick(b!, "moneyline", "home"), pick(c!, "moneyline", "home")] }, NOW),
    );
    const fm = (await listFuturesMarkets(db, { statuses: ["open"] }))[0]!;
    const sel = fm.selections[0]!;
    refused(await placeFutureForUser(db, "alice", { selectionId: sel.id, americanOdds: sel.americanOdds, stake: 100 }, NOW));
    refused(await placeLiveBetForUser(db, provider, "alice", { stake: 100, legs: [pick(b!, "moneyline", "home")], quotedAt: NOW.getTime() }, NOW));
    expect(await openBets()).toBe(count);

    // a different player is unaffected
    expect((await placeBetForUser(db, "bob", { stake: 100, legs: [pick(b!, "moneyline", "home")] }, NOW)).ok).toBe(true);

    // closing is allowed (not a placement); browsing is just reads
    const closed = await closeBetForUser(db, provider, "alice", { betId: (before as { betId: string }).betId }, NOW);
    expect(closed.ok || closed.code !== undefined).toBe(true);
    expect(!closed.ok && /break/i.test(closed.message)).toBe(false);
  });

  it("the break ends on time", async () => {
    const [a] = await upcoming();
    await takeBreakForUser(db, "alice", "24h", NOW);
    const later = new Date(NOW.getTime() + 24 * HOUR + MIN);
    // the same call after the break is no longer refused on break grounds
    const r = await placeBetForUser(db, "alice", { stake: 100, legs: [pick(a!, "moneyline", "home")] }, later);
    expect(!r.ok && r.code === "on_break").toBe(false);
  });

  it("cannot be shortened, can be extended", async () => {
    expect((await takeBreakForUser(db, "alice", "7d", NOW)).ok).toBe(true);
    const until = (await getPlaySettings(db, "alice")).breakUntil!;
    const shorter = await takeBreakForUser(db, "alice", "24h", new Date(NOW.getTime() + HOUR));
    expect(shorter.ok).toBe(false);
    expect((await getPlaySettings(db, "alice")).breakUntil).toEqual(until);
    expect((await takeBreakForUser(db, "alice", "30d", new Date(NOW.getTime() + HOUR))).ok).toBe(true);
    expect((await getPlaySettings(db, "alice")).breakUntil!.getTime()).toBeGreaterThan(until.getTime());
    // saving limits never touches the break
    await saveLimitsForUser(db, "alice", { dailyBetLimit: null, reminderMinutes: null }, NOW);
    expect((await getPlaySettings(db, "alice")).breakUntil!.getTime()).toBeGreaterThan(until.getTime());
  });
});

describe("daily bet limit", () => {
  it("counts every placement path (a round robin is one) and refuses once reached", async () => {
    const [a, b, c] = await upcoming();
    expect((await saveLimitsForUser(db, "alice", { dailyBetLimit: 3, reminderMinutes: null }, NOW)).ok).toBe(true);
    expect((await placeBetForUser(db, "alice", { stake: 10, legs: [pick(a!, "moneyline", "home")] }, NOW)).ok).toBe(true);
    const rr = await placeRoundRobinForUser(db, "alice", { stakePerBet: 10, legsPerParlay: 2, legs: [pick(a!, "total", "over"), pick(b!, "moneyline", "home"), pick(c!, "moneyline", "home")] }, NOW);
    expect(rr.ok).toBe(true); // 3 parlays, one placement
    expect(await openBets()).toBe(4);
    expect((await placeSgpForUser(db, "alice", { stake: 10, legs: [pick(b!, "total", "over"), pick(b!, "spread", "home")] }, NOW)).ok).toBe(true);
    const refused = await placeBetForUser(db, "alice", { stake: 10, legs: [pick(c!, "moneyline", "away")] }, NOW);
    expect(!refused.ok && refused.code).toBe("daily_limit");
    const refusedTeaser = await placeTeaserForUser(db, "alice", { stake: 10, legs: [pick(a!, "spread", "home"), pick(b!, "spread", "away")] }, NOW);
    expect(!refusedTeaser.ok && refusedTeaser.code).toBe("daily_limit");
    // next New York day the count starts over
    const tomorrow = new Date(NOW.getTime() + 24 * HOUR);
    const next = await placeBetForUser(db, "alice", { stake: 10, legs: [pick(a!, "moneyline", "home")] }, tomorrow);
    expect(!next.ok && next.code === "daily_limit").toBe(false);
  });

  it("rejects out-of-range values", async () => {
    expect((await saveLimitsForUser(db, "alice", { dailyBetLimit: 0, reminderMinutes: null }, NOW)).ok).toBe(false);
    expect((await saveLimitsForUser(db, "alice", { dailyBetLimit: null, reminderMinutes: 5 }, NOW)).ok).toBe(false);
    expect((await getPlaySettings(db, "alice")).dailyBetLimit).toBeNull();
  });
});

describe("contest entry and pool picks respect a break", () => {
  it("refuses tournament join, duel create/accept, pool join and pool picks; allows them again after", async () => {
    const t = await createContest(db, { kind: "tournament", name: "T", createdBy: null, visibility: "public", startsAt: new Date(NOW.getTime() + HOUR), endsAt: new Date(NOW.getTime() + 20 * HOUR), now: NOW });
    const duel = await createDuel(db, { challengerId: "bob", opponentId: null, name: "d", startsAt: new Date(NOW.getTime() + 48 * HOUR), endsAt: new Date(NOW.getTime() + 60 * HOUR), now: NOW });
    await upsertEventsWithMarkets(db, [
      { event: { id: "pg1", league: "NFL", homeTeam: "H1", awayTeam: "A1", startsAt: new Date("2026-12-18T01:15:00Z"), status: "scheduled", homeScore: null, awayScore: null }, markets: [] },
    ]);
    const pool = await createPool(db, {
      kind: "survivor", name: "NFL Survivor", league: "NFL", createdBy: null, visibility: "public",
      startsAt: new Date("2026-12-14T05:00:00Z"), endsAt: new Date("2027-01-01T05:00:00Z"), systemKey: "nfl-survivor:2026-12", now: NOW,
    });
    await joinPool(db, pool.id, "alice", NOW); // entered before the break
    await takeBreakForUser(db, "alice", "24h", NOW);

    await expect(joinContest(db, t.id, "alice", NOW)).rejects.toBeInstanceOf(PlayLimitError);
    await expect(createDuel(db, { challengerId: "alice", opponentId: null, name: "x", startsAt: new Date(NOW.getTime() + 2 * HOUR), endsAt: new Date(NOW.getTime() + 20 * HOUR), now: NOW })).rejects.toBeInstanceOf(PlayLimitError);
    await expect(acceptDuel(db, duel.id, "alice", NOW)).rejects.toBeInstanceOf(PlayLimitError);
    await expect(joinPool(db, (await createPool(db, { kind: "survivor", name: "S2", league: "NFL", createdBy: null, visibility: "public", startsAt: new Date("2026-12-14T05:00:00Z"), endsAt: new Date("2027-01-01T05:00:00Z"), systemKey: "other", now: NOW })).id, "alice", NOW)).rejects.toBeInstanceOf(PlayLimitError);
    await expect(saveSurvivorPick(db, { poolId: pool.id, userId: "alice", eventId: "pg1", side: "home", now: NOW })).rejects.toBeInstanceOf(PlayLimitError);
    expect((await db.select().from(schema.poolPicks)).length).toBe(0);
    expect((await db.select().from(schema.contestEntries).where(eq(schema.contestEntries.userId, "alice"))).length).toBe(0);

    // after the break the same pick goes through
    const after = new Date(NOW.getTime() + 25 * HOUR);
    await expect(saveSurvivorPick(db, { poolId: pool.id, userId: "alice", eventId: "pg1", side: "home", now: after })).resolves.toBeUndefined();
    await expect(acceptDuel(db, duel.id, "alice", after)).resolves.toBeDefined();
  });
});

describe("activity pings", () => {
  const at = (s: number) => new Date(NOW.getTime() + s * 1000);
  const day = dayIdFor(NOW);

  it("throttles to one counted ping a minute and credits steady use", async () => {
    expect(await recordActivityPing(db, "alice", at(0))).toBe(true);
    expect(await getActivitySeconds(db, "alice", day)).toBe(60);
    expect(await recordActivityPing(db, "alice", at(5))).toBe(false);
    expect(await recordActivityPing(db, "alice", at(40))).toBe(false);
    expect(await getActivitySeconds(db, "alice", day)).toBe(60);
    expect(await recordActivityPing(db, "alice", at(60))).toBe(true);
    expect(await recordActivityPing(db, "alice", at(120))).toBe(true);
    expect(await getActivitySeconds(db, "alice", day)).toBe(180);
    // a long idle gap starts a new visit instead of crediting the gap
    expect(await recordActivityPing(db, "alice", at(120 + 3600))).toBe(true);
    expect(await getActivitySeconds(db, "alice", day)).toBe(240);
    const rows = await db.select().from(schema.userActivityDays).where(eq(schema.userActivityDays.userId, "alice"));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.firstSeenAt).toEqual(at(0));
    expect(rows[0]!.lastSeenAt).toEqual(at(3720));
  });

  it("keeps a row per New York day and sums the week", async () => {
    await recordActivityPing(db, "alice", at(0));
    await recordActivityPing(db, "alice", new Date(NOW.getTime() + 24 * HOUR));
    const wk = await getPlayWeekSummary(db, "alice", new Date(NOW.getTime() + 24 * HOUR));
    expect(wk.daysActive).toBe(2);
    expect(wk.activeSeconds).toBe(120);
    expect(wk.todaySeconds).toBe(60);
  });
});

describe("reality check", () => {
  /** A settled season bet: stake `stake`, paid `payout`, settled at `settledAt`. */
  async function settled(userId: string, stake: number, payout: number, settledAt: Date) {
    const w = await getWalletForDay(db, userId, seasonIdFor(NOW), dayIdFor(NOW));
    await db.insert(schema.bets).values({
      userId, walletId: w.id, seasonId: seasonIdFor(NOW), stake, potentialPayout: stake * 2, status: payout > 0 ? "won" : "lost", payout, placedAt: new Date(settledAt.getTime() - HOUR), settledAt,
    });
  }

  it("triggers at a net loss of 50% of the starting bankroll today, once", async () => {
    await settled("alice", 3000, 0, NOW);
    expect(await shouldShowRealityCheck(db, "alice", NOW)).toBe(false); // 3,000 down
    await settled("alice", 2000, 0, NOW);
    expect(await shouldShowRealityCheck(db, "alice", NOW)).toBe(true); // 5,000 down
    await dismissRealityCheckForUser(db, "alice", NOW);
    expect(await shouldShowRealityCheck(db, "alice", NOW)).toBe(false);
    const wk = await getPlayWeekSummary(db, "alice", NOW);
    expect(wk.net).toBe(-5000);
    expect(wk.betsPlaced).toBe(2);
    expect(wk.coinsStaked).toBe(5000);
  });

  it("nets wins against losses, ignores yesterday, contest bets and other players", async () => {
    await settled("alice", 6000, 0, NOW);
    await settled("alice", 2000, 5000, NOW); // +3,000 -> net -3,000
    expect(await shouldShowRealityCheck(db, "alice", NOW)).toBe(false);
    await settled("bob", 6000, 0, NOW);
    await settled("alice", 9000, 0, new Date(NOW.getTime() - 24 * HOUR)); // yesterday
    expect(await shouldShowRealityCheck(db, "alice", NOW)).toBe(false);
    expect(await shouldShowRealityCheck(db, "bob", NOW)).toBe(true);
  });
});
