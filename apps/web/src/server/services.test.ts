import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  acceptDuel,
  checkLedgerIntegrity,
  countReferrals,
  createContest,
  createDb,
  createDuel,
  createGroup,
  getContest,
  getContestStandings,
  getDuelRating,
  joinContest,
  joinPool,
  saveSurvivorPick,
  getGroup,
  getLeaderboardRows,
  getWalletForDay,
  listBetsForUser,
  listFuturesMarkets,
  listUpcomingEvents,
  migrate,
  releaseJobLease,
  schema,
  tryAcquireJobLease,
  type Db,
} from "@alg/db";
import { SimulatedOddsProvider } from "@alg/odds";
import { dayIdFor, gradeLeg, rankStandings, seasonIdFor, type SportEvent } from "@alg/core";
import { placeFutureForUser } from "./bet-services";
import { syncFutures } from "./futures-services";
import { ensureSystemPools, ensureSystemTournaments, placeBetForUser, registerSignup, settleOpenBets, syncOdds, tick, TICK_LEASE_MS, type SlipRequest } from "./services";

const NOW = new Date("2026-12-16T12:00:00Z");
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const provider = new SimulatedOddsProvider({ seed: "test" });
const season = seasonIdFor(NOW);
const day = dayIdFor(NOW);

let db: Db;

async function addUser(id: string) {
  await db.insert(schema.user).values({
    id,
    name: id,
    email: `${id}@example.com`,
    displayName: id,
    ageAttestedAt: NOW,
  });
}

async function balanceOf(userId: string) {
  return (await getWalletForDay(db, userId, season, day)).balance;
}

/** Slip for the first upcoming events' selections (moneyline unless said otherwise). */
async function upcoming(n: number) {
  const evs = await listUpcomingEvents(db, { now: NOW, limit: 100 });
  return evs.slice(0, n);
}
function leg(ev: Awaited<ReturnType<typeof upcoming>>[number], side: "home" | "away") {
  const sel = ev.markets.find((m) => m.type === "moneyline")!.selections.find((s) => s.side === side)!;
  return { selectionId: sel.id, eventId: ev.id, americanOdds: sel.americanOdds, line: sel.line };
}
async function finals(ids: string[]): Promise<Map<string, SportEvent>> {
  const evs = await provider.getEvents(ids, new Date(NOW.getTime() + 8 * DAY));
  return new Map(evs.map((e) => [e.id, e]));
}

beforeEach(async () => {
  db = createDb();
  await migrate(db);
  await addUser("alice");
  await syncOdds(db, provider, NOW);
});

describe("syncOdds", () => {
  it("creates events with three game lines plus player props each and is idempotent", async () => {
    const evs = await upcoming(100);
    expect(evs.length).toBeGreaterThan(5);
    for (const e of evs) {
      expect(e.markets.filter((m) => m.type !== "player_prop").map((m) => m.type).sort()).toEqual(["moneyline", "spread", "total"]);
      expect(e.markets.filter((m) => m.type === "player_prop").length).toBeGreaterThanOrEqual(4);
      expect(e.startsAt.getTime()).toBeGreaterThanOrEqual(NOW.getTime());
    }
    await syncOdds(db, provider, NOW);
    expect((await upcoming(100)).length).toBe(evs.length);
  });
});

