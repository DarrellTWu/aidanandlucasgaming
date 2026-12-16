import { describe, expect, it } from "vitest";
import { parlayDecimalOdds, potentialPayout, validateSlip, type SlipInput } from "./slip";
import type { BetLegInput, Market, SportEvent } from "./types";

const NOW = new Date("2026-01-01T12:00:00Z");
const ev = (id: string, o: Partial<SportEvent> = {}): SportEvent => ({
  id, league: "NFL", homeTeam: "H", awayTeam: "A", startsAt: new Date("2026-01-02T00:00:00Z"),
  status: "scheduled", homeScore: null, awayScore: null, ...o,
});
const mkt = (id: string, eventId: string, o: Partial<Market> = {}): Market => ({
  id, eventId, type: "spread", status: "open",
  selections: [
    { id: `${id}-h`, marketId: id, side: "home", americanOdds: -110, line: -3.5 },
    { id: `${id}-a`, marketId: id, side: "away", americanOdds: -110, line: 3.5 },
  ], ...o,
});
const leg = (m: string, eventId: string, o: Partial<BetLegInput> = {}): BetLegInput => ({
  selectionId: `${m}-h`, eventId, marketType: "spread", side: "home", americanOdds: -110, line: -3.5, ...o,
});
const base = (o: Partial<SlipInput> = {}): SlipInput => ({
  stake: 100, balance: 1000, legs: [leg("m1", "e1")], now: NOW,
  events: new Map([["e1", ev("e1")], ["e2", ev("e2")]]),
  markets: new Map([["m1", mkt("m1", "e1")], ["m2", mkt("m2", "e2")]]), ...o,
});
const codes = (i: SlipInput) => {
  const r = validateSlip(i);
  return r.ok ? [] : r.errors.map((e) => e.code);
};

describe("payout", () => {
  it("multiplies decimals", () => {
    expect(parlayDecimalOdds([{ americanOdds: 100 }, { americanOdds: 150 }])).toBe(5);
    expect(parlayDecimalOdds([])).toBe(1);
  });
  it("floors and includes stake", () => {
    expect(potentialPayout(100, [{ americanOdds: -110 }])).toBe(190); // 190.909
    expect(potentialPayout(10, [{ americanOdds: 150 }])).toBe(25);
    expect(potentialPayout(15, [{ americanOdds: -110 }])).toBe(28); // 28.63
  });
  it("is uncapped", () => {
    const legs = Array(10).fill({ americanOdds: 500 });
    expect(potentialPayout(1000, legs)).toBe(60_466_176_000);
  });
});

