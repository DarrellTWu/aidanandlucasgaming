import { describe, expect, it } from "vitest";
import { rankPeriodScores, rankSkill, rankStandings, rankYearProfit, seasonProfit, sharpness, sharpnessFromSums, skillMinLegs } from "./leaderboard";
import { yearBounds } from "./season";

const row = (userId: string, profit: number, settledBets = 10, granted = 10_000, openStakes = 0) => ({
  userId, displayName: userId, balance: granted + profit - openStakes, openStakes, granted, settledBets,
});

describe("seasonProfit", () => {
  it("computes", () => {
    expect(seasonProfit({ balance: 10_000, openStakes: 0, granted: 10_000 })).toBe(0);
    expect(seasonProfit({ balance: 9_000, openStakes: 500, granted: 10_000 })).toBe(-500);
    expect(seasonProfit({ balance: 10_050, openStakes: 0, granted: 20_000 })).toBe(-9_950);
  });
});

describe("rankStandings", () => {
  it("competition ranking with ties", () => {
    const out = rankStandings([row("a", 100), row("b", 300), row("c", 100), row("d", 50)]);
    expect(out.map((r) => [r.userId, r.rank])).toEqual([["b", 1], ["a", 2], ["c", 2], ["d", 4]]);
  });
  it("ineligible after eligible, null rank, ties not counted", () => {
    const out = rankStandings([row("x", 9999, 9), row("a", 10), row("b", 20, 10), row("y", 5000, 0)]);
    expect(out.map((r) => [r.userId, r.rank, r.eligible])).toEqual([
      ["b", 1, true], ["a", 2, true], ["x", null, false], ["y", null, false],
    ]);
  });
  it("eligibility boundary", () => {
    expect(rankStandings([row("a", 0, 10)])[0]!.eligible).toBe(true);
    expect(rankStandings([row("a", 0, 9)])[0]!.eligible).toBe(false);
  });
  it("tie-break: settledBets desc then userId; rank still tied", () => {
    const out = rankStandings([row("z", 100, 12), row("b", 100, 10), row("a", 100, 10)]);
    expect(out.map((r) => r.userId)).toEqual(["z", "a", "b"]);
    expect(out.map((r) => r.rank)).toEqual([1, 1, 1]);
  });
  it("includes profit, open stakes and top-ups", () => {
    const [r] = rankStandings([row("a", -9000, 10, 20_000, 500)]);
    expect(r!.profit).toBe(-9000);
  });
  it("handles empty, does not mutate", () => {
    expect(rankStandings([])).toEqual([]);
    const input = [row("a", 1), row("b", 2)];
    rankStandings(input);
    expect(input.map((r) => r.userId)).toEqual(["a", "b"]);
  });
});

describe("rankPeriodScores", () => {
  const p = (userId: string, profit: number, settledBets: number) => ({ userId, displayName: userId, profit, settledBets });
  it("applies the caller's minimum and ranks with ties", () => {
    const out = rankPeriodScores([p("a", 100, 5), p("b", 500, 4), p("c", 100, 7), p("d", -50, 5)], 5);
    expect(out.map((r) => [r.userId, r.rank, r.eligible])).toEqual([
      ["c", 1, true], ["a", 1, true], ["d", 3, true], ["b", null, false],
    ]);
  });
  it("handles empty input", () => {
    expect(rankPeriodScores([], 5)).toEqual([]);
  });
});