describe("placeBetForUser", () => {
  it("debits a single and a parlay and stores no-vig probabilities", async () => {
    const [a, b] = await upcoming(2);
    const start = await balanceOf("alice");
    const single = await placeBetForUser(db, "alice", { stake: 100, legs: [leg(a!, "home")] }, NOW);
    expect(single.ok).toBe(true);
    expect(await balanceOf("alice")).toBe(start - 100);

    const parlay = await placeBetForUser(db, "alice", { stake: 250, legs: [leg(a!, "away"), leg(b!, "home")] }, NOW);
    expect(parlay.ok).toBe(true);
    expect(await balanceOf("alice")).toBe(start - 350);

    const bets = await listBetsForUser(db, "alice", season);
    expect(bets).toHaveLength(2);
    expect(bets.map((x) => x.legs.length).sort()).toEqual([1, 2]);
    for (const l of bets.flatMap((x) => x.legs)) {
      expect(l.impliedProbNoVig).toBeGreaterThan(0.05);
      expect(l.impliedProbNoVig).toBeLessThan(0.95);
    }
    const [w] = await db.select().from(schema.wallets);
    expect(await checkLedgerIntegrity(db, w!.id)).toBe(true);
  });

  it("rejects bets on events that have started", async () => {
    const [a] = await upcoming(1);
    const slip: SlipRequest = { stake: 100, legs: [leg(a!, "home")] };
    const later = new Date(a!.startsAt.getTime() + 60_000);
    const res = await placeBetForUser(db, "alice", slip, later);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.errors.map((e) => e.code)).toContain("event_started");
    expect(await listBetsForUser(db, "alice", seasonIdFor(later))).toHaveLength(0);
  });

  it("rejects changed odds, duplicate events and over-balance stakes", async () => {
    const [a] = await upcoming(1);
    const l = leg(a!, "home");
    const stale = await placeBetForUser(db, "alice", { stake: 100, legs: [{ ...l, americanOdds: l.americanOdds + 25 }] }, NOW);
    expect(!stale.ok && stale.errors.some((e) => e.code === "odds_changed")).toBe(true);

    const dup = await placeBetForUser(db, "alice", { stake: 100, legs: [l, leg(a!, "away")] }, NOW);
    expect(!dup.ok && dup.errors.some((e) => e.code === "duplicate_event")).toBe(true);

    const broke = await placeBetForUser(db, "alice", { stake: 10_000_000, legs: [l] }, NOW);
    expect(!broke.ok && broke.errors.some((e) => e.code === "insufficient_balance")).toBe(true);
  });
});

describe("placeBetForUser input validation", () => {
  const codes = (r: Awaited<ReturnType<typeof placeBetForUser>>) => (r.ok ? [] : r.errors.map((e) => e.code));
  const bad = (slip: unknown) => placeBetForUser(db, "alice", slip as SlipRequest, NOW);

  it("rejects non-integer, NaN, infinite and negative stakes without touching the wallet", async () => {
    const [a] = await upcoming(1);
    const l = leg(a!, "home");
    const start = await balanceOf("alice");
    for (const stake of [10.5, Number.NaN, Number.POSITIVE_INFINITY, -50, 0, "100" as unknown as number]) {
      const r = await bad({ stake, legs: [l] });
      expect(r.ok, String(stake)).toBe(false);
    }
    expect(codes(await bad({ stake: 10.5, legs: [l] }))).toContain("stake_not_integer");
    expect(codes(await bad({ stake: 5, legs: [l] }))).toContain("stake_too_low");
    expect(await balanceOf("alice")).toBe(start);
  });

  it("rejects empty and oversized leg arrays", async () => {
    const evs = await upcoming(12);
    expect(codes(await bad({ stake: 100, legs: [] }))).toContain("no_legs");
    const many = await bad({ stake: 100, legs: evs.map((e) => leg(e, "home")) });
    expect(codes(many)).toContain("too_many_legs");
    expect(codes(await bad({ stake: 100, legs: "nope" }))).toContain("no_legs");
  });

  it("rejects malformed legs (bad ids, fractional odds, non-numeric line)", async () => {
    const [a] = await upcoming(1);
    const l = leg(a!, "home");
    expect((await bad({ stake: 100, legs: [{ ...l, selectionId: "x".repeat(500) }] })).ok).toBe(false);
    expect((await bad({ stake: 100, legs: [{ ...l, selectionId: "a b;drop table" }] })).ok).toBe(false);
    expect((await bad({ stake: 100, legs: [{ ...l, americanOdds: 110.5 }] })).ok).toBe(false);
    expect((await bad({ stake: 100, legs: [{ ...l, line: "3" }] })).ok).toBe(false);
    expect((await bad({ stake: 100, legs: [null] })).ok).toBe(false);
    expect((await bad(null)).ok).toBe(false);
  });

  it("does not trust a client-sent eventId (cannot dodge one-selection-per-event)", async () => {
    const [a, b] = await upcoming(2);
    const home = leg(a!, "home");
    const away = leg(a!, "away");
    // Same game twice, but the second leg claims to belong to a different event.
    const r = await bad({ stake: 100, legs: [home, { ...away, eventId: b!.id }] });
    expect(r.ok).toBe(false);
    expect(await listBetsForUser(db, "alice", season)).toHaveLength(0);
  });

  it("never trusts client odds: a lowered-odds-for-higher-payout attempt is rejected", async () => {
    const [a] = await upcoming(1);
    const l = leg(a!, "home");
    const r = await bad({ stake: 100, legs: [{ ...l, americanOdds: 5000 }] });
    expect(codes(r)).toContain("odds_changed");
  });
});

