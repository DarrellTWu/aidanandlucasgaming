import { describe, expect, it } from "vitest";
import { PROP_PAYOUT_POINTS } from "./tuning";
import {
  buildRounds,
  computePickemStandings,
  computePropStandings,
  computeSurvivor,
  currentRoundKey,
  gradePoolPick,
  gradePropEntry,
  joinPoolError,
  planSystemPools,
  poolWindowFor,
  roundBoundsFor,
  roundKeyFor,
  teamForSide,
  validateConfidence,
  type PoolPick,
} from "./pools";
import type { SportEvent } from "./types";

const d = (s: string) => new Date(s);
const H = 3_600_000;

function ev(id: string, startsAt: string, over: Partial<SportEvent> = {}): SportEvent {
  return {
    id,
    league: "NFL",
    homeTeam: `H-${id}`,
    awayTeam: `A-${id}`,
    startsAt: d(startsAt),
    status: "final",
    homeScore: 20,
    awayScore: 10,
    ...over,
  };
}
const byId = (...es: SportEvent[]) => new Map(es.map((e) => [e.id, e]));

function sPick(userId: string, roundKey: string, e: SportEvent, side: "home" | "away"): PoolPick {
  return { userId, roundKey, eventId: e.id, marketType: "moneyline", side, line: null, team: teamForSide(e, side) };
}

describe("rounds", () => {
  it("NFL rounds are NY Monday-Sunday weeks; NBA rounds are NY days", () => {
    // Sun Dec 20 23:30 NY (= Mon Dec 21 04:30Z) is still the Dec 14 week; Mon 00:15 NY starts the next.
    expect(roundKeyFor("NFL", d("2026-12-21T04:30:00Z"))).toBe("2026-12-14");
    expect(roundKeyFor("NFL", d("2026-12-21T05:15:00Z"))).toBe("2026-12-21");
    // 01:00Z on Dec 17 is still Dec 16 in New York.
    expect(roundKeyFor("NBA", d("2026-12-17T01:00:00Z"))).toBe("2026-12-16");
    const w = roundBoundsFor("NFL", "2026-12-14");
    expect(w.end.getTime() - w.start.getTime()).toBe(7 * 24 * H);
    const day = roundBoundsFor("NBA", "2026-12-16");
    expect(day.end.getTime() - day.start.getTime()).toBe(24 * H);
  });

  it("buildRounds groups, filters by league/window and ignores cancelled for firstStart", () => {
    const e1 = ev("a", "2026-12-17T01:15:00Z", { status: "cancelled" });
    const e2 = ev("b", "2026-12-20T18:00:00Z");
    const e3 = ev("c", "2026-12-28T18:00:00Z");
    const nba = ev("n", "2026-12-20T18:00:00Z", { league: "NBA" });
    const rounds = buildRounds("NFL", [e3, e2, e1, nba], { startsAt: d("2026-12-14T05:00:00Z"), endsAt: d("2026-12-29T05:00:00Z") });
    expect(rounds.map((r) => r.key)).toEqual(["2026-12-14", "2026-12-28"]);
    expect(rounds[0]!.events.map((e) => e.id)).toEqual(["a", "b"]);
    expect(rounds[0]!.firstStart).toEqual(e2.startsAt);
    const only = buildRounds("NFL", [e1], { startsAt: d("2026-12-14T05:00:00Z"), endsAt: d("2026-12-29T05:00:00Z") });
    expect(only[0]!.firstStart).toBeNull();
    expect(currentRoundKey(rounds, d("2026-12-22T00:00:00Z"))).toBe("2026-12-28");
    expect(currentRoundKey(rounds, d("2027-01-10T00:00:00Z"))).toBe("2026-12-28");
    expect(currentRoundKey([], d("2027-01-10T00:00:00Z"))).toBeNull();
  });
});

