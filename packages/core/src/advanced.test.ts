import { describe, expect, it } from "vitest";
import {
  CLOSE_MARGIN,
  MAX_SGP_LEGS,
  SGP_EXTRA_MARGIN,
  TEASER_PAYOUT_AMERICAN,
  TEASER_POINTS,
  americanToDecimal,
  bivariateJointProbability,
  closeValue,
  combinations,
  normalCdf,
  normalQuantile,
  priceSgp,
  roundRobinCount,
  roundRobinShapeError,
  settleBetOfKind,
  settleTeaser,
  sgpPairIssue,
  sgpValidateLegs,
  teaserLine,
  teaserPayout,
  validateSlip,
  type Market,
  type SgpLeg,
  type SportEvent,
} from "./index";

// ---- tiny seeded RNG for a Monte Carlo cross-check in tests only (never at request time) ----
function lcg(seed: number) {
  let s = seed >>> 0;
  const next = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  return () => {
    const u1 = Math.max(next(), 1e-12);
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * next());
  };
}

describe("normal helpers", () => {
  it("quantile inverts the cdf", () => {
    for (const p of [0.001, 0.02, 0.2, 0.5, 0.77, 0.99]) expect(normalCdf(normalQuantile(p))).toBeCloseTo(p, 5);
  });

  it("bivariate joint matches Monte Carlo and the Frechet bounds", () => {
    const z = lcg(42);
    for (const [pA, pB, rho] of [
      [0.5, 0.5, 0.4],
      [0.6, 0.3, 0.7],
      [0.45, 0.55, -0.5],
    ] as const) {
      const a = normalQuantile(1 - pA);
      const b = normalQuantile(1 - pB);
      let hit = 0;
      const n = 400_000;
      for (let i = 0; i < n; i++) {
        const x = z();
        const y = rho * x + Math.sqrt(1 - rho * rho) * z();
        if (x > a && y > b) hit++;
      }
      expect(bivariateJointProbability(pA, pB, rho)).toBeCloseTo(hit / n, 2);
    }
    expect(bivariateJointProbability(0.6, 0.7, 1)).toBe(0.6);
    expect(bivariateJointProbability(0.6, 0.7, -1)).toBeCloseTo(0.3);
    expect(bivariateJointProbability(0.3, 0.4, -1)).toBe(0);
    expect(bivariateJointProbability(0.3, 0.4, 0)).toBeCloseTo(0.12);
  });
});

// ---------------------------------------------------------------------------
// SGP
// ---------------------------------------------------------------------------

let n = 0;
function leg(p: Partial<SgpLeg> & Pick<SgpLeg, "marketType" | "side">): SgpLeg {
  n++;
  return {
    selectionId: `sel-${n}`,
    marketId: `mkt-${p.marketType}-${p.playerName ?? ""}`,
    eventId: "ev1",
    line: null,
    americanOdds: -110,
    probNoVig: 0.5,
    ...p,
  };
}
const ml = (side: "home" | "away", prob = 0.5, odds = -110) => leg({ marketType: "moneyline", side, probNoVig: prob, americanOdds: odds, marketId: "ml", selectionId: `ml-${side}` });
const spread = (side: "home" | "away", line: number) => leg({ marketType: "spread", side, line, marketId: "sp", selectionId: `sp-${side}` });
const total = (side: "over" | "under") => leg({ marketType: "total", side, line: 224.5, marketId: "tot", selectionId: `tot-${side}` });
const prop = (name: string, side: "over" | "under", team: "home" | "away") =>
  leg({ marketType: "player_prop", side, line: 25.5, propType: "points", playerName: name, playerTeam: team, marketId: `pp-${name}`, selectionId: `pp-${name}-${side}` });