describe("settleOpenBets", () => {
  it("pays winners once, even when run twice, and loses stakes of losers", async () => {
    const evs = await upcoming(100);
    const fin = await finals(evs.map((e) => e.id));
    const decided = evs.filter((e) => {
      const f = fin.get(e.id)!;
      return f.status === "final" && f.homeScore !== f.awayScore;
    });
    const [a, b] = decided;
    expect(b).toBeDefined();
    const winnerSide = (e: SportEvent) => (e.homeScore! > e.awayScore! ? "home" : "away");
    const loserSide = (e: SportEvent) => (winnerSide(e) === "home" ? "away" : "home");
    const fa = fin.get(a!.id)!;
    const fb = fin.get(b!.id)!;

    const start = await balanceOf("alice");
    const won = await placeBetForUser(db, "alice", { stake: 100, legs: [leg(a!, winnerSide(fa))] }, NOW);
    const lost = await placeBetForUser(db, "alice", { stake: 50, legs: [leg(b!, loserSide(fb))] }, NOW);
    expect(won.ok && lost.ok).toBe(true);
    expect(await balanceOf("alice")).toBe(start - 150);

    // Before the games: nothing settles.
    expect(await settleOpenBets(db, provider, NOW)).toBe(0);

    const later = new Date(NOW.getTime() + 8 * DAY);
    expect(await settleOpenBets(db, provider, later)).toBe(2);
    const afterFirst = await balanceOf("alice");
    expect(await settleOpenBets(db, provider, later)).toBe(0);
    expect(await balanceOf("alice")).toBe(afterFirst);

    const bets = await listBetsForUser(db, "alice", season);
    const wonBet = bets.find((x) => x.status === "won")!;
    const lostBet = bets.find((x) => x.status === "lost")!;
    expect(wonBet.payout).toBe(won.ok ? won.potentialPayout : -1);
    expect(lostBet.payout).toBe(0);
    expect(afterFirst).toBe(start - 150 + wonBet.payout!);
    expect(wonBet.legs[0]!.result).toBe("won");
    const [w] = await db.select().from(schema.wallets);
    expect(await checkLedgerIntegrity(db, w!.id)).toBe(true);
  });

  it("leaves a parlay open until every leg is decided", async () => {
    const evs = await upcoming(100);
    const early = evs[0]!;
    const lateEv = evs.find((e) => e.startsAt.getTime() > early.startsAt.getTime() + 2 * DAY)!;
    expect(lateEv).toBeDefined();
    const res = await placeBetForUser(db, "alice", { stake: 100, legs: [leg(early, "home"), leg(lateEv, "home")] }, NOW);
    expect(res.ok).toBe(true);
    const mid = new Date(early.startsAt.getTime() + 6 * HOUR);
    expect(await settleOpenBets(db, provider, mid)).toBe(0);
    expect(await settleOpenBets(db, provider, new Date(NOW.getTime() + 9 * DAY))).toBe(1);
  });
});

