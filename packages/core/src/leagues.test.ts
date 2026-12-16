import { describe, expect, it } from "vitest";
import {
  leagueMonthOptions,
  leagueShape,
  leagueStandings,
  leagueWeeksFor,
  mondaysOfMonth,
  playoffSemis,
  playoffWindows,
  roundRobinPairings,
  shuffleRoster,
  type LeagueResult,
} from "./leagues";

const d = (s: string) => new Date(s);
const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${i + 1}`);

describe("calendar", () => {
  it("finds the Mondays of a month", () => {
    expect(mondaysOfMonth("2026-12")).toEqual(["2026-12-07", "2026-12-14", "2026-12-21", "2026-12-28"]);
    expect(mondaysOfMonth("2027-02")).toEqual(["2027-02-01", "2027-02-08", "2027-02-15", "2027-02-22"]);
    expect(mondaysOfMonth("2027-03")).toHaveLength(5);
    expect(() => mondaysOfMonth("bad")).toThrow();
  });

  it("only future Mondays count, Monday-to-Monday New York weeks", () => {
    const weeks = leagueWeeksFor("2026-12", d("2026-12-16T15:00:00Z"));
    expect(weeks.map((w) => w.mondayId)).toEqual(["2026-12-21", "2026-12-28"]);
    expect(weeks[0]!.startsAt).toEqual(d("2026-12-21T05:00:00Z"));
    expect(weeks[0]!.endsAt).toEqual(weeks[1]!.startsAt);
  });

  it("offers this month and next, dropping months with fewer than two weeks left", () => {
    expect(leagueMonthOptions(d("2026-12-16T15:00:00Z")).map((o) => o.monthId)).toEqual(["2026-12", "2027-01"]);
    expect(leagueMonthOptions(d("2026-12-23T15:00:00Z")).map((o) => o.monthId)).toEqual(["2027-01"]);
  });

  it("shape: playoffs need 4+ members", () => {
    expect(leagueShape(4, 4)).toEqual({ regularWeeks: 3, playoffs: true });
    expect(leagueShape(3, 4)).toEqual({ regularWeeks: 4, playoffs: false });
    expect(leagueShape(8, 2)).toEqual({ regularWeeks: 1, playoffs: true });
  });
});

describe("roundRobinPairings", () => {
  const pairKey = (a: string, b: string) => [a, b].sort().join("|");

  it("even roster: everyone plays every week and each pair meets once per cycle", () => {
    for (const n of [2, 4, 6, 8, 16]) {
      const players = ids(n);
      const sched = roundRobinPairings(players, n - 1);
      const seen = new Set<string>();
      for (const week of sched) {
        const inWeek = week.flatMap((p) => [p.a, p.b]);
        expect(week.every((p) => p.b !== null)).toBe(true);
        expect(new Set(inWeek).size).toBe(n);
        for (const p of week) {
          const k = pairKey(p.a, p.b!);
          expect(seen.has(k)).toBe(false);
          seen.add(k);
        }
      }
      expect(seen.size).toBe((n * (n - 1)) / 2);
    }
  });

  it("odd roster: exactly one bye per week, rotating so each member gets one per cycle", () => {
    for (const n of [3, 5, 7, 9]) {
      const players = ids(n);
      const sched = roundRobinPairings(players, n);
      const byes: string[] = [];
      const seen = new Set<string>();
      for (const week of sched) {
        const bye = week.filter((p) => p.b === null);
        expect(bye).toHaveLength(1);
        byes.push(bye[0]!.a);
        const playing = week.filter((p) => p.b !== null);
        expect(playing).toHaveLength((n - 1) / 2);
        for (const p of playing) {
          const k = pairKey(p.a, p.b!);
          expect(seen.has(k)).toBe(false);
          seen.add(k);
        }
      }
      expect(new Set(byes).size).toBe(n);
      expect(seen.size).toBe((n * (n - 1)) / 2);
    }
  });

  it("repeats the cycle when the season is longer", () => {
    const sched = roundRobinPairings(ids(4), 5);
    expect(sched).toHaveLength(5);
    expect(sched[3]).toEqual(sched[0]);
  });

  it("shuffles the roster deterministically, independent of input order", () => {
    const a = shuffleRoster(ids(6), "league-1");
    expect(shuffleRoster([...ids(6)].reverse(), "league-1")).toEqual(a);
    expect([...a].sort()).toEqual(ids(6));
    expect(() => roundRobinPairings(["only"], 3)).toThrow();
  });
});

const res = (userAId: string, userBId: string | null, winnerUserId: string | null, profitA = 0, profitB = 0): LeagueResult => ({
  userAId,
  userBId,
  winnerUserId,
  profitA,
  profitB,
  bye: userBId === null,
});

describe("leagueStandings", () => {
  it("ranks by wins, then fewer losses, then draws, then profit", () => {
    const rows = leagueStandings(
      ["a", "b", "c", "d"],
      [res("a", "b", "a", 100, -100), res("c", "d", null, 0, 0), res("a", "c", "a", 50, -50), res("b", "d", "b", 10, -10)],
      "s",
    );
    expect(rows.map((r) => [r.userId, r.wins, r.losses, r.draws])).toEqual([
      ["a", 2, 0, 0],
      ["b", 1, 1, 0],
      ["d", 0, 1, 1], // same record as c, better profit (-10 v -50)
      ["c", 0, 1, 1],
    ]);
  });

  it("falls back to total profit, then a stable hash", () => {
    const results = [res("a", "b", null, 200, -50), res("c", "d", null, 20, 30)];
    const rows = leagueStandings(["a", "b", "c", "d"], results, "s");
    // All 0-0-1: profit decides.
    expect(rows.map((r) => r.userId)).toEqual(["a", "d", "c", "b"]);
    expect(rows.map((r) => r.rank)).toEqual([1, 2, 3, 4]);
    const tied = leagueStandings(["x", "y", "z"], [], "s1");
    expect(leagueStandings(["z", "y", "x"], [], "s1").map((r) => r.userId)).toEqual(tied.map((r) => r.userId));
    expect(leagueStandings(["x", "y", "z"], [], "s2").map((r) => r.userId)).not.toEqual(tied.map((r) => r.userId));
  });

  it("byes count as nothing and do not hurt or help", () => {
    const rows = leagueStandings(["a", "b", "c"], [res("a", null, null), res("b", "c", "b", 5, -5)], "s");
    expect(rows[0]).toMatchObject({ userId: "b", wins: 1 });
    const a = rows.find((r) => r.userId === "a")!;
    expect(a).toMatchObject({ wins: 0, losses: 0, draws: 0, byes: 1, profit: 0 });
    expect(rows.map((r) => r.userId)).toEqual(["b", "a", "c"]);
  });
});

describe("playoffs", () => {
  const standings = leagueStandings(["a", "b", "c", "d", "e"], [res("a", "b", "a"), res("c", "d", "c"), res("a", "c", "a"), res("b", "e", "b")], "s");

  it("seeds the top four 1v4 and 2v3", () => {
    const semis = playoffSemis(standings);
    expect(semis).toHaveLength(2);
    expect(semis[0]).toMatchObject({ slot: 0, seedA: 1, seedB: 4, userAId: standings[0]!.userId, userBId: standings[3]!.userId });
    expect(semis[1]).toMatchObject({ slot: 1, seedA: 2, seedB: 3, userAId: standings[1]!.userId, userBId: standings[2]!.userId });
    expect(() => playoffSemis(standings.slice(0, 3))).toThrow();
  });

  it("semis run Monday to Thursday, the final Thursday to Monday (New York)", () => {
    const w = playoffWindows("2026-12-28");
    expect(w.semi.startsAt).toEqual(d("2026-12-28T05:00:00Z"));
    expect(w.semi.endsAt).toEqual(d("2026-12-31T05:00:00Z"));
    expect(w.final.startsAt).toEqual(w.semi.endsAt);
    expect(w.final.endsAt).toEqual(d("2027-01-04T05:00:00Z"));
  });
});
