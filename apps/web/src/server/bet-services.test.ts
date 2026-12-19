import { createTestDb } from "@alg/db/testing";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  checkLedgerIntegrity,
  createContest,
  getBetGroup,
  getBetWithLegs,
  getPeriodLeaderboardRows,
  getSkillRows,
  getWalletForDay,
  joinContest,
  listFuturesMarkets,
  listUpcomingEvents,
  schema,
  type Db,
} from "@alg/db";
import { SimulatedOddsProvider } from "@alg/odds";
import {
  CLOSE_MARGIN,
  americanToDecimal,
  dayIdFor,
  gradeLeg,
  futuresMarketId,
  seasonBounds,
  seasonIdFor,
  settleTeaser,
  teaserLine,
  TEASER_PAYOUT_AMERICAN,
  type BetLegInput,
  type LegResult,
  type MarketType,
} from "@alg/core";
import {
  closeBetForUser,
  listLiveBoard,
  placeFutureForUser,
  placeLiveBetForUser,
  placeRoundRobinForUser,
  placeSgpForUser,
  placeTeaserForUser,
  quoteCloseBet,
  quoteSgp,
  quoteTeaser,
} from "./bet-services";
import { placeBetForUser, settleOpenBets, syncOdds, tick } from "./services";
import { settleFutures, syncFutures } from "./futures-services";

const NOW = new Date("2026-12-16T12:00:00Z");
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const provider = new SimulatedOddsProvider({ seed: "adv-web" });
const season = seasonIdFor(NOW);
const day = dayIdFor(NOW);

let db: Db;

async function addUser(id: string) {
  await db.insert(schema.user).values({ id, name: id, email: `${id}@example.com`, displayName: id, ageAttestedAt: NOW });
}
const balanceOf = async (userId: string, at = NOW) => (await getWalletForDay(db, userId, seasonIdFor(at), dayIdFor(at))).balance;
async function integrity() {
  for (const w of await db.select().from(schema.wallets)) expect(await checkLedgerIntegrity(db, w.id)).toBe(true);
}

type Ev = Awaited<ReturnType<typeof listUpcomingEvents>>[number];
const upcoming = async (league?: "NBA" | "NFL") => (await listUpcomingEvents(db, { now: NOW, limit: 200 })).filter((e) => !league || e.league === league);

function pick(ev: Ev, type: MarketType, side: string, player?: string) {
  const m = ev.markets.find((x) => x.type === type && (!player || x.playerName === player))!;
  const s = m.selections.find((x) => x.side === side)!;
  return { selectionId: s.id, eventId: ev.id, americanOdds: s.americanOdds, line: s.line };
}
const props = (ev: Ev) => ev.markets.filter((m) => m.type === "player_prop");
/** Events on different days so one can finish while another has not started. */
function twoOnDifferentDays(evs: Ev[]): [Ev, Ev] {
  const a = evs[0]!;
  const b = evs.find((e) => e.startsAt.getTime() - a.startsAt.getTime() > 20 * HOUR)!;
  return [a, b];
}

beforeEach(async () => {
  db = await createTestDb();
  await addUser("alice");
  await addUser("bob");
  await syncOdds(db, provider, NOW);
  await syncFutures(db, provider, NOW);
});