describe("player props", () => {
  type Ev = Awaited<ReturnType<typeof upcoming>>[number];
  const propLeg = (ev: Ev, idx: number, side: "over" | "under") => {
    const m = ev.markets.filter((x) => x.type === "player_prop")[idx]!;
    const sel = m.selections.find((x) => x.side === side)!;
    return { selectionId: sel.id, eventId: ev.id, americanOdds: sel.americanOdds, line: sel.line };
  };

  it("places a single prop bet and stores the prop on the leg", async () => {
    const [a] = await upcoming(1);
    const res = await placeBetForUser(db, "alice", { stake: 100, legs: [propLeg(a!, 0, "over")] }, NOW);
    expect(res.ok).toBe(true);
    const [bet] = await listBetsForUser(db, "alice", season);
    const m = a!.markets.filter((x) => x.type === "player_prop")[0]!;
    expect(bet!.legs[0]).toMatchObject({ marketType: "player_prop", side: "over", propType: m.propType, playerName: m.playerName });
    expect(bet!.legs[0]!.impliedProbNoVig).toBeGreaterThan(0.45);
    expect(bet!.legs[0]!.impliedProbNoVig).toBeLessThan(0.55);
  });

  it("allows prop parlays across events but not a prop plus a game line on one event", async () => {
    const [a, b] = await upcoming(2);
    expect((await placeBetForUser(db, "alice", { stake: 100, legs: [propLeg(a!, 0, "over"), propLeg(b!, 1, "under")] }, NOW)).ok).toBe(true);
    expect((await placeBetForUser(db, "alice", { stake: 100, legs: [propLeg(a!, 0, "over"), leg(a!, "home")] }, NOW)).ok).toBe(false);
    const two = await placeBetForUser(db, "alice", { stake: 100, legs: [propLeg(a!, 0, "over"), propLeg(a!, 1, "over")] }, NOW);
    expect(!two.ok && two.errors.some((e) => e.code === "duplicate_event")).toBe(true);
  });

  it("settles prop bets from the stored final player stats", async () => {
    const evs = (await upcoming(100)).slice(0, 12);
    const fin = await finals(evs.map((e) => e.id));
    const final = evs.filter((e) => fin.get(e.id)!.status === "final").slice(0, 8);
    expect(final.length).toBeGreaterThanOrEqual(6);
    const expected = new Map<string, "won" | "lost">();
    for (const e of final) {
      const m = e.markets.filter((x) => x.type === "player_prop")[0]!;
      const stat = fin.get(e.id)!.playerStats!.find((p) => p.playerName === m.playerName)!.stats[m.propType!]!;
      const over = stat > m.selections[0]!.line!;
      const res = await placeBetForUser(db, "alice", { stake: 100, legs: [propLeg(e, 0, "over")] }, NOW);
      expect(res.ok).toBe(true);
      if (res.ok) expected.set(res.betId, over ? "won" : "lost");
    }
    const later = new Date(NOW.getTime() + 8 * DAY);
    expect(await settleOpenBets(db, provider, later)).toBe(final.length);
    for (const b of await listBetsForUser(db, "alice", season)) expect(b.status).toBe(expected.get(b.id));
    expect(await settleOpenBets(db, provider, later)).toBe(0);
    const [w] = await db.select().from(schema.wallets);
    expect(await checkLedgerIntegrity(db, w!.id)).toBe(true);
  });
});

describe("leaderboard", () => {
  it("reflects settled results and ranks eligible players by profit", async () => {
    await addUser("bob");
    const evs = (await upcoming(100)).slice(0, 12);
    const fin = await finals(evs.map((e) => e.id));
    const decided = evs.filter((e) => {
      const f = fin.get(e.id)!;
      return f.status === "final" && f.homeScore !== f.awayScore;
    });
    expect(decided.length).toBeGreaterThanOrEqual(10);
    for (const e of decided.slice(0, 10)) {
      const f = fin.get(e.id)!;
      const win = f.homeScore! > f.awayScore! ? "home" : "away";
      const lose = win === "home" ? "away" : "home";
      expect((await placeBetForUser(db, "alice", { stake: 100, legs: [leg(e, win)] }, NOW)).ok).toBe(true);
      expect((await placeBetForUser(db, "bob", { stake: 100, legs: [leg(e, lose)] }, NOW)).ok).toBe(true);
    }
    await tick(db, provider, new Date(NOW.getTime() + 9 * DAY));

    const standings = rankStandings(await getLeaderboardRows(db, season));
    const alice = standings.find((s) => s.userId === "alice")!;
    const bob = standings.find((s) => s.userId === "bob")!;
    expect(alice.settledBets).toBe(10);
    expect(alice.eligible && bob.eligible).toBe(true);
    expect(alice.profit).toBeGreaterThan(0);
    expect(bob.profit).toBe(-1000);
    expect(alice.rank).toBe(1);
    expect(bob.rank).toBe(2);
  });
});