describe("sharpness", () => {
  const legs = (n: number, p: number, wins: number) => Array.from({ length: n }, (_, i) => ({ p, won: i < wins }));

  it("is 0 with no legs", () => {
    expect(sharpness([])).toEqual({ z: 0, hitRate: 0, marketRate: 0, n: 0 });
  });

  it("matches the formula: coin flips, 60 of 100 won", () => {
    const s = sharpness(legs(100, 0.5, 60));
    expect(s.n).toBe(100);
    expect(s.hitRate).toBeCloseTo(0.6);
    expect(s.marketRate).toBeCloseTo(0.5);
    expect(s.z).toBeCloseTo(10 / 5); // (60-50)/sqrt(100*.25)
  });

  it("is negative when underperforming the market and 0 when exactly on it", () => {
    expect(sharpness(legs(100, 0.5, 40)).z).toBeCloseTo(-2);
    expect(sharpness(legs(100, 0.5, 50)).z).toBeCloseTo(0);
  });

  it("clamps p to [0.05, 0.95]", () => {
    const hi = sharpness([{ p: 0.999, won: true }, { p: 1, won: false }]);
    const lo = sharpness([{ p: 0.001, won: true }, { p: 0, won: true }]);
    expect(hi.marketRate).toBeCloseTo(0.95);
    expect(lo.marketRate).toBeCloseTo(0.05);
    // A 1-in-1000 long shot hit counts as a 5% shot, not as a 999x surprise.
    expect(sharpness([{ p: 0.001, won: true }]).z).toBeCloseTo(0.95 / Math.sqrt(0.05 * 0.95));
    expect(sharpness([{ p: 0.001, won: true }])).toEqual(sharpness([{ p: 0.05, won: true }]));
  });

  it("small samples: 3-for-3 on even money scores below a modest 120-leg record", () => {
    const hot = sharpness(legs(3, 0.5, 3)).z; // 1.5 / sqrt(.75) = 1.73
    const grinder = sharpness(legs(120, 0.5, 72)).z; // 12 / sqrt(30) = 2.19
    expect(hot).toBeCloseTo(1.732, 2);
    expect(grinder).toBeGreaterThan(hot);
  });

  it("sharpnessFromSums agrees with sharpness", () => {
    const l = [{ p: 0.4, won: true }, { p: 0.7, won: false }, { p: 0.55, won: true }];
    const sums = { n: 3, wins: 2, sumP: 0.4 + 0.7 + 0.55, sumVar: 0.4 * 0.6 + 0.7 * 0.3 + 0.55 * 0.45 };
    expect(sharpnessFromSums(sums).z).toBeCloseTo(sharpness(l).z);
  });
});

describe("rankSkill", () => {
  const r = (userId: string, n: number, wins: number, p = 0.5) => ({ userId, displayName: userId, n, wins, sumP: n * p, sumVar: n * p * (1 - p) });

  it("ranks eligible by z, then legs; ineligible are unranked", () => {
    const out = rankSkill([r("a", 100, 60), r("b", 30, 20), r("c", 5, 5), r("d", 100, 50)], 30);
    expect(out.map((x) => [x.userId, x.rank])).toEqual([["a", 1], ["b", 2], ["d", 3], ["c", null]]);
  });

  it("shares a rank when displayed z ties", () => {
    const out = rankSkill([r("a", 100, 60), r("b", 100, 60), r("c", 100, 55)], 30);
    expect(out.map((x) => x.rank)).toEqual([1, 1, 3]);
  });

  it("eligibility minimums by period", () => {
    expect(skillMinLegs("week")).toBe(15);
    expect(skillMinLegs("month")).toBe(30);
    expect(skillMinLegs("year")).toBe(30);
    expect(rankSkill([r("a", 15, 10)], skillMinLegs("week"))[0]!.rank).toBe(1);
    expect(rankSkill([r("a", 29, 20)], skillMinLegs("month"))[0]!.rank).toBeNull();
  });
});

describe("rankYearProfit", () => {
  it("needs 50 settled bets", () => {
    const out = rankYearProfit([
      { userId: "a", displayName: "a", profit: 900, settledBets: 49 },
      { userId: "b", displayName: "b", profit: 100, settledBets: 50 },
    ]);
    expect(out.map((x) => [x.userId, x.rank])).toEqual([["b", 1], ["a", null]]);
  });
});

describe("yearBounds", () => {
  it("is the New York calendar year", () => {
    expect(yearBounds(2026)).toEqual({ start: new Date("2026-01-01T05:00:00Z"), end: new Date("2027-01-01T05:00:00Z") });
    expect(() => yearBounds(26)).toThrow(RangeError);
  });
});