// ---------------------------------------------------------------------------
describe("same-game parlays", () => {
  it("prices correlated legs below a plain parlay, stores kind sgp, debits the stake", async () => {
    const [ev] = await upcoming("NBA");
    const home = props(ev!).find((m) => m.playerTeam === "home")!;
    const legs = [pick(ev!, "total", "over"), pick(ev!, "player_prop", "over", home.playerName!)];
    const quote = await quoteSgp(db, { stake: 100, legs }, NOW);
    expect(quote.ok).toBe(true);
    if (!quote.ok) return;
    expect(quote.adjustment).toBeLessThan(1);
    expect(quote.decimal).toBeLessThan(americanToDecimal(legs[0]!.americanOdds) * americanToDecimal(legs[1]!.americanOdds));

    const before = await balanceOf("alice");
    const res = await placeSgpForUser(db, "alice", { stake: 200, legs }, NOW);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.potentialPayout).toBe(Math.floor(200 * quote.decimal));
    expect(await balanceOf("alice")).toBe(before - 200);
    const bet = (await getBetWithLegs(db, res.betId))!;
    expect(bet.kind).toBe("sgp");
    expect(bet.legs).toHaveLength(2);
    expect(new Set(bet.legs.map((l) => l.eventId)).size).toBe(1);
    await integrity();
  });

  it("keeps duplicate_event for normal parlays and rejects contradictory / redundant / multi-game SGPs", async () => {
    const [a, b] = await upcoming("NBA");
    const dup = await placeBetForUser(db, "alice", { stake: 100, legs: [pick(a!, "total", "over"), pick(a!, "moneyline", "home")] }, NOW);
    expect(!dup.ok && dup.errors.some((e) => e.code === "duplicate_event")).toBe(true);

    const codes = async (legs: ReturnType<typeof pick>[]) => {
      const r = await placeSgpForUser(db, "alice", { stake: 100, legs }, NOW);
      return r.ok ? [] : r.errors.length ? r.errors.map((e) => e.code) : [r.code];
    };
    expect(await codes([pick(a!, "moneyline", "home"), pick(a!, "moneyline", "away")])).toContain("contradictory_legs");
    expect(await codes([pick(a!, "total", "over"), pick(a!, "total", "under")])).toContain("contradictory_legs");
    expect(await codes([pick(a!, "moneyline", "home"), pick(a!, "spread", "home")])).toContain("redundant_legs");
    expect(await codes([pick(a!, "moneyline", "away"), pick(a!, "spread", "away")])).toContain("redundant_legs");
    expect(await codes([pick(a!, "total", "over"), pick(b!, "total", "over")])).toContain("sgp_multiple_events");
    expect(await codes([pick(a!, "total", "over")])).toEqual(["invalid_input"]);
    expect((await db.select().from(schema.bets)).length).toBe(0);
  });

  it("ML + opposite spread only when the spread side gets points", async () => {
    const [a] = await upcoming("NBA");
    const homeLine = pick(a!, "spread", "home").line!;
    const homeFav = homeLine < 0;
    // away ML + home spread: home laying points (negative) contradicts away winning; home getting points is a middle
    const r = await placeSgpForUser(db, "alice", { stake: 100, legs: [pick(a!, "moneyline", "away"), pick(a!, "spread", "home")] }, NOW);
    if (homeFav) expect(!r.ok && r.errors.some((e) => e.code === "contradictory_legs")).toBe(true);
    else expect(r.ok).toBe(true);
  });

  it("rejects a stale price and an insufficient balance", async () => {
    const [a] = await upcoming("NBA");
    const t = pick(a!, "total", "over");
    const m = pick(a!, "moneyline", "home");
    const stale = await placeSgpForUser(db, "alice", { stake: 100, legs: [{ ...t, americanOdds: t.americanOdds + 30 }, m] }, NOW);
    expect(!stale.ok && stale.errors.some((e) => e.code === "odds_changed")).toBe(true);
    const broke = await placeSgpForUser(db, "alice", { stake: 50_000_000, legs: [t, m] }, NOW);
    expect(!broke.ok && broke.errors.some((e) => e.code === "insufficient_balance")).toBe(true);
  });

  it("settles: all legs win pays the locked price, otherwise the stake is lost", async () => {
    const evs = await upcoming("NBA");
    const placed: { id: string; ev: Ev; legs: ReturnType<typeof pick>[] }[] = [];
    for (const ev of evs.slice(0, 8)) {
      const legs = [pick(ev, "total", "over"), pick(ev, "moneyline", "home")];
      const r = await placeSgpForUser(db, "alice", { stake: 100, legs }, NOW);
      if (r.ok) placed.push({ id: r.betId, ev, legs });
    }
    expect(placed.length).toBeGreaterThan(3);
    await settleOpenBets(db, provider, new Date(NOW.getTime() + 9 * DAY));
    let wins = 0;
    for (const p of placed) {
      const bet = (await getBetWithLegs(db, p.id))!;
      const results = bet.legs.map((l) => l.result);
      expect(results.every((r) => r !== null)).toBe(true);
      if (results.every((r) => r === "won")) {
        wins++;
        expect(bet).toMatchObject({ status: "won", payout: bet.potentialPayout });
      } else if (results.includes("lost")) expect(bet).toMatchObject({ status: "lost", payout: 0 });
    }
    expect(wins).toBeGreaterThanOrEqual(0);
    await integrity();
  });
});