describe("SGP legality", () => {
  it("forbids both sides of a market and duplicates", () => {
    expect(sgpPairIssue(ml("home"), ml("away"))?.code).toBe("contradictory_legs");
    expect(sgpPairIssue(total("over"), total("under"))?.code).toBe("contradictory_legs");
    expect(sgpPairIssue(prop("A", "over", "home"), prop("A", "under", "home"))?.code).toBe("contradictory_legs");
    const a = total("over");
    expect(sgpPairIssue(a, a)?.code).toBe("duplicate_selection");
  });

  it("forbids moneyline + spread on the same side (one implies the other)", () => {
    expect(sgpPairIssue(ml("home"), spread("home", -3.5))?.code).toBe("redundant_legs");
    expect(sgpPairIssue(ml("home"), spread("home", 7.5))?.code).toBe("redundant_legs");
  });

  it("forbids ML on X with the other side Y laying points, allows Y getting points", () => {
    expect(sgpPairIssue(ml("home"), spread("away", -3.5))?.code).toBe("contradictory_legs");
    expect(sgpPairIssue(ml("home"), spread("away", 0))?.code).toBe("contradictory_legs");
    expect(sgpPairIssue(ml("home"), spread("away", 3.5))).toBeNull();
  });

  it("allows correlated but distinct legs", () => {
    expect(sgpPairIssue(total("over"), prop("A", "over", "home"))).toBeNull();
    expect(sgpPairIssue(ml("home"), prop("A", "over", "home"))).toBeNull();
    expect(sgpPairIssue(spread("home", -3.5), total("under"))).toBeNull();
  });

  it("enforces 2..6 legs, one event, and a known player team", () => {
    expect(sgpValidateLegs([total("over")], "NBA").map((i) => i.code)).toContain("too_few_legs");
    const seven = Array.from({ length: MAX_SGP_LEGS + 1 }, (_, i) => prop(`P${i}`, "over", "home"));
    expect(sgpValidateLegs(seven, "NBA").map((i) => i.code)).toContain("too_many_legs");
    const other = { ...total("over"), eventId: "ev2" };
    expect(sgpValidateLegs([other, ml("home")], "NBA").map((i) => i.code)).toContain("sgp_multiple_events");
    const noTeam = { ...prop("A", "over", "home"), playerTeam: null };
    expect(sgpValidateLegs([noTeam, total("over")], "NBA").map((i) => i.code)).toContain("unknown_player_team");
  });
});

describe("SGP pricing", () => {
  it("independent legs (ML + total in the simulated model) pay the parlay price less the SGP margin", () => {
    const r = priceSgp([ml("home"), total("over")], "NBA");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.price.adjustment).toBeCloseTo(1, 6);
    expect(r.price.baseDecimal).toBeCloseTo(americanToDecimal(-110) ** 2, 9);
    expect(r.price.decimal).toBeCloseTo(r.price.baseDecimal * (1 - SGP_EXTRA_MARGIN), 9);
  });

  it("positively correlated legs are priced shorter than a plain parlay; more correlation, shorter price", () => {
    const base = americanToDecimal(-110) ** 2 * (1 - SGP_EXTRA_MARGIN);
    const homeML = priceSgp([ml("home"), prop("Star", "over", "home")], "NBA");
    const overProp = priceSgp([total("over"), prop("Star", "over", "home")], "NBA");
    if (!homeML.ok || !overProp.ok) throw new Error("expected priced");
    expect(homeML.price.decimal).toBeLessThan(base);
    expect(overProp.price.decimal).toBeLessThan(base);
    // totals correlate more with a player's points than the moneyline does (0.818 vs 0.577 to team score)
    expect(overProp.price.adjustment).toBeLessThan(homeML.price.adjustment);
    // NFL passing yards depend far more on the game script than NBA points do
    const nfl = priceSgp([ml("home"), { ...prop("QB", "over", "home"), propType: "pass_yds" }], "NFL");
    if (!nfl.ok) throw new Error("expected priced");
    expect(nfl.price.adjustment).toBeLessThan(homeML.price.adjustment);
  });

  it("opposite-direction legs are never boosted", () => {
    const r = priceSgp([ml("home"), prop("Star", "over", "away")], "NBA"); // home win vs away star over: negative
    if (!r.ok) throw new Error("expected priced");
    expect(r.price.adjustment).toBe(1);
    const middle = priceSgp([ml("home", 0.6, -150), spread("away", 7.5)], "NBA");
    if (!middle.ok) throw new Error("expected priced");
    expect(middle.price.adjustment).toBe(1);
  });

  it("agrees with a Monte Carlo of the latent model within tolerance", () => {
    // ML(home) & home star over & total over: simulate margin/total and a player stat linked to the home score.
    const z = lcg(7);
    const marginSd = 12;
    const totalSd = 17;
    const rho = 0.325;
    const legs = [ml("home"), total("over"), prop("Star", "over", "home")];
    const r = priceSgp(legs, "NBA");
    if (!r.ok) throw new Error("expected priced");
    let all = 0;
    const N = 300_000;
    for (let i = 0; i < N; i++) {
      const u = z();
      const v = z();
      const homeScoreStd = (marginSd * u + totalSd * v) / Math.hypot(marginSd, totalSd);
      const stat = rho * homeScoreStd + Math.sqrt(1 - rho * rho) * z();
      if (u > 0 && v > 0 && stat > 0) all++;
    }
    // jointProb is a pairwise-product approximation for 3 legs: within 15% relative of the simulation
    expect(Math.abs(r.price.jointProb - all / N) / (all / N)).toBeLessThan(0.15);
  });

  it("refuses combinations too short to price", () => {
    const heavy = [prop("A", "over", "home"), prop("B", "over", "home"), prop("C", "over", "home"), ml("home", 0.99, -10000)];
    for (const l of heavy) l.probNoVig = 0.99;
    heavy.forEach((l) => (l.americanOdds = -10000));
    const r = priceSgp(heavy, "NFL");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues[0]!.code).toBe("price_too_short");
  });
});

