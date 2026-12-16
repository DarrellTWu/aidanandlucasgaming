import { describe, expect, it } from "vitest";
import {
  advancesTo,
  bracketRoundCount,
  bracketRoundName,
  bracketStartOptions,
  bracketWinner,
  bracketWinnerFromScores,
  cadenceForLeague,
  firstLivePeriod,
  isValidBracketStart,
  nextPowerOfTwo,
  periodWindow,
  planBracket,
  seedEntrants,
  seedOrder,
  tiebreakHash,
} from "./brackets";

const d = (s: string) => new Date(s);

describe("seeding", () => {
  it("orders seeds in standard bracket order", () => {
    expect(seedOrder(2)).toEqual([1, 2]);
    expect(seedOrder(4)).toEqual([1, 4, 2, 3]);
    expect(seedOrder(8)).toEqual([1, 8, 4, 5, 2, 7, 3, 6]);
    expect(seedOrder(16).slice(0, 4)).toEqual([1, 16, 8, 9]);
    expect(() => seedOrder(6)).toThrow();
  });

  it("keeps seeds 1 and 2 in opposite halves and every adjacent pair summing to size+1", () => {
    for (const size of [4, 8, 16]) {
      const o = seedOrder(size);
      expect(new Set(o).size).toBe(size);
      for (let i = 0; i < size; i += 2) expect(o[i]! + o[i + 1]!).toBe(size + 1);
      expect(o.indexOf(1)).toBeLessThan(size / 2);
      expect(o.indexOf(2)).toBeGreaterThanOrEqual(size / 2);
    }
  });

  it("seeds by rating, highest first", () => {
    const s = seedEntrants(
      [
        { userId: "a", rating: 1200 },
        { userId: "b", rating: 1400 },
        { userId: "c", rating: 1100 },
      ],
      "x",
    );
    expect(s.map((e) => [e.userId, e.seed])).toEqual([["b", 1], ["a", 2], ["c", 3]]);
  });

  it("breaks equal ratings with a stable hash that depends on the bracket id", () => {
    const people = ["a", "b", "c", "d", "e", "f"].map((userId) => ({ userId, rating: 1200 }));
    const one = seedEntrants(people, "bracket-1").map((e) => e.userId);
    expect(seedEntrants([...people].reverse(), "bracket-1").map((e) => e.userId)).toEqual(one);
    const other = seedEntrants(people, "bracket-2").map((e) => e.userId);
    expect(other).not.toEqual(one);
    expect(tiebreakHash("s", "u")).toBe(tiebreakHash("s", "u"));
  });
});

describe("planBracket", () => {
  it("full bracket has no byes", () => {
    const p = planBracket(8);
    expect(p.size).toBe(8);
    expect(p.rounds).toBe(3);
    expect(p.matches).toHaveLength(7);
    expect(p.matches.filter((m) => m.round === 0).every((m) => !m.bye)).toBe(true);
    expect(p.matches.filter((m) => m.round === 0).map((m) => [m.seedA, m.seedB])).toEqual([[1, 8], [4, 5], [2, 7], [3, 6]]);
  });

  it("rounds up to the next power of two and gives the top seeds the byes", () => {
    const p = planBracket(5);
    expect(p.size).toBe(8);
    const byes = p.matches.filter((m) => m.bye);
    expect(byes).toHaveLength(3);
    const byeSeeds = byes.map((m) => m.seedA ?? m.seedB).sort();
    expect(byeSeeds).toEqual([1, 2, 3]);
    // The only real round-one match is 4 v 5.
    expect(p.matches.filter((m) => m.round === 0 && !m.bye).map((m) => [m.seedA, m.seedB])).toEqual([[4, 5]]);
  });

  it("three entrants: seed 1 has a bye, 2 v 3 then the final", () => {
    const p = planBracket(3);
    expect(p.size).toBe(4);
    expect(p.matches.filter((m) => m.bye)).toHaveLength(1);
    expect(p.matches.find((m) => m.bye)).toMatchObject({ seedA: 1, seedB: null });
  });

  it("never schedules two byes in one match and keeps bye count = size - entrants", () => {
    for (let n = 3; n <= 16; n++) {
      const p = planBracket(n);
      expect(p.matches.filter((m) => m.round === 0 && m.seedA === null && m.seedB === null)).toHaveLength(0);
      expect(p.matches.filter((m) => m.bye)).toHaveLength(p.size - n);
    }
  });

  it("math helpers", () => {
    expect(nextPowerOfTwo(5)).toBe(8);
    expect(nextPowerOfTwo(8)).toBe(8);
    expect(bracketRoundCount(9)).toBe(4);
    expect(() => planBracket(1)).toThrow();
  });
});