// ---------------------------------------------------------------------------
describe("teasers", () => {
  it("moves the lines, pays the fixed table and stores the teased line", async () => {
    const [a, b] = await upcoming("NBA");
    const legs = [pick(a!, "spread", "home"), pick(b!, "total", "over")];
    const quote = await quoteTeaser(db, { stake: 100, legs }, NOW);
    expect(quote.ok).toBe(true);
    if (!quote.ok) return;
    expect(quote.legs[0]!.teasedLine).toBe(legs[0]!.line! + 4);
    expect(quote.legs[1]!.teasedLine).toBe(legs[1]!.line! - 4);
    expect(quote.americanOdds).toBe(TEASER_PAYOUT_AMERICAN.NBA[2]);

    const before = await balanceOf("alice");
    const res = await placeTeaserForUser(db, "alice", { stake: 100, legs }, NOW);
    expect(res).toMatchObject({ ok: true, potentialPayout: 230 });
    expect(await balanceOf("alice")).toBe(before - 100);
    if (!res.ok) return;
    const bet = (await getBetWithLegs(db, res.betId))!;
    expect(bet.kind).toBe("teaser");
    expect(bet.legs.map((l) => l.line).sort()).toEqual([legs[0]!.line! + 4, legs[1]!.line! - 4].sort());
    await integrity();
  });

  it("only spreads/totals, same league, 2 to 6 legs, distinct games", async () => {
    const nba = await upcoming("NBA");
    const nfl = await upcoming("NFL");
    const code = async (legs: ReturnType<typeof pick>[]) => {
      const r = await placeTeaserForUser(db, "alice", { stake: 100, legs }, NOW);
      return r.ok ? "ok" : (r.code ?? r.errors[0]!.code);
    };
    expect(await code([pick(nba[0]!, "spread", "home"), pick(nba[1]!, "moneyline", "home")])).toBe("teaser_invalid");
    expect(await code([pick(nba[0]!, "spread", "home"), pick(nba[1]!, "player_prop", "over")])).toBe("teaser_invalid");
    expect(nfl.length).toBeGreaterThan(0);
    expect(await code([pick(nba[0]!, "spread", "home"), pick(nfl[0]!, "spread", "home")])).toBe("teaser_invalid");
    expect(await code([pick(nba[0]!, "spread", "home"), pick(nba[0]!, "total", "over")])).toBe("duplicate_event");
    expect(await code([pick(nba[0]!, "spread", "home")])).toBe("invalid_input");
    expect((await db.select().from(schema.bets)).length).toBe(0);
  });

  it("settles using the teased lines and the tier table", async () => {
    const nba = await upcoming("NBA");
    const placed: { id: string; league: "NBA" }[] = [];
    for (let i = 0; i + 2 < nba.length && placed.length < 6; i += 3) {
      const r = await placeTeaserForUser(db, "alice", { stake: 100, legs: [pick(nba[i]!, "spread", "home"), pick(nba[i + 1]!, "total", "under"), pick(nba[i + 2]!, "spread", "away")] }, NOW);
      if (r.ok) placed.push({ id: r.betId, league: "NBA" });
    }
    expect(placed.length).toBeGreaterThan(0);
    const later = new Date(NOW.getTime() + 9 * DAY);
    await settleOpenBets(db, provider, later);
    for (const p of placed) {
      const bet = (await getBetWithLegs(db, p.id))!;
      const results = bet.legs.map((l) => l.result as LegResult);
      expect(results.every(Boolean)).toBe(true);
      const exp = settleTeaser(100, results, "NBA");
      expect(bet).toMatchObject({ status: exp.status, payout: exp.payout });
      // graded against the teased line, not the original one
      const evs = new Map((await provider.getEvents(bet.legs.map((l) => l.eventId), later)).map((e) => [e.id, e]));
      for (const l of bet.legs) expect(gradeLeg({ selectionId: l.selectionId, eventId: l.eventId, marketType: l.marketType, side: l.side, americanOdds: l.americanOdds, line: l.line }, evs.get(l.eventId)!)).toBe(l.result);
    }
    await integrity();
  });
});