describe("validateSlip sgp mode", () => {
  const ev: SportEvent = { id: "e", league: "NBA", homeTeam: "H", awayTeam: "A", startsAt: new Date("2030-01-01T00:00:00Z"), status: "scheduled", homeScore: null, awayScore: null };
  const markets = new Map<string, Market>([
    ["m1", { id: "m1", eventId: "e", type: "moneyline", status: "open", selections: [{ id: "s1", marketId: "m1", side: "home", americanOdds: -110, line: null }] }],
    ["m2", { id: "m2", eventId: "e", type: "total", status: "open", selections: [{ id: "s2", marketId: "m2", side: "over", americanOdds: -110, line: 220.5 }] }],
  ]);
  const legs = [
    { selectionId: "s1", eventId: "e", marketType: "moneyline" as const, side: "home" as const, americanOdds: -110, line: null },
    { selectionId: "s2", eventId: "e", marketType: "total" as const, side: "over" as const, americanOdds: -110, line: 220.5 },
  ];
  const base = { stake: 100, balance: 1000, legs, now: new Date("2029-01-01T00:00:00Z"), events: new Map([["e", ev]]), markets };
  it("allows same-event legs only in sgp mode", () => {
    const std = validateSlip(base);
    expect(!std.ok && std.errors.some((e) => e.code === "duplicate_event")).toBe(true);
    expect(validateSlip({ ...base, mode: "sgp" })).toEqual({ ok: true });
  });
  it("caps sgp legs at 6 and needs 2", () => {
    const one = validateSlip({ ...base, mode: "sgp", legs: [legs[0]!] });
    expect(!one.ok && one.errors.some((e) => e.code === "too_few_legs")).toBe(true);
    const seven = validateSlip({ ...base, mode: "sgp", legs: Array.from({ length: 7 }, () => legs[0]!) });
    expect(!seven.ok && seven.errors.some((e) => e.code === "too_many_legs")).toBe(true);
  });
  it("live mode requires a live event", () => {
    const live = validateSlip({ ...base, live: true, legs: [legs[0]!] });
    expect(!live.ok && live.errors.some((e) => e.code === "not_live")).toBe(true);
    const started = { ...ev, status: "live" as const };
    expect(validateSlip({ ...base, live: true, legs: [legs[0]!], now: new Date("2030-01-01T00:30:00Z"), events: new Map([["e", started]]) })).toEqual({ ok: true });
  });
});