describe("gradePoolPick", () => {
  it("moneyline: win, loss, tie (push), cancelled (void), undecided", () => {
    const home = (e: SportEvent) => gradePoolPick(sPick("u", "r", e, "home"), e);
    expect(home(ev("1", "2026-12-17T01:00:00Z"))).toBe("won");
    expect(home(ev("2", "2026-12-17T01:00:00Z", { homeScore: 3, awayScore: 9 }))).toBe("lost");
    expect(home(ev("3", "2026-12-17T01:00:00Z", { homeScore: 9, awayScore: 9 }))).toBe("push");
    expect(home(ev("4", "2026-12-17T01:00:00Z", { status: "cancelled", homeScore: null, awayScore: null }))).toBe("void");
    expect(home(ev("5", "2026-12-17T01:00:00Z", { status: "live", homeScore: null, awayScore: null }))).toBeNull();
  });
  it("spread uses the line locked in the pick", () => {
    const e = ev("s", "2026-12-17T01:00:00Z"); // home wins by 10
    const pick = (line: number): PoolPick => ({ userId: "u", roundKey: "r", eventId: "s", marketType: "spread", side: "home", line });
    expect(gradePoolPick(pick(-9.5), e)).toBe("won");
    expect(gradePoolPick(pick(-10), e)).toBe("push");
    expect(gradePoolPick(pick(-10.5), e)).toBe("lost");
  });
  it("a stored result wins over recomputation", () => {
    const e = ev("x", "2026-12-17T01:00:00Z");
    expect(gradePoolPick({ ...sPick("u", "r", e, "home"), result: "lost" }, e)).toBe("lost");
  });
});

describe("survivor", () => {
  // Round 1 (week of Dec 14): two games; round 2 (Dec 21).
  const g1 = ev("g1", "2026-12-17T01:15:00Z"); // home wins
  const g2 = ev("g2", "2026-12-20T18:00:00Z", { homeScore: 10, awayScore: 17 }); // away wins
  const g3 = ev("g3", "2026-12-20T21:00:00Z", { homeScore: 14, awayScore: 14 }); // tie
  const g4 = ev("g4", "2026-12-24T01:15:00Z"); // round 2 (Dec 21 week)
  const g5 = ev("g5", "2026-12-27T18:00:00Z");
  const window = { startsAt: d("2026-12-14T05:00:00Z"), endsAt: d("2027-01-01T05:00:00Z") };
  const rounds = (...es: SportEvent[]) => buildRounds("NFL", es, window);
  const after = d("2026-12-30T00:00:00Z");
  const run = (picks: PoolPick[], es: SportEvent[], entrants: string[], now = after, poolEnded = false) =>
    computeSurvivor({ rounds: rounds(...es), entrants, picks, eventsById: byId(...es), now, poolEnded });

  it("win survives, loss and tie eliminate, with reasons", () => {
    const es = [g1, g2, g3];
    const s = run(
      [sPick("w", "2026-12-14", g1, "home"), sPick("l", "2026-12-14", g2, "home"), sPick("t", "2026-12-14", g3, "home"), sPick("a", "2026-12-14", g2, "away")],
      es,
      ["w", "l", "t", "a"],
    );
    const get = (u: string) => s.entrants.find((e) => e.userId === u)!;
    expect(get("l")).toMatchObject({ status: "eliminated", reason: "lost", eliminatedRound: "2026-12-14" });
    expect(get("t")).toMatchObject({ status: "eliminated", reason: "tie" });
    // w and a survive; both alive, one round exists and pool not ended -> not finished
    expect(get("w").status).toBe("alive");
    expect(get("a").status).toBe("alive");
    expect(s.finished).toBe(false);
    expect(s.activeRoundKey).toBeNull();
  });

  it("no pick by the first kickoff eliminates; before kickoff it is just pending", () => {
    const es = [g1, g2];
    const before = d("2026-12-17T00:00:00Z");
    const early = run([], es, ["u"], before);
    expect(early.entrants[0]).toMatchObject({ status: "alive" });
    expect(early.entrants[0]!.history[0]).toMatchObject({ status: "pending" });
    expect(early.activeRoundKey).toBe("2026-12-14");
    const late = run([], es, ["u", "v"], d("2026-12-17T01:15:00Z"));
    // everyone fell together: co-winners, but the reason is still recorded
    expect(late.entrants.every((e) => e.status === "winner" && e.reason === "no_pick")).toBe(true);
  });

  it("a pick for a later game in the round is fine as long as it exists before the first kickoff", () => {
    const mid = d("2026-12-18T00:00:00Z"); // g1 started, g2 not
    const g2Later = ev("g2", "2026-12-20T18:00:00Z", { status: "scheduled", homeScore: null, awayScore: null });
    const s = run([sPick("u", "2026-12-14", g2Later, "away")], [g1, g2Later], ["u"], mid);
    expect(s.entrants[0]!.history[0]!.status).toBe("pending");
    expect(s.activeRoundKey).toBe("2026-12-14");
  });

  it("cancelled game survives and does not use up the team", () => {
    const gc = ev("gc", "2026-12-17T01:15:00Z", { status: "cancelled", homeScore: null, awayScore: null });
    const s = run([sPick("u", "2026-12-14", gc, "home"), sPick("v", "2026-12-14", g2, "home")], [gc, g2, g4], ["u", "v"], after);
    const u = s.entrants.find((e) => e.userId === "u")!;
    expect(u.status).toBe("winner"); // v lost, u alone
    expect(u.usedTeams).toEqual([]);
    expect(u.history[0]!.status).toBe("cancelled");
  });

  it("tracks used teams across rounds and moves to the next round once the previous resolves", () => {
    const es = [g1, g2, g4, g5];
    const picks = [sPick("u", "2026-12-14", g1, "home"), sPick("v", "2026-12-14", g1, "home")];
    const mid = d("2026-12-22T00:00:00Z"); // round 2 not started
    const s = run(picks, es, ["u", "v"], mid);
    expect(s.activeRoundKey).toBe("2026-12-21");
    expect(s.entrants[0]!.usedTeams).toEqual(["H-g1"]);
  });

  it("last survivor wins; same-round wipeout co-wins; pool end shares the crown", () => {
    const es = [g1, g2, g4, g5];
    // u wins round 1, v loses -> u is the sole survivor
    let s = run([sPick("u", "2026-12-14", g1, "home"), sPick("v", "2026-12-14", g2, "home")], es, ["u", "v"]);
    expect(s.finished).toBe(true);
    expect(s.winners).toEqual(["u"]);
    expect(s.entrants.find((e) => e.userId === "v")!.status).toBe("eliminated");

    // both lose in the same round -> co-winners
    s = run([sPick("u", "2026-12-14", g2, "home"), sPick("v", "2026-12-14", g3, "home")], [g1, g2, g3, g4], ["u", "v"]);
    expect(s.finished).toBe(true);
    expect(s.winners.sort()).toEqual(["u", "v"]);
    expect(s.entrants.every((e) => e.status === "winner")).toBe(true);

    // pool ended with two alive -> both win
    s = run(
      [sPick("u", "2026-12-14", g1, "home"), sPick("v", "2026-12-14", g1, "home"), sPick("u", "2026-12-21", g4, "home"), sPick("v", "2026-12-21", g4, "home")],
      es,
      ["u", "v"],
      after,
      true,
    );
    expect(s.finished).toBe(true);
    expect(s.winners.sort()).toEqual(["u", "v"]);
  });

  it("a lone entrant is not declared winner early; it plays until the pool ends", () => {
    const s = run([sPick("u", "2026-12-14", g1, "home")], [g1, g4], ["u"], d("2026-12-20T00:00:00Z"));
    expect(s.finished).toBe(false);
    expect(s.entrants[0]!.status).toBe("alive");
  });

  it("round with all games cancelled is skipped", () => {
    const gc = ev("gc", "2026-12-17T01:15:00Z", { status: "cancelled", homeScore: null, awayScore: null });
    const s = run([sPick("u", "2026-12-21", g4, "home"), sPick("v", "2026-12-21", g4, "away")], [gc, g4], ["u", "v"]);
    expect(s.winners).toEqual(["u"]);
  });
});