// ---------------------------------------------------------------------------
describe("round robins", () => {
  async function fourLegs(): Promise<ReturnType<typeof pick>[]> {
    const evs = await upcoming("NBA");
    return evs.slice(0, 4).map((e, i) => pick(e, i % 2 ? "total" : "moneyline", i % 2 ? "over" : "home"));
  }

  it("by 2s of 4 selections = 6 parlays staked 50 each, in one group, debited once", async () => {
    const legs = await fourLegs();
    const before = await balanceOf("alice");
    const res = await placeRoundRobinForUser(db, "alice", { stakePerBet: 50, legsPerParlay: 2, legs }, NOW);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.betIds).toHaveLength(6);
    expect(res.totalStake).toBe(300);
    expect(await balanceOf("alice")).toBe(before - 300);
    const g = (await getBetGroup(db, res.groupId!))!;
    expect(g.bets).toHaveLength(6);
    expect(g.bets.every((b) => b.stake === 50 && b.legs.length === 2 && b.kind === "standard")).toBe(true);
    expect(new Set(g.bets.map((b) => b.legs.map((l) => l.selectionId).sort().join())).size).toBe(6);
    expect(g.group).toMatchObject({ selectionCount: 4, legsPerParlay: 2, stakePerBet: 50 });
    expect(g.status).toBe("open");
    await integrity();
  });

  it("each parlay settles independently; the group closes when all are done", async () => {
    const legs = await fourLegs();
    const res = await placeRoundRobinForUser(db, "alice", { stakePerBet: 40, legsPerParlay: 3, legs }, NOW);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    await settleOpenBets(db, provider, new Date(NOW.getTime() + 9 * DAY));
    const g = (await getBetGroup(db, res.groupId!))!;
    expect(g.status).toBe("settled");
    expect(g.totalStake).toBe(160);
    const legResult = (sel: string) => g.bets.flatMap((b) => b.legs).find((l) => l.selectionId === sel)!.result;
    for (const b of g.bets) {
      const lost = b.legs.some((l) => legResult(l.selectionId) === "lost");
      expect(b.status === "lost").toBe(lost);
    }
    expect(g.totalPayout).toBe(g.bets.reduce((s, b) => s + (b.payout ?? 0), 0));
    await integrity();
  });

  it("is atomic and validated: balance, shape, stakes, duplicate games", async () => {
    const legs = await fourLegs();
    const before = await balanceOf("alice");
    const broke = await placeRoundRobinForUser(db, "alice", { stakePerBet: 5_000, legsPerParlay: 2, legs }, NOW);
    expect(!broke.ok && broke.errors.some((e) => e.code === "insufficient_balance")).toBe(true);
    const shape = await placeRoundRobinForUser(db, "alice", { stakePerBet: 50, legsPerParlay: 4, legs }, NOW);
    expect(!shape.ok && shape.errors.some((e) => e.code === "round_robin_invalid")).toBe(true);
    const tiny = await placeRoundRobinForUser(db, "alice", { stakePerBet: 5, legsPerParlay: 2, legs }, NOW);
    expect(!tiny.ok && tiny.errors.some((e) => e.code === "stake_too_low")).toBe(true);
    const sameGame = await placeRoundRobinForUser(db, "alice", { stakePerBet: 50, legsPerParlay: 2, legs: [legs[0]!, legs[1]!, pick((await upcoming("NBA"))[0]!, "spread", "home")] }, NOW);
    expect(!sameGame.ok && sameGame.errors.some((e) => e.code === "duplicate_event")).toBe(true);
    expect(await balanceOf("alice")).toBe(before);
    expect((await db.select().from(schema.bets)).length).toBe(0);
    expect((await db.select().from(schema.betGroups)).length).toBe(0);
  });
});

// ---------------------------------------------------------------------------
describe("futures", () => {
  const marketId = futuresMarketId("NBA", "2026-12", provider.fingerprint);

  it("lists the current and next month; bets debit and lock the price; cannot be put in a parlay", async () => {
    const markets = await listFuturesMarkets(db);
    expect(markets.map((m) => m.id)).toContain(marketId);
    const m = markets.find((x) => x.id === marketId)!;
    const sel = m.selections.find((s) => s.americanOdds > 0)!;
    const before = await balanceOf("alice");
    const res = await placeFutureForUser(db, "alice", { selectionId: sel.id, americanOdds: sel.americanOdds, stake: 100 }, NOW);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.potentialPayout).toBe(Math.floor((100 * (100 + sel.americanOdds)) / 100));
    expect(await balanceOf("alice")).toBe(before - 100);
    await integrity();

    const parlay = await placeBetForUser(db, "alice", { stake: 100, legs: [{ selectionId: sel.id, eventId: (await upcoming())[0]!.id, americanOdds: sel.americanOdds, line: null }] }, NOW);
    expect(parlay.ok).toBe(false);
    const sgp = await placeSgpForUser(db, "alice", { stake: 100, legs: [{ selectionId: sel.id, eventId: (await upcoming())[0]!.id, americanOdds: sel.americanOdds, line: null }, pick((await upcoming())[0]!, "total", "over")] }, NOW);
    expect(sgp.ok).toBe(false);
  });

  it("refuses changed odds, unknown selections, small stakes and closed markets", async () => {
    const m = (await listFuturesMarkets(db)).find((x) => x.id === marketId)!;
    const sel = m.selections[0]!;
    const bad = async (input: object, at = NOW) => {
      const r = await placeFutureForUser(db, "alice", input, at);
      return r.ok ? "ok" : r.errors[0]!.code;
    };
    expect(await bad({ selectionId: sel.id, americanOdds: sel.americanOdds + 5, stake: 100 })).toBe("odds_changed");
    expect(await bad({ selectionId: "nope", americanOdds: 100, stake: 100 })).toBe("selection_not_found");
    expect(await bad({ selectionId: sel.id, americanOdds: sel.americanOdds, stake: 5 })).toBe("stake_too_low");
    const { end } = seasonBounds("2026-12");
    expect(await bad({ selectionId: sel.id, americanOdds: sel.americanOdds, stake: 100 }, new Date(end.getTime() - 3 * DAY))).toBe("market_unavailable");
    expect((await db.select().from(schema.bets)).length).toBe(0);
  });

  it("settles at month end from the simulated results: winner pays, others lose, idempotent", async () => {
    const m = (await listFuturesMarkets(db)).find((x) => x.id === marketId)!;
    const [winner] = await provider.getFuturesResults([marketId], new Date("2027-01-02T00:00:00Z"));
    expect(winner!.complete).toBe(true);
    const winSel = m.selections.find((s) => s.team === winner!.winnerTeam)!;
    const loseSel = m.selections.find((s) => s.team !== winner!.winnerTeam)!;
    const w = await placeFutureForUser(db, "alice", { selectionId: winSel.id, americanOdds: winSel.americanOdds, stake: 100 }, NOW);
    const l = await placeFutureForUser(db, "bob", { selectionId: loseSel.id, americanOdds: loseSel.americanOdds, stake: 100 }, NOW);
    expect(w.ok && l.ok).toBe(true);
    if (!w.ok || !l.ok) return;

    const midMonth = new Date("2026-12-28T12:00:00Z");
    expect(await settleFutures(db, provider, midMonth)).toBe(0);
    const after = new Date("2027-01-02T00:00:00Z");
    expect(await settleFutures(db, provider, after)).toBe(2);
    expect(await settleFutures(db, provider, after)).toBe(0);
    expect(await getBetWithLegs(db, w.betId)).toMatchObject({ status: "won", payout: w.potentialPayout });
    expect(await getBetWithLegs(db, l.betId)).toMatchObject({ status: "lost", payout: 0 });
    const [mk] = await db.select().from(schema.futuresMarkets).where(eq(schema.futuresMarkets.id, marketId));
    expect(mk).toMatchObject({ status: "settled", winnerSelectionId: winSel.id });
    // settleOpenBets leaves futures alone and does not crash on legless bets
    await settleOpenBets(db, provider, after);
    await integrity();
  });
});