// ---------------------------------------------------------------------------
// Teasers
// ---------------------------------------------------------------------------

describe("teasers", () => {
  it("moves lines in the bettor's favour by the league's points", () => {
    expect(teaserLine({ marketType: "spread", side: "home", line: -7.5 }, "NFL")).toBe(-1.5);
    expect(teaserLine({ marketType: "spread", side: "away", line: 3.5 }, "NFL")).toBe(9.5);
    expect(teaserLine({ marketType: "total", side: "over", line: 47.5 }, "NFL")).toBe(41.5);
    expect(teaserLine({ marketType: "total", side: "under", line: 47.5 }, "NFL")).toBe(53.5);
    expect(teaserLine({ marketType: "spread", side: "home", line: -4.5 }, "NBA")).toBe(-0.5);
    expect(teaserLine({ marketType: "total", side: "over", line: 224.5 }, "NBA")).toBe(220.5);
    expect(TEASER_POINTS).toEqual({ NFL: 6, NBA: 4 });
    expect(() => teaserLine({ marketType: "moneyline", side: "home", line: null }, "NFL")).toThrow();
  });

  it("fixed payout table: 2 legs -120, 3 legs +150 (NFL)", () => {
    expect(TEASER_PAYOUT_AMERICAN.NFL[2]).toBe(-120);
    expect(teaserPayout(120, "NFL", 2)).toBe(220); // risk 120 to win 100
    expect(teaserPayout(100, "NFL", 3)).toBe(250);
    expect(() => teaserPayout(100, "NFL", 7)).toThrow();
  });

  it("settles by tiers: loss, all win, push drops a tier, all push refunds", () => {
    expect(settleTeaser(100, ["won", "lost", "won"], "NFL")).toEqual({ status: "lost", payout: 0 });
    expect(settleTeaser(100, ["won", "won", "won"], "NFL")).toEqual({ status: "won", payout: 250 });
    // 3-leg teaser with one push pays as a 2-leg teaser
    expect(settleTeaser(120, ["won", "won", "push"], "NFL")).toEqual({ status: "won", payout: 220 });
    // 4 legs, two push: 2-leg tier
    expect(settleTeaser(120, ["won", "push", "won", "void"], "NFL")).toEqual({ status: "won", payout: 220 });
    // only one winner left: stake back
    expect(settleTeaser(100, ["won", "push"], "NFL")).toEqual({ status: "push", payout: 100 });
    expect(settleTeaser(100, ["push", "push"], "NFL")).toEqual({ status: "push", payout: 100 });
    expect(settleTeaser(100, ["void", "void"], "NFL")).toEqual({ status: "void", payout: 100 });
    expect(settleBetOfKind({ kind: "teaser", stake: 100, potentialPayout: 250, league: "NBA", results: [{ americanOdds: -110, result: "won" }, { americanOdds: -110, result: "won" }] })).toEqual({ status: "won", payout: 230 });
  });

  it("table is calibrated: the best-case leg (NFL total, 6 pts) still loses to the house at every tier", () => {
    // P(total within +6 of the line) with sd 10 is about 0.726; NBA spread +4 with sd 12 is about 0.63.
    const best = { NFL: 0.726, NBA: 0.631 } as const;
    for (const lg of ["NFL", "NBA"] as const)
      for (const legs of [2, 3, 4, 5, 6]) {
        const ev = best[lg] ** legs * americanToDecimal(TEASER_PAYOUT_AMERICAN[lg][legs]!);
        expect(ev).toBeLessThan(1);
      }
  });
});

// ---------------------------------------------------------------------------
// Round robins
// ---------------------------------------------------------------------------