describe("pick'em", () => {
  const e1 = ev("e1", "2026-12-17T01:00:00Z", { league: "NBA" }); // home by 10
  const e2 = ev("e2", "2026-12-17T02:00:00Z", { league: "NBA", homeScore: 100, awayScore: 110 });
  const e3 = ev("e3", "2026-12-18T01:00:00Z", { league: "NBA" });
  const pk = (userId: string, e: SportEvent, side: "home" | "away", line: number, roundKey = "2026-12-16", confidence: number | null = null): PoolPick => ({
    userId, roundKey, eventId: e.id, marketType: "spread", side, line, confidence,
  });

  it("counts wins against the locked spread; pushes and voids score nothing", () => {
    const cancelled = ev("c", "2026-12-17T03:00:00Z", { league: "NBA", status: "cancelled", homeScore: null, awayScore: null });
    const { overall } = computePickemStandings({
      entrants: ["a", "b", "c"],
      eventsById: byId(e1, e2, cancelled),
      confidence: false,
      picks: [
        pk("a", e1, "home", -9.5), // win
        pk("a", e2, "away", -5), // win (away won by 10, line -5 on away... away +(-5): 110-5-100 = 5 > 0)
        pk("b", e1, "home", -10), // push
        pk("b", e2, "home", 3), // 100+3-110 <0 lose
        pk("b", cancelled, "home", -3), // void
      ],
    });
    const r = Object.fromEntries(overall.map((x) => [x.userId, x]));
    expect(r.a).toMatchObject({ score: 2, correct: 2, rank: 1 });
    expect(r.b).toMatchObject({ score: 0, correct: 0, graded: 3 });
    expect(r.c).toMatchObject({ score: 0, graded: 0 });
    expect(r.b!.rank).toBe(2);
    expect(r.c!.rank).toBe(2); // ties share rank (tiebreak = correct)
  });

  it("confidence mode sums points on correct picks; standings per round and cumulative", () => {
    const { overall, byRound } = computePickemStandings({
      entrants: ["a", "b"],
      eventsById: byId(e1, e2, e3),
      confidence: true,
      picks: [
        pk("a", e1, "home", -9.5, "2026-12-16", 3), // win +3
        pk("a", e2, "home", 3, "2026-12-16", 2), // lose
        pk("a", e3, "home", -9.5, "2026-12-17", 1), // win +1
        pk("b", e1, "away", 9.5, "2026-12-16", 1), // lose
        pk("b", e2, "away", -5, "2026-12-16", 2), // win +2
        pk("b", e3, "home", -9.5, "2026-12-17", 3), // win +3
      ],
    });
    expect(overall.map((r) => [r.userId, r.score])).toEqual([["b", 5], ["a", 4]]);
    expect(byRound["2026-12-16"]!.map((r) => [r.userId, r.score, r.rank])).toEqual([["a", 3, 1], ["b", 2, 2]]);
    expect(byRound["2026-12-17"]!.map((r) => [r.userId, r.score, r.rank])).toEqual([["b", 3, 1], ["a", 1, 2]]);
  });

  it("equal scores share a rank and the next rank skips", () => {
    const { overall } = computePickemStandings({
      entrants: ["a", "b", "c"],
      eventsById: byId(e1),
      confidence: false,
      picks: [pk("a", e1, "home", -9.5), pk("b", e1, "home", -9.5), pk("c", e1, "away", 9.5)],
    });
    expect(overall.map((r) => r.rank)).toEqual([1, 1, 3]);
  });

  it("validates confidence uniqueness and range", () => {
    expect(validateConfidence([1, 2, 3], 4)).toBeNull();
    expect(validateConfidence([4, 1], 4)).toBeNull();
    expect(validateConfidence([1, 1], 4)).toMatch(/once/);
    expect(validateConfidence([5], 4)).toMatch(/1 to 4/);
    expect(validateConfidence([0], 4)).toMatch(/1 to 4/);
    expect(validateConfidence([1.5], 4)).toMatch(/whole/);
  });
});