describe("referrals", () => {
  it("invite sign-up credits the group owner and auto-joins the group", async () => {
    const group = await createGroup(db, { name: "Crew", ownerId: "alice" });
    await addUser("bob");
    expect(await registerSignup(db, "bob", group.inviteCode)).toBe(group.id);
    expect((await getGroup(db, group.id))!.members.map((m) => m.userId).sort()).toEqual(["alice", "bob"]);
    expect(await countReferrals(db, "alice")).toBe(1);
    const [bob] = await db.select().from(schema.user).where(eq(schema.user.id, "bob"));
    expect(bob).toMatchObject({ referredByUserId: "alice", signupInviteCode: group.inviteCode });
  });

  it("ignores missing or unknown codes", async () => {
    await addUser("carol");
    expect(await registerSignup(db, "carol", undefined)).toBeNull();
    expect(await registerSignup(db, "carol", "nonexistent")).toBeNull();
    expect(await countReferrals(db, "alice")).toBe(0);
  });
});

describe("contests", () => {
  const T0 = new Date(NOW.getTime() + HOUR);
  const T1 = new Date(NOW.getTime() + 3 * DAY);

  async function nbaAndNfl() {
    const evs = await listUpcomingEvents(db, { now: T0, limit: 200 });
    const inWindow = evs.filter((e) => e.startsAt >= T0 && e.startsAt < T1);
    return { nba: inWindow.filter((e) => e.league === "NBA"), nfl: inWindow.filter((e) => e.league === "NFL"), all: inWindow };
  }
  const nbaTournament = () =>
    createContest(db, { kind: "tournament", name: "T", createdBy: null, visibility: "public", leagues: ["NBA"], startsAt: T0, endsAt: T1, now: NOW });

  it("bets from the contest wallet when entered and eligible; season wallet is untouched", async () => {
    const t = await nbaTournament();
    const { nba, nfl } = await nbaAndNfl();
    expect(nba.length).toBeGreaterThan(1);
    expect(nfl.length).toBeGreaterThan(0);
    const seasonBefore = await balanceOf("alice");

    // not entered yet
    let res = await placeBetForUser(db, "alice", { stake: 100, legs: [leg(nba[0]!, "home")] }, NOW, t.id);
    expect(res).toMatchObject({ ok: false, code: "not_entered" });
    await joinContest(db, t.id, "alice", NOW);

    res = await placeBetForUser(db, "alice", { stake: 100, legs: [leg(nba[0]!, "home")] }, NOW, t.id);
    expect(res).toMatchObject({ ok: true, balance: 900 });
    // wrong league, and an NBA game outside the window
    expect(await placeBetForUser(db, "alice", { stake: 100, legs: [leg(nfl[0]!, "home")] }, NOW, t.id)).toMatchObject({ ok: false, code: "ineligible_leg" });
    const outside = (await upcoming(100)).find((e) => e.league === "NBA" && e.startsAt < T0);
    if (outside) expect(await placeBetForUser(db, "alice", { stake: 100, legs: [leg(outside, "home")] }, NOW, t.id)).toMatchObject({ ok: false, code: "ineligible_leg" });
    // more than the 1,000 contest bankroll
    expect(await placeBetForUser(db, "alice", { stake: 901, legs: [leg(nba[1]!, "home")] }, NOW, t.id)).toMatchObject({ ok: false });
    expect(await placeBetForUser(db, "alice", { stake: 100, legs: [leg(nba[0]!, "home")] }, NOW, "nope")).toMatchObject({ ok: false, code: "contest_not_found" });

    expect(await balanceOf("alice")).toBe(seasonBefore);
    expect((await getContestStandings(db, t.id))[0]).toMatchObject({ balance: 900, openStakes: 100, score: 1000 });
    // the same slip can still be placed from the season wallet
    expect((await placeBetForUser(db, "alice", { stake: 100, legs: [leg(nba[0]!, "home")] }, NOW)).ok).toBe(true);
    expect(await balanceOf("alice")).toBe(seasonBefore - 100);
    expect((await listBetsForUser(db, "alice", season)).length).toBe(1);
  });

  it("a closed contest refuses bets", async () => {
    const t = await nbaTournament();
    const { nba } = await nbaAndNfl();
    await joinContest(db, t.id, "alice", NOW);
    expect(await placeBetForUser(db, "alice", { stake: 100, legs: [leg(nba[0]!, "home")] }, new Date(T1.getTime() + 1), t.id)).toMatchObject({ ok: false, code: "contest_closed" });
  });

  it("tick creates NBA Night and NFL Sunday Open once, and drives a duel from accept to rated result", async () => {
    await ensureSystemTournaments(db, NOW);
    const keys = async () => (await db.select().from(schema.contests)).map((c) => c.systemKey).sort();
    const first = await keys();
    expect(first.some((k) => k?.startsWith("nba-night:"))).toBe(true);
    expect(first.some((k) => k?.startsWith("nfl-sunday:"))).toBe(true);
    await ensureSystemTournaments(db, NOW);
    expect(await keys()).toEqual(first);
    const nba = (await db.select().from(schema.contests)).find((c) => c.systemKey?.startsWith("nba-night:"))!;
    expect(nba).toMatchObject({ name: "NBA Night", kind: "tournament", status: "open", bankroll: 1000, leagues: ["NBA"] });

    await addUser("bob");
    const { all } = await nbaAndNfl();
    const duel = await createDuel(db, { challengerId: "alice", opponentId: "bob", name: "d", startsAt: T0, endsAt: T1, now: NOW });
    await acceptDuel(db, duel.id, "bob", NOW);
    expect((await placeBetForUser(db, "alice", { stake: 500, legs: [leg(all[0]!, "home")] }, NOW, duel.id)).ok).toBe(true);
    expect((await placeBetForUser(db, "bob", { stake: 500, legs: [leg(all[0]!, "away")] }, NOW, duel.id)).ok).toBe(true);

    const later = new Date(NOW.getTime() + 8 * DAY);
    await tick(db, provider, later);
    expect((await getContest(db, duel.id))?.status).toBe("final");
    const [ra, rb] = [await getDuelRating(db, "alice"), await getDuelRating(db, "bob")];
    // opposite sides of one game: exactly one wins (or both push), ratings are zero-sum
    expect(ra.rating + rb.rating).toBe(2400);
    expect(ra.wins + ra.losses + ra.draws).toBe(1);
    // the tournament nobody entered finalized too; every season wallet still ties to its ledger
    expect((await getContest(db, nba.id))?.status).toBe("final");
    for (const w of await db.select().from(schema.wallets)) expect(await checkLedgerIntegrity(db, w.id)).toBe(true);
  });
});