describe("round robins", () => {
  it("enumerates combinations", () => {
    expect(combinations(4, 2)).toEqual([[0, 1], [0, 2], [0, 3], [1, 2], [1, 3], [2, 3]]);
    expect(combinations(3, 3)).toEqual([[0, 1, 2]]);
    for (const [N, k] of [[3, 2], [5, 3], [8, 4], [8, 7]] as const) {
      expect(combinations(N, k)).toHaveLength(roundRobinCount(N, k));
      expect(new Set(combinations(N, k).map((c) => c.join(","))).size).toBe(roundRobinCount(N, k));
    }
    expect(roundRobinCount(8, 4)).toBe(70);
  });

  it("validates the shape", () => {
    expect(roundRobinShapeError(2, 2)).not.toBeNull();
    expect(roundRobinShapeError(9, 2)).not.toBeNull();
    expect(roundRobinShapeError(4, 1)).not.toBeNull();
    expect(roundRobinShapeError(4, 4)).not.toBeNull();
    expect(roundRobinShapeError(4, 3)).toBeNull();
    expect(roundRobinShapeError(3, 2)).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Close bet
// ---------------------------------------------------------------------------

describe("closeValue", () => {
  it("a single priced at its fair probability is worth stake x decimal x p x (1 - margin)", () => {
    const q = closeValue(1000, [{ americanOdds: 100, result: null, fairProb: 0.5 }]);
    expect(q).toMatchObject({ ok: true, value: Math.floor(1000 * 2 * 0.5 * (1 - CLOSE_MARGIN)), fairValue: 1000 });
  });

  it("locks in won legs, drops pushes, prices the rest", () => {
    const q = closeValue(100, [
      { americanOdds: 100, result: "won", fairProb: null },
      { americanOdds: -110, result: "push", fairProb: null },
      { americanOdds: 150, result: null, fairProb: 0.5 },
    ]);
    const fair = 100 * 2 * 2.5 * 0.5;
    expect(q).toEqual({ ok: true, value: Math.floor(fair * 0.95), fairValue: fair });
  });

  it("is unavailable when lost, unpriced, fully decided, or worthless", () => {
    expect(closeValue(100, [{ americanOdds: 100, result: "lost", fairProb: null }, { americanOdds: 100, result: null, fairProb: 0.5 }])).toEqual({ ok: false, reason: "leg_lost" });
    expect(closeValue(100, [{ americanOdds: 100, result: null, fairProb: null }])).toEqual({ ok: false, reason: "not_priced" });
    expect(closeValue(100, [{ americanOdds: 100, result: "won", fairProb: null }])).toEqual({ ok: false, reason: "all_decided" });
    expect(closeValue(10, [{ americanOdds: 100, result: null, fairProb: 0.0001 }])).toEqual({ ok: false, reason: "value_too_low" });
  });

  it("never exceeds the potential payout and a certain winner closes below it", () => {
    const q = closeValue(100, [{ americanOdds: -200, result: null, fairProb: 1 }]);
    expect(q.ok && q.value).toBeLessThan(150); // 100 x 1.5 x 0.99 (clamped) x 0.95
  });
});

describe("settleBetOfKind sgp", () => {
  const w = { americanOdds: -110, result: "won" as const };
  it("pays the locked price only when every leg wins", () => {
    expect(settleBetOfKind({ kind: "sgp", stake: 100, potentialPayout: 321, results: [w, w] })).toEqual({ status: "won", payout: 321 });
    expect(settleBetOfKind({ kind: "sgp", stake: 100, potentialPayout: 321, results: [w, { americanOdds: -110, result: "lost" }] })).toEqual({ status: "lost", payout: 0 });
    expect(settleBetOfKind({ kind: "sgp", stake: 100, potentialPayout: 321, results: [w, { americanOdds: -110, result: "push" }] })).toEqual({ status: "push", payout: 100 });
    expect(settleBetOfKind({ kind: "sgp", stake: 100, potentialPayout: 321, results: [w, { americanOdds: -110, result: "void" }] })).toEqual({ status: "void", payout: 100 });
  });
  it("standard delegates to settleBet", () => {
    expect(settleBetOfKind({ kind: "standard", stake: 100, potentialPayout: 0, results: [w, w] })).toMatchObject({ status: "won" });
  });
});