describe("prop pick'em", () => {
  it("payout table: all correct pays by size; any miss pays 0", () => {
    for (const n of [2, 3, 4, 5, 6]) {
      const r = gradePropEntry(Array(n).fill("won"), true);
      expect(r).toMatchObject({ status: "won", points: PROP_PAYOUT_POINTS[n] });
    }
    expect(PROP_PAYOUT_POINTS).toEqual({ 2: 3, 3: 5, 4: 10, 5: 20, 6: 40 });
    expect(gradePropEntry(["won", "won", "lost"], true)).toMatchObject({ status: "lost", points: 0 });
    // a loss settles the entry even while other legs are pending
    expect(gradePropEntry(["lost", null], false)).toMatchObject({ status: "lost", points: 0 });
  });

  it("push or void drops the pick and drops one tier", () => {
    expect(gradePropEntry(["won", "won", "won", "push"], true)).toMatchObject({ status: "won", effective: 3, points: 5 });
    expect(gradePropEntry(["won", "won", "void"], true)).toMatchObject({ status: "won", effective: 2, points: 3 });
    expect(gradePropEntry(["won", "push", "void"], true)).toMatchObject({ status: "void", points: 0 });
    expect(gradePropEntry(["push", "push"], true)).toMatchObject({ status: "void", points: 0 });
    expect(gradePropEntry(["won", "lost", "push"], true).points).toBe(0);
  });

  it("is pending while any pick is undecided; fewer than 2 picks is void only once locked", () => {
    expect(gradePropEntry(["won", null], true).status).toBe("pending");
    expect(gradePropEntry(["won"], false).status).toBe("pending");
    expect(gradePropEntry(["won"], true).status).toBe("void");
    expect(gradePropEntry([], true).status).toBe("void");
  });

  it("ranks entrants by total points over the pool", () => {
    const e1 = ev("p1", "2026-12-17T01:00:00Z", { league: "NBA", playerStats: [{ playerName: "Ann", team: "home", stats: { points: 30 } }, { playerName: "Bo", team: "away", stats: { points: 10 } }] });
    const e2 = ev("p2", "2026-12-18T01:00:00Z", { league: "NBA", playerStats: [{ playerName: "Cy", team: "home", stats: { points: 20 } }] });
    const prop = (userId: string, e: SportEvent, player: string, side: "over" | "under", line: number, roundKey: string): PoolPick => ({
      userId, roundKey, eventId: e.id, marketType: "player_prop", side, line, propType: "points", playerName: player,
    });
    const picks = [
      prop("a", e1, "Ann", "over", 25.5, "r1"), prop("a", e1, "Bo", "under", 12.5, "r1"), // 2/2 -> 3
      prop("a", e2, "Cy", "over", 25.5, "r2"), prop("a", e2, "Cy", "under", 25.5, "r2"), // loss -> 0
      prop("b", e1, "Ann", "over", 25.5, "r1"), prop("b", e1, "Bo", "over", 12.5, "r1"), // loss
      prop("b", e2, "Cy", "over", 15.5, "r2"), prop("b", e2, "Cy", "under", 20, "r2"), // won + push -> void
    ];
    const { overall } = computePropStandings({ entrants: ["a", "b", "z"], picks, eventsById: byId(e1, e2), now: d("2026-12-30T00:00:00Z") });
    const r = Object.fromEntries(overall.map((x) => [x.userId, x]));
    expect(r.a).toMatchObject({ score: 3, rank: 1, correct: 1, entries: 2 });
    expect(r.b).toMatchObject({ score: 0, entries: 1 });
    expect(r.z).toMatchObject({ score: 0, entries: 0 });
  });
});