describe("pools", () => {
  it("tick creates the NFL Survivor and weekly NBA Pick'em once, then plays a survivor pool to a result", async () => {
    await ensureSystemPools(db, NOW);
    const keys = async () => (await db.select().from(schema.pools)).map((p) => p.systemKey).sort();
    const first = await keys();
    expect(first.some((k) => k === `nfl-survivor:${season}`)).toBe(true);
    expect(first.some((k) => k?.startsWith("nba-pickem:"))).toBe(true);
    await ensureSystemPools(db, NOW);
    expect(await keys()).toEqual(first);

    const survivor = (await db.select().from(schema.pools)).find((p) => p.kind === "survivor")!;
    expect(survivor).toMatchObject({ name: expect.stringContaining("NFL Survivor"), league: "NFL", visibility: "public", createdBy: null });
    await addUser("bob");
    await joinPool(db, survivor.id, "alice", NOW);
    await joinPool(db, survivor.id, "bob", NOW);
    const nfl = (await listUpcomingEvents(db, { now: NOW, limit: 100 })).filter((e) => e.league === "NFL");
    await saveSurvivorPick(db, { poolId: survivor.id, userId: "alice", eventId: nfl[0]!.id, side: "home", now: NOW });
    await saveSurvivorPick(db, { poolId: survivor.id, userId: "bob", eventId: nfl[0]!.id, side: "away", now: NOW });

    const later = new Date(NOW.getTime() + 8 * DAY);
    await tick(db, provider, later);
    const picks = await db.select().from(schema.poolPicks);
    expect(picks.every((p) => p.result !== null)).toBe(true);
    const entries = await db.select().from(schema.poolEntries).where(eq(schema.poolEntries.poolId, survivor.id));
    // opposite sides of one game: one survives (and wins), or a tie / cancellation leaves both alive or both out
    const results = picks.map((p) => p.result).sort();
    if (results.includes("won")) {
      expect((await db.select().from(schema.pools).where(eq(schema.pools.id, survivor.id)))[0]!.status).toBe("final");
      expect(entries.filter((e) => e.won)).toHaveLength(1);
    }
    // idempotent: another tick changes nothing
    const before = JSON.stringify(await db.select().from(schema.poolEntries));
    await tick(db, provider, new Date(later.getTime() + 1000));
    expect(JSON.stringify(await db.select().from(schema.poolEntries))).toBe(before);
  });
});