describe("validateSlip", () => {
  it("accepts a valid slip", () => expect(validateSlip(base())).toEqual({ ok: true }));
  it("accepts a valid 2-leg parlay and boundary stakes", () => {
    const legs = [leg("m1", "e1"), leg("m2", "e2")];
    expect(validateSlip(base({ legs }))).toEqual({ ok: true });
    expect(validateSlip(base({ stake: 10 }))).toEqual({ ok: true });
    expect(validateSlip(base({ stake: 1000, balance: 1000 }))).toEqual({ ok: true });
  });
  it("stake errors", () => {
    expect(codes(base({ stake: 10.5 }))).toEqual(["stake_not_integer"]);
    expect(codes(base({ stake: 9 }))).toEqual(["stake_too_low"]);
    expect(validateSlip(base({ stake: 5000, balance: 5000 }))).toEqual({ ok: true }); // no max stake
    expect(codes(base({ stake: 100, balance: 99 }))).toEqual(["insufficient_balance"]);
    expect(codes(base({ stake: NaN }))).toEqual(["stake_not_integer"]);
  });
  it("leg count", () => {
    expect(codes(base({ legs: [] }))).toEqual(["no_legs"]);
    const events = new Map<string, SportEvent>();
    const markets = new Map<string, Market>();
    const legs: BetLegInput[] = [];
    for (let i = 0; i < 11; i++) {
      events.set(`e${i}`, ev(`e${i}`));
      markets.set(`m${i}`, mkt(`m${i}`, `e${i}`));
      legs.push(leg(`m${i}`, `e${i}`));
    }
    expect(codes(base({ legs, events, markets }))).toEqual(["too_many_legs"]);
  });
  it("duplicate event", () => {
    const markets = new Map([["m1", mkt("m1", "e1")], ["m3", mkt("m3", "e1")]]);
    expect(codes(base({ markets, legs: [leg("m1", "e1"), leg("m3", "e1")] }))).toEqual(["duplicate_event"]);
  });
  it("event problems", () => {
    expect(codes(base({ events: new Map() }))).toEqual(["event_not_found"]);
    expect(codes(base({ events: new Map([["e1", ev("e1", { status: "live" })]]) }))).toEqual(["event_started"]);
    expect(codes(base({ events: new Map([["e1", ev("e1", { startsAt: NOW })]]) }))).toEqual(["event_started"]);
    expect(codes(base({ events: new Map([["e1", ev("e1", { startsAt: new Date(NOW.getTime() + 1) })]]) }))).toEqual([]);
  });
  it("market/selection problems", () => {
    expect(codes(base({ markets: new Map([["m1", mkt("m1", "e1", { status: "suspended" })]]) }))).toEqual(["market_unavailable"]);
    expect(codes(base({ legs: [leg("m1", "e1", { selectionId: "nope" })] }))).toEqual(["selection_not_found"]);
  });
  it("odds and line changes report current values", () => {
    const r = validateSlip(base({ legs: [leg("m1", "e1", { americanOdds: -105 })] }));
    expect(r).toMatchObject({ ok: false, errors: [{ code: "odds_changed", currentOdds: -110, currentLine: -3.5 }] });
    expect(codes(base({ legs: [leg("m1", "e1", { line: -2.5 })] }))).toEqual(["line_changed"]);
    expect(codes(base({ legs: [leg("m1", "e1", { line: -2.5, americanOdds: 100 })] }))).toEqual(["line_changed", "odds_changed"]);
  });
  it("collects multiple errors", () => {
    expect(codes(base({ stake: 5, legs: [] }))).toEqual(["stake_too_low", "no_legs"]);
  });
});

describe("validateSlip: player props", () => {
  const propMarket = (id: string, eventId: string): Market => ({
    id, eventId, type: "player_prop", status: "open", propType: "points", playerName: "Rex Thunderfoot",
    selections: [
      { id: `${id}-over`, marketId: id, side: "over", americanOdds: -115, line: 27.5 },
      { id: `${id}-under`, marketId: id, side: "under", americanOdds: -105, line: 27.5 },
    ],
  });
  const propLeg = (id: string, eventId: string): BetLegInput => ({
    selectionId: `${id}-over`, eventId, marketType: "player_prop", side: "over", americanOdds: -115, line: 27.5,
    propType: "points", playerName: "Rex Thunderfoot",
  });
  const withProp = (legs: BetLegInput[]) =>
    base({ legs, markets: new Map([["m1", mkt("m1", "e1")], ["p1", propMarket("p1", "e1")], ["p2", propMarket("p2", "e2")]]) });

  it("allows a single prop bet", () => {
    expect(codes(withProp([propLeg("p1", "e1")]))).toEqual([]);
  });
  it("allows a parlay of props on different events", () => {
    expect(codes(withProp([propLeg("p1", "e1"), propLeg("p2", "e2")]))).toEqual([]);
  });
  it("rejects a prop plus a game line on the same event", () => {
    expect(codes(withProp([propLeg("p1", "e1"), leg("m1", "e1")]))).toEqual(["duplicate_event"]);
  });
  it("detects line changes on props", () => {
    const i = withProp([{ ...propLeg("p1", "e1"), line: 26.5 }]);
    expect(codes(i)).toEqual(["line_changed"]);
  });
});