describe("joining and planning", () => {
  const e1 = ev("j1", "2026-12-17T01:15:00Z");
  const rounds = buildRounds("NFL", [e1], { startsAt: d("2026-12-14T05:00:00Z"), endsAt: d("2026-12-21T05:00:00Z") });
  it("survivor entry closes at the first kickoff; others stay open until the end", () => {
    const base = { status: "live" as const, endsAt: d("2026-12-21T05:00:00Z"), rounds };
    expect(joinPoolError({ ...base, kind: "survivor", now: d("2026-12-17T01:14:00Z") })).toBeNull();
    expect(joinPoolError({ ...base, kind: "survivor", now: d("2026-12-17T01:15:00Z") })).toMatch(/closed/);
    expect(joinPoolError({ ...base, kind: "pickem", now: d("2026-12-17T01:15:00Z") })).toBeNull();
    expect(joinPoolError({ ...base, kind: "pickem", now: d("2026-12-21T05:00:00Z") })).toMatch(/ended/);
    expect(joinPoolError({ ...base, status: "final", kind: "pickem", now: d("2026-12-17T00:00:00Z") })).toMatch(/over/);
  });

  it("system pools: survivor from the next not-yet-started round, weekly NBA pick'em", () => {
    const now = d("2026-12-16T15:00:00Z"); // Wednesday
    const events = [
      { league: "NFL" as const, startsAt: d("2026-12-17T01:15:00Z"), status: "scheduled" as const },
      { league: "NFL" as const, startsAt: d("2026-12-20T18:00:00Z"), status: "scheduled" as const },
      { league: "NBA" as const, startsAt: d("2026-12-17T00:00:00Z"), status: "scheduled" as const },
      { league: "NBA" as const, startsAt: d("2026-12-22T00:00:00Z"), status: "scheduled" as const },
    ];
    const plans = planSystemPools(events, now);
    expect(plans.map((p) => p.key)).toEqual(["nfl-survivor:2026-12", "nba-pickem:2026-12-14", "nba-pickem:2026-12-21"]);
    const surv = plans[0]!;
    expect(surv.startsAt).toEqual(roundBoundsFor("NFL", "2026-12-14").start);
    expect(surv.endsAt.getTime()).toBeGreaterThanOrEqual(d("2027-01-01T05:00:00Z").getTime());
    expect(planSystemPools([], now)).toEqual([]);
  });

  it("group pool windows", () => {
    const now = d("2026-12-16T15:00:00Z");
    const evs = [{ league: "NFL" as const, startsAt: d("2026-12-17T01:15:00Z"), status: "scheduled" as const }];
    const w = poolWindowFor("pickem", "NBA", "week", now, evs)!;
    expect(w.startsAt).toEqual(d("2026-12-16T05:00:00Z"));
    expect(w.endsAt).toEqual(d("2026-12-23T05:00:00Z"));
    expect(poolWindowFor("pickem", "NBA", "month", now, evs)!.endsAt).toEqual(d("2027-01-01T05:00:00Z"));
    const s = poolWindowFor("survivor", "NFL", "month", now, evs)!;
    expect(s.startsAt).toEqual(roundBoundsFor("NFL", "2026-12-14").start);
    expect(poolWindowFor("survivor", "NBA", "month", now, evs)).toBeNull();
  });
});