describe("advancement", () => {
  it("routes winners to the next round, even slots to side a", () => {
    expect(advancesTo(0, 0, 3)).toEqual({ round: 1, slot: 0, side: "a" });
    expect(advancesTo(0, 1, 3)).toEqual({ round: 1, slot: 0, side: "b" });
    expect(advancesTo(0, 3, 3)).toEqual({ round: 1, slot: 1, side: "b" });
    expect(advancesTo(1, 1, 3)).toEqual({ round: 2, slot: 0, side: "b" });
    expect(advancesTo(2, 0, 3)).toBeNull();
  });

  it("higher score advances; a draw goes to the higher seed", () => {
    const a = { userId: "a", seed: 4 };
    const b = { userId: "b", seed: 5 };
    expect(bracketWinner(a, b, "a")).toEqual({ winner: a, decidedBy: "score" });
    expect(bracketWinner(a, b, "b")).toEqual({ winner: b, decidedBy: "score" });
    expect(bracketWinner(a, b, "draw")).toEqual({ winner: a, decidedBy: "seed" });
    expect(bracketWinner(b, a, "draw")).toEqual({ winner: a, decidedBy: "seed" });
  });

  it("applies duel rules: a bettor beats a non-bettor, neither bet is a draw", () => {
    const a = { userId: "a", seed: 1, score: 900, played: true };
    const b = { userId: "b", seed: 8, score: 1000, played: false };
    expect(bracketWinnerFromScores(a, b).winner.userId).toBe("a");
    expect(bracketWinnerFromScores({ ...a, played: false, score: 1000 }, b)).toMatchObject({ decidedBy: "seed", winner: { userId: "a" } });
    expect(bracketWinnerFromScores({ ...a, score: 1100 }, { ...b, played: true, score: 1100 })).toMatchObject({ decidedBy: "seed" });
  });

  it("names rounds from the final backwards", () => {
    expect([0, 1, 2, 3].map((r) => bracketRoundName(r, 4))).toEqual(["Round of 16", "Quarterfinals", "Semifinals", "Final"]);
    expect(bracketRoundName(0, 2)).toBe("Semifinals");
  });
});

describe("round windows", () => {
  const first = d("2026-12-17T05:00:00Z"); // midnight New York
  it("NBA is daily, NFL weekly", () => {
    expect(cadenceForLeague("NBA")).toBe("daily");
    expect(cadenceForLeague("NFL")).toBe("weekly");
  });

  it("daily periods are consecutive New York days", () => {
    expect(periodWindow("daily", first, 0)).toEqual({ startsAt: d("2026-12-17T05:00:00Z"), endsAt: d("2026-12-18T05:00:00Z") });
    expect(periodWindow("daily", first, 2).startsAt).toEqual(d("2026-12-19T05:00:00Z"));
  });

  it("weekly periods are seven days and DST-safe", () => {
    const mon = d("2027-03-08T05:00:00Z"); // Monday before the March 14 spring-forward
    const w1 = periodWindow("weekly", mon, 1);
    expect(w1.startsAt).toEqual(d("2027-03-15T04:00:00Z"));
    expect(w1.endsAt).toEqual(d("2027-03-22T04:00:00Z"));
  });

  it("skips periods that already ended", () => {
    expect(firstLivePeriod("daily", first, 1, d("2026-12-18T10:00:00Z"))).toBe(1);
    expect(firstLivePeriod("daily", first, 1, d("2026-12-19T10:00:00Z"))).toBe(2);
    expect(firstLivePeriod("daily", first, 0, d("2026-12-16T10:00:00Z"))).toBe(0);
  });

  it("offers future start days only", () => {
    const now = d("2026-12-16T18:00:00Z"); // Wed Dec 16
    const nba = bracketStartOptions("NBA", now);
    expect(nba.map((o) => o.dayId)).toEqual(["2026-12-17", "2026-12-18", "2026-12-19"]);
    const nfl = bracketStartOptions("NFL", now);
    expect(nfl.map((o) => o.dayId)).toEqual(["2026-12-21", "2026-12-28", "2027-01-04"]);
    expect(isValidBracketStart("NFL", nfl[0]!.startsAt, now)).toBe(true);
    expect(isValidBracketStart("NFL", d("2026-12-17T05:00:00Z"), now)).toBe(false);
  });
});