// ---------------------------------------------------------------------------
describe("live betting", () => {
  /** A live NBA game: kickoff + 1h, and the board sync at that instant. */
  async function liveGame() {
    const ev = (await upcoming("NBA"))[0]!;
    const t = new Date(Math.floor((ev.startsAt.getTime() + HOUR) / 5000) * 5000); // start of a price bucket
    await syncOdds(db, provider, t);
    const board = await listLiveBoard(provider, t);
    const snap = board.events.find((s) => s.event.id === ev.id)!;
    return { ev, t, snap, board };
  }
  const liveLeg = (snap: Awaited<ReturnType<typeof liveGame>>["snap"], type: "moneyline" | "total", side: string) => {
    const s = snap.markets.find((m) => m.type === type)!.selections.find((x) => x.side === side)!;
    return { selectionId: s.id, eventId: snap.event.id, americanOdds: s.americanOdds, line: s.line };
  };

  it("lists in-play games with live state and live markets", async () => {
    const { snap, board } = await liveGame();
    expect(board.events.length).toBeGreaterThan(0);
    expect(snap.event.live!.elapsed).toBeGreaterThan(0.3);
    expect(snap.markets.filter((m) => m.live).map((m) => m.type).sort()).toEqual(["moneyline", "total"]);
  });

  it("accepts a fresh, identical price, stores an is_live bet, and re-derives the price at `now`", async () => {
    const { ev, t, snap } = await liveGame();
    const l = liveLeg(snap, "moneyline", "home");
    const before = await balanceOf("alice", t);
    const res = await placeLiveBetForUser(db, provider, "alice", { stake: 100, legs: [l], quotedAt: t.getTime() - 2_000 }, t);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const bet = (await getBetWithLegs(db, res.betId))!;
    expect(bet.isLive).toBe(true);
    expect(bet.legs[0]).toMatchObject({ eventId: ev.id, americanOdds: l.americanOdds, line: null });
    expect(await balanceOf("alice", t)).toBe(before - 100);
    await integrity();
  });

  it("rejects stale quotes, changed prices (with the new price) and non-live markets", async () => {
    const { ev, t, snap } = await liveGame();
    const l = liveLeg(snap, "moneyline", "home");
    const codes = async (input: object, at = t) => {
      const r = await placeLiveBetForUser(db, provider, "alice", input, at);
      return r.ok ? ["ok"] : r.errors.map((e) => e.code);
    };
    expect(await codes({ stake: 100, legs: [l], quotedAt: t.getTime() - 6_000 })).toEqual(["quote_stale"]);
    expect(await codes({ stake: 100, legs: [l], quotedAt: t.getTime() + 5_000 })).toEqual(["quote_stale"]);
    expect(await codes({ stake: 100, legs: [{ ...l, americanOdds: l.americanOdds - 20 }], quotedAt: t.getTime() })).toEqual(["odds_changed"]);
    const total = liveLeg(snap, "total", "over");
    expect(await codes({ stake: 100, legs: [{ ...total, line: total.line! - 1 }], quotedAt: t.getTime() })).toEqual(["line_changed"]);
    // spread is closed in play
    const spread = ev.markets.find((m) => m.type === "spread")!.selections[0]!; // `ev` is the pre-kickoff board
    expect(await codes({ stake: 100, legs: [{ selectionId: spread.id, eventId: ev.id, americanOdds: spread.americanOdds, line: spread.line }], quotedAt: t.getTime() })).toEqual(["not_live"]);
    // a game that has not started is not live
    const later = (await upcoming("NBA")).find((e) => e.startsAt.getTime() > t.getTime() + DAY)!;
    const pre = pick(later, "moneyline", "home");
    expect(await codes({ stake: 100, legs: [pre], quotedAt: t.getTime() })).toEqual(["not_live"]);
    expect((await db.select().from(schema.bets)).length).toBe(0);
  });

  it("the normal slip still refuses started games; a price drifts after the bucket and the old quote is refused", async () => {
    const { t, snap } = await liveGame();
    const l = liveLeg(snap, "total", "over");
    const normal = await placeBetForUser(db, "alice", { stake: 100, legs: [l] }, t);
    expect(!normal.ok && normal.errors.some((e) => e.code === "event_started")).toBe(true);
    // 20 minutes later the line/price have moved: the old quote (even if "fresh" by timestamp) does not match
    const later = new Date(t.getTime() + 20 * 60_000);
    const r = await placeLiveBetForUser(db, provider, "alice", { stake: 100, legs: [l], quotedAt: later.getTime() }, later);
    expect(!r.ok && r.errors.some((e) => e.code === "odds_changed" || e.code === "line_changed")).toBe(true);
  });

  it("settles like any bet once the game is final", async () => {
    const { t, snap } = await liveGame();
    const res = await placeLiveBetForUser(db, provider, "alice", { stake: 100, legs: [liveLeg(snap, "moneyline", "away")], quotedAt: t.getTime() }, t);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(await settleOpenBets(db, provider, t)).toBe(0);
    await settleOpenBets(db, provider, new Date(t.getTime() + 9 * DAY));
    const bet = (await getBetWithLegs(db, res.betId))!;
    expect(["won", "lost"]).toContain(bet.status);
    await integrity();
  });
});

