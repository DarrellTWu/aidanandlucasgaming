import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  checkLedgerIntegrity,
  countReferrals,
  createDb,
  createGroup,
  getGroup,
  getLeaderboardRows,
  getWalletForDay,
  listBetsForUser,
  listUpcomingEvents,
  migrate,
  schema,
  type Db,
} from "@alg/db";
import { SimulatedOddsProvider } from "@alg/odds";
import { dayIdFor, rankStandings, seasonIdFor, type SportEvent } from "@alg/core";
import { placeBetForUser, registerSignup, settleOpenBets, syncOdds, tick, type SlipRequest } from "./services";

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