describe("tick across instances", () => {
  it("skips while another instance holds the tick lease, runs once it is released", async () => {
    const fresh = createDb();
    await migrate(fresh);
    expect(await tryAcquireJobLease(fresh, "tick", "other-instance", TICK_LEASE_MS)).toBe(true);
    expect(await tick(fresh, provider, NOW)).toEqual({ ran: false });
    expect(await fresh.select().from(schema.events)).toHaveLength(0); // nothing synced
    await releaseJobLease(fresh, "tick", "other-instance");
    expect(await tick(fresh, provider, NOW)).toEqual({ ran: true });
    expect((await fresh.select().from(schema.events)).length).toBeGreaterThan(0);
    // released after the run, so the next caller can take it
    expect(await tryAcquireJobLease(fresh, "tick", "next", TICK_LEASE_MS)).toBe(true);
  });

  it("shares the odds-sync throttle through the database, not per process", async () => {
    const fresh = createDb();
    await migrate(fresh);
    const lastSync = async () => (await fresh.select({ s: schema.jobLeases.lastSyncAt }).from(schema.jobLeases))[0]?.s?.getTime();
    await tick(fresh, provider, NOW);
    expect(await lastSync()).toBe(NOW.getTime());
    await tick(fresh, provider, new Date(NOW.getTime() + 60_000)); // fresher than SYNC_STALE_MS: no sync
    expect(await lastSync()).toBe(NOW.getTime());
    const later = new Date(NOW.getTime() + 3 * 60_000);
    await tick(fresh, provider, later);
    expect(await lastSync()).toBe(later.getTime());
  });
});