// ---------------------------------------------------------------------------
describe("close bet", () => {
  async function single(stake = 200) {
    const [ev] = await upcoming("NBA");
    const l = pick(ev!, "moneyline", "home");
    const res = await placeBetForUser(db, "alice", { stake, legs: [l] }, NOW);
    if (!res.ok) throw new Error("setup");
    return { betId: res.betId, ev: ev!, leg: l };
  }

  it("value = stake x decimal x fair prob x (1 - margin), floored; the pregame fair prob is the no-vig price", async () => {
    const { betId, ev, leg } = await single(200);
    const q = await quoteCloseBet(db, provider, "alice", betId, NOW);
    expect(q.ok).toBe(true);
    if (!q.ok) return;
    const ml = ev.markets.find((m) => m.type === "moneyline")!.selections;
    const sum = ml.reduce((s, x) => s + 1 / americanToDecimal(x.americanOdds), 0);
    const p = 1 / americanToDecimal(leg.americanOdds) / sum;
    expect(q.value).toBe(Math.floor(200 * americanToDecimal(leg.americanOdds) * p * (1 - CLOSE_MARGIN)));
    expect(q.value).toBeLessThan(200); // the margin and the vig both come out of it
    expect(q.value).toBeGreaterThan(150);
  });

  it("closes once: status closed, payout, bet_close ledger entry, wallet credit; second close is refused", async () => {
    const { betId } = await single(200);
    const afterBet = await balanceOf("alice");
    const q = await quoteCloseBet(db, provider, "alice", betId, NOW);
    if (!q.ok) throw new Error("quote");
    const res = await closeBetForUser(db, provider, "alice", { betId, expectedValue: q.value }, NOW);
    expect(res).toMatchObject({ ok: true, payout: q.value, profit: q.value - 200, balance: afterBet + q.value });
    const bet = (await getBetWithLegs(db, betId))!;
    expect(bet).toMatchObject({ status: "closed", payout: q.value });
    expect(bet.settledAt).not.toBeNull();
    const entries = await db.select().from(schema.ledgerEntries).where(eq(schema.ledgerEntries.betId, betId));
    expect(entries.map((e) => e.kind).sort()).toEqual(["bet_close", "bet_stake"]);
    expect(entries.find((e) => e.kind === "bet_close")!.amount).toBe(q.value);

    const again = await closeBetForUser(db, provider, "alice", { betId }, NOW);
    expect(again).toMatchObject({ ok: false, code: "not_open" });
    // settlement never touches a closed bet
    await settleOpenBets(db, provider, new Date(NOW.getTime() + 9 * DAY));
    expect(await getBetWithLegs(db, betId)).toMatchObject({ status: "closed", payout: q.value });
    expect(await balanceOf("alice")).toBe(afterBet + q.value);
    await integrity();
  });

  it("concurrent closes pay once", async () => {
    const { betId } = await single();
    const before = await balanceOf("alice");
    const results = await Promise.all([1, 2, 3].map(() => closeBetForUser(db, provider, "alice", { betId }, NOW)));
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    const paid = results.find((r) => r.ok)!;
    expect(await balanceOf("alice")).toBe(before + (paid.ok ? paid.payout : 0));
    expect((await db.select().from(schema.ledgerEntries).where(eq(schema.ledgerEntries.kind, "bet_close"))).length).toBe(1);
    await integrity();
  });

  it("refuses a moved value, other people's bets, and bets that are not singles/parlays", async () => {
    const { betId } = await single();
    expect(await closeBetForUser(db, provider, "alice", { betId, expectedValue: 1 }, NOW)).toMatchObject({ ok: false, code: "value_changed" });
    expect((await getBetWithLegs(db, betId))!.status).toBe("open");
    expect(await closeBetForUser(db, provider, "bob", { betId }, NOW)).toMatchObject({ ok: false, code: "not_found" });
    expect(await closeBetForUser(db, provider, "alice", { betId: "../x" }, NOW)).toMatchObject({ ok: false, code: "invalid_input" });

    const [a, b] = await upcoming("NBA");
    const teaser = await placeTeaserForUser(db, "alice", { stake: 100, legs: [pick(a!, "spread", "home"), pick(b!, "total", "over")] }, NOW);
    const sgp = await placeSgpForUser(db, "alice", { stake: 100, legs: [pick(a!, "total", "over"), pick(a!, "moneyline", "home")] }, NOW);
    for (const r of [teaser, sgp]) {
      expect(r.ok).toBe(true);
      if (r.ok) expect(await closeBetForUser(db, provider, "alice", { betId: r.betId }, NOW)).toMatchObject({ ok: false, code: "not_closable" });
    }
    const m = (await listFuturesMarkets(db))[0]!;
    const fut = await placeFutureForUser(db, "alice", { selectionId: m.selections[0]!.id, americanOdds: m.selections[0]!.americanOdds, stake: 100 }, NOW);
    if (fut.ok) expect(await closeBetForUser(db, provider, "alice", { betId: fut.betId }, NOW)).toMatchObject({ ok: false, code: "not_closable" });
  });

  it("parlay: a won leg is locked in, the open leg is priced; a lost leg blocks closing; all decided blocks too", async () => {
    const evs = await upcoming("NBA");
    const [a, b] = twoOnDifferentDays(evs);
    const la = pick(a, "moneyline", "home");
    const lb = pick(b, "moneyline", "home");
    const res = await placeBetForUser(db, "alice", { stake: 100, legs: [la, lb] }, NOW);
    if (!res.ok) throw new Error("setup");
    const t = new Date(a.startsAt.getTime() + 3 * HOUR); // A final, B not started
    const [fa] = await provider.getEvents([a.id], t);
    const graded = gradeLeg({ ...la, marketType: "moneyline", side: "home" } as BetLegInput, fa!);
    const q = await quoteCloseBet(db, provider, "alice", res.betId, t);
    if (graded === "lost") expect(q).toMatchObject({ ok: false, code: "leg_lost" });
    else if (graded === "won") {
      expect(q.ok).toBe(true);
      if (q.ok) {
        const [snap] = await provider.getSnapshots([b.id], t);
        const ml = snap!.markets.find((m) => m.type === "moneyline")!.selections;
        const sum = ml.reduce((s, x) => s + 1 / americanToDecimal(x.americanOdds), 0);
        const pb = 1 / americanToDecimal(lb.americanOdds) / sum; // the leg's own price is still posted
        const fair = 100 * americanToDecimal(la.americanOdds) * americanToDecimal(lb.americanOdds) * pb;
        expect(q.value).toBeGreaterThanOrEqual(Math.floor(fair * (1 - CLOSE_MARGIN)) - 1);
        expect(q.value).toBeLessThanOrEqual(Math.floor(fair * (1 - CLOSE_MARGIN)) + Math.floor(fair * 0.05)); // posted price may have drifted slightly
      }
    }
    // everything decided: leave it to settlement
    const done = new Date(b.startsAt.getTime() + 4 * HOUR);
    expect(await quoteCloseBet(db, provider, "alice", res.betId, done)).toMatchObject({ ok: false });
  });

  it("works in play on a live moneyline leg (priced from the live state)", async () => {
    const ev = (await upcoming("NBA"))[0]!;
    const l = pick(ev, "moneyline", "home");
    const res = await placeBetForUser(db, "alice", { stake: 100, legs: [l] }, NOW);
    if (!res.ok) throw new Error("setup");
    const t = new Date(ev.startsAt.getTime() + 1.2 * HOUR);
    const q = await quoteCloseBet(db, provider, "alice", res.betId, t);
    expect(q.ok).toBe(true);
    if (!q.ok) return;
    const pLive = (await provider.legFairProbability({ eventId: ev.id, selectionId: l.selectionId, marketType: "moneyline", side: "home", line: null }, t))!;
    expect(q.value).toBe(Math.floor(100 * americanToDecimal(l.americanOdds) * pLive * (1 - CLOSE_MARGIN)));
    // determinism: same instant, same value
    expect(await quoteCloseBet(db, provider, "alice", res.betId, t)).toMatchObject({ value: q.value });
    // props are not priced in play
    const prop = ev.markets.find((m) => m.type === "player_prop")!;
    const pl = pick(ev, "player_prop", "over", prop.playerName!);
    const pb = await placeBetForUser(db, "alice", { stake: 100, legs: [pl] }, NOW);
    if (pb.ok) expect(await quoteCloseBet(db, provider, "alice", pb.betId, t)).toMatchObject({ ok: false, code: "not_priced" });
  });

  it("is also available from a contest wallet, until the contest ends", async () => {
    const T0 = new Date(NOW.getTime() + HOUR);
    const T1 = new Date(NOW.getTime() + 3 * DAY);
    const c = await createContest(db, { kind: "tournament", name: "T", createdBy: null, visibility: "public", leagues: ["NBA"], startsAt: T0, endsAt: T1, now: NOW });
    await joinContest(db, c.id, "alice", NOW);
    const ev = (await upcoming("NBA")).find((e) => e.startsAt >= T0 && e.startsAt < T1)!;
    const res = await placeBetForUser(db, "alice", { stake: 100, legs: [pick(ev, "moneyline", "home")] }, NOW, c.id);
    if (!res.ok) throw new Error("setup");
    const [cw] = await db.select().from(schema.wallets).where(eq(schema.wallets.contestId, c.id));
    expect(cw!.balance).toBe(900);
    const closed = await closeBetForUser(db, provider, "alice", { betId: res.betId }, NOW);
    expect(closed.ok).toBe(true);
    const [cw2] = await db.select().from(schema.wallets).where(eq(schema.wallets.contestId, c.id));
    expect(cw2!.balance).toBe(900 + (closed.ok ? closed.payout : 0));
    expect(await checkLedgerIntegrity(db, cw!.id)).toBe(true);
    // after the contest window: refused
    const res2 = await placeBetForUser(db, "alice", { stake: 100, legs: [pick(ev, "moneyline", "away")] }, NOW, c.id);
    if (!res2.ok) throw new Error("setup2");
    expect(await closeBetForUser(db, provider, "alice", { betId: res2.betId }, new Date(T1.getTime() + 1))).toMatchObject({ ok: false, code: "contest_ended" });
  });

  it("counts for profit but not for skill", async () => {
    const { betId } = await single(200);
    const placed2 = await placeBetForUser(db, "alice", { stake: 100, legs: [pick((await upcoming("NBA"))[1]!, "moneyline", "home")] }, NOW);
    expect(placed2.ok).toBe(true);
    const closed = await closeBetForUser(db, provider, "alice", { betId }, NOW);
    if (!closed.ok) throw new Error("close");
    await settleOpenBets(db, provider, new Date(NOW.getTime() + 9 * DAY));
    const later = new Date(NOW.getTime() + 9 * DAY);
    const rows = await getPeriodLeaderboardRows(db, season, { settledFrom: new Date(NOW.getTime() - DAY), settledTo: new Date(later.getTime() + DAY) });
    const alice = rows.find((r) => r.userId === "alice")!;
    expect(alice.settledBets).toBe(2); // closed + the settled one
    const settled = (await getBetWithLegs(db, placed2.ok ? placed2.betId : ""))!;
    expect(alice.profit).toBe(closed.profit + (settled.payout ?? 0) - 100);
    const skill = await getSkillRows(db, { from: new Date(0), to: new Date(later.getTime() + 10 * DAY) });
    const s = skill.find((r) => r.userId === "alice");
    expect(s?.n ?? 0).toBe(settled.legs.some((l) => l.result === "won" || l.result === "lost") ? 1 : 0); // only the settled bet's leg
  });
});

describe("tick", () => {
  it("syncs futures and settles everything, idempotently", async () => {
    await tick(db, provider, new Date("2026-12-17T00:00:00Z"));
    expect((await listFuturesMarkets(db)).length).toBeGreaterThanOrEqual(4);
    await tick(db, provider, new Date("2026-12-17T00:05:00Z"));
    await integrity();
  });
});

// keep teaserLine imported for the API surface check
void teaserLine;
