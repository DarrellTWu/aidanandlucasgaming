import { describe, expect, it } from "vitest";
import { rankPeriodScores, rankStandings, seasonProfit } from "./leaderboard";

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