describe("odds seed rotation (audit O-09)", () => {
  it("rotating ODDS_SEED with open bets never grades a bet against a different matchup: final events settle from stored state, the rest are voided with refunds", async () => {
    await syncFutures(db, provider, NOW);
    const evs = await upcoming(100);
    const e1 = evs.find((e) => e.league === "NBA")!; // final before the rotation
    const e2 = evs.find((e) => e.startsAt.getTime() > e1.startsAt.getTime() + 2 * DAY)!; // not started at the rotation
    const start = await balanceOf("alice");

    const single1 = await placeBetForUser(db, "alice", { stake: 100, legs: [leg(e1, "home")] }, NOW);
    const single2 = await placeBetForUser(db, "alice", { stake: 120, legs: [leg(e2, "away")] }, NOW);
    const parlay = await placeBetForUser(db, "alice", { stake: 50, legs: [leg(e1, "away"), leg(e2, "home")] }, NOW);
    const market = (await listFuturesMarkets(db, { statuses: ["open"] })).find((m) => m.league === "NBA" && m.periodKey === "2026-12")!;
    const pick = market.selections[0]!;
    const future = await placeFutureForUser(db, "alice", { selectionId: pick.id, americanOdds: pick.americanOdds, stake: 80 }, NOW);
    for (const r of [single1, single2, parlay, future]) if (!r.ok) throw new Error(r.message);
    expect(await balanceOf("alice")).toBe(start - 350);

    // e1 finishes under the old seed; the parlay stays open on e2 with e1 stored as final.
    const t1 = new Date(e1.startsAt.getTime() + 4 * HOUR);
    await settleOpenBets(db, provider, t1);
    const truth = (await finals([e1.id, e2.id])).get(e1.id)!;
    const stored1 = async () => (await db.select().from(schema.events).where(eq(schema.events.id, e1.id)))[0]!;
    expect(await stored1()).toMatchObject({ status: "final", homeScore: truth.homeScore, awayScore: truth.awayScore });

    // Rotate the seed. The same day/slot now holds a different matchup under a different id.
    const rotated = new SimulatedOddsProvider({ seed: "test-rotated" });
    expect(rotated.fingerprint).not.toBe(provider.fingerprint);
    const t2 = new Date(t1.getTime() + 60_000);
    await tick(db, rotated, t2);
    await tick(db, rotated, new Date(t2.getTime() + 10 * DAY)); // long after e2's old start time: nothing changes

    // e1 keeps its stored result; e2 is cancelled; the new seed's events are synced beside them.
    expect(await stored1()).toMatchObject({ status: "final", homeScore: truth.homeScore, awayScore: truth.awayScore });
    const [stored2] = await db.select().from(schema.events).where(eq(schema.events.id, e2.id));
    expect(stored2).toMatchObject({ status: "cancelled", homeScore: null, awayScore: null });
    expect((await upcoming(100)).every((e) => e.id.includes(`-${rotated.fingerprint}-`))).toBe(true);

    const bets = new Map((await listBetsForUser(db, "alice", season)).map((b) => [b.id, b]));
    // No leg is graded against anything but its own (old-seed) game: the stored final, or void.
    for (const b of bets.values())
      for (const l of b.legs) {
        const expected = l.eventId === e1.id ? gradeLeg({ ...l, line: l.line }, truth) : "void";
        expect(l.result, `${b.id} ${l.eventId}`).toBe(expected);
      }
    expect(bets.get(single2.ok ? single2.betId : "")).toMatchObject({ status: "void", payout: 120 });
    const p = bets.get(parlay.ok ? parlay.betId : "")!;
    const e1Leg = p.legs.find((l) => l.eventId === e1.id)!;
    expect(p.status).toBe(e1Leg.result === "lost" ? "lost" : "won"); // e2 leg void: the parlay is just its e1 leg
    const single1Bet = bets.get(single1.ok ? single1.betId : "")!;
    expect(single1Bet.status).toBe(gradeLeg({ ...single1Bet.legs[0]!, line: null }, truth));

    // The old month's futures market is voided with a refund; the rotated seed's market takes its place.
    const [fb] = await db.select().from(schema.bets).where(eq(schema.bets.id, future.ok ? future.betId : ""));
    expect(fb).toMatchObject({ status: "void", payout: 80 });
    const allMarkets = await listFuturesMarkets(db);
    expect(allMarkets.find((m) => m.id === market.id)).toMatchObject({ status: "settled", winnerSelectionId: null });
    expect(allMarkets.some((m) => m.league === "NBA" && m.periodKey === "2026-12" && m.id.includes(rotated.fingerprint))).toBe(true);

    for (const w of await db.select().from(schema.wallets)) expect(await checkLedgerIntegrity(db, w.id)).toBe(true);
  });
});
