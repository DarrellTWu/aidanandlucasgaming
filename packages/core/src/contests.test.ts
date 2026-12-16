import { describe, expect, it } from "vitest";
import {
  contestBetError,
  contestWindowFor,
  duelOutcome,
  eloUpdate,
  isEventEligible,
  isPickVisible,
  nextContestStatus,
  planSystemTournaments,
  rankContestEntries,
  tierForRating,
} from "./contests";

const d = (s: string) => new Date(s);
const HOUR = 3_600_000;

describe("nextContestStatus", () => {
  const base = { kind: "tournament" as const, startsAt: d("2026-12-16T20:00:00Z"), endsAt: d("2026-12-17T02:00:00Z"), openBets: 0 };
  it("opens -> live at startsAt, live -> final after endsAt once settled", () => {
    expect(nextContestStatus({ ...base, status: "open", now: d("2026-12-16T19:59:00Z") })).toBe("open");
    expect(nextContestStatus({ ...base, status: "open", now: d("2026-12-16T20:00:00Z") })).toBe("live");
    expect(nextContestStatus({ ...base, status: "live", now: d("2026-12-17T01:00:00Z") })).toBe("live");
    expect(nextContestStatus({ ...base, status: "live", now: d("2026-12-17T02:00:00Z"), openBets: 2 })).toBe("live");
    expect(nextContestStatus({ ...base, status: "live", now: d("2026-12-17T02:00:00Z"), pendingEvents: 1 })).toBe("live");
    expect(nextContestStatus({ ...base, status: "live", now: d("2026-12-17T02:00:00Z") })).toBe("final");
  });
  it("catches up open -> final when ticks were missed", () => {
    expect(nextContestStatus({ ...base, status: "open", now: d("2026-12-18T00:00:00Z") })).toBe("final");
  });
  it("expires an unaccepted duel at startsAt; terminal states are sticky", () => {
    const duel = { ...base, kind: "duel" as const };
    expect(nextContestStatus({ ...duel, status: "pending", now: d("2026-12-16T19:00:00Z") })).toBe("pending");
    expect(nextContestStatus({ ...duel, status: "pending", now: d("2026-12-16T20:00:00Z") })).toBe("cancelled");
    expect(nextContestStatus({ ...duel, status: "final", now: d("2030-01-01T00:00:00Z") })).toBe("final");
    expect(nextContestStatus({ ...duel, status: "cancelled", now: d("2030-01-01T00:00:00Z") })).toBe("cancelled");
  });
});

describe("eligibility", () => {
  const c = { startsAt: d("2026-12-16T20:00:00Z"), endsAt: d("2026-12-17T02:00:00Z"), leagues: ["NBA" as const] };
  it("window is [startsAt, endsAt) and filters by league", () => {
    expect(isEventEligible(c, { league: "NBA", startsAt: d("2026-12-16T20:00:00Z") })).toBe(true);
    expect(isEventEligible(c, { league: "NBA", startsAt: d("2026-12-16T19:59:59Z") })).toBe(false);
    expect(isEventEligible(c, { league: "NBA", startsAt: d("2026-12-17T02:00:00Z") })).toBe(false);
    expect(isEventEligible(c, { league: "NFL", startsAt: d("2026-12-16T21:00:00Z") })).toBe(false);
    expect(isEventEligible({ ...c, leagues: null }, { league: "NFL", startsAt: d("2026-12-16T21:00:00Z") })).toBe(true);
  });
  it("contestBetError covers status, time and legs", () => {
    const ev = [{ league: "NBA" as const, startsAt: d("2026-12-16T21:00:00Z") }];
    const now = d("2026-12-16T15:00:00Z");
    expect(contestBetError({ ...c, status: "open" }, ev, now)).toBeNull();
    expect(contestBetError({ ...c, status: "live" }, ev, now)).toBeNull();
    expect(contestBetError({ ...c, status: "pending" }, ev, now)?.code).toBe("contest_not_started_accept");
    expect(contestBetError({ ...c, status: "final" }, ev, now)?.code).toBe("contest_closed");
    expect(contestBetError({ ...c, status: "live" }, ev, d("2026-12-17T03:00:00Z"))?.code).toBe("contest_closed");
    expect(contestBetError({ ...c, status: "open" }, [{ league: "NFL", startsAt: d("2026-12-16T21:00:00Z") }], now)?.code).toBe("ineligible_leg");
  });
});

describe("rankContestEntries", () => {
  const row = (userId: string, balance: number, openStakes: number, betCount: number) => ({ userId, displayName: userId, balance, openStakes, betCount });
  it("scores balance + open stakes, ties share rank, non-bettors last", () => {
    const r = rankContestEntries([row("d", 1000, 0, 0), row("a", 900, 100, 1), row("b", 1100, 0, 2), row("c", 1100, 0, 1), row("e", 500, 0, 1)]);
    expect(r.map((x) => [x.userId, x.rank, x.score])).toEqual([
      ["b", 1, 1100],
      ["c", 1, 1100],
      ["a", 3, 1000],
      ["e", 4, 500],
      ["d", null, 1000],
    ]);
  });
});

describe("duel outcome and Elo", () => {
  it("outcomes", () => {
    expect(duelOutcome({ score: 1200, played: true }, { score: 900, played: true })).toBe("a");
    expect(duelOutcome({ score: 900, played: true }, { score: 1200, played: true })).toBe("b");
    expect(duelOutcome({ score: 1000, played: true }, { score: 1000, played: true })).toBe("draw");
    expect(duelOutcome({ score: 1000, played: false }, { score: 1000, played: false })).toBe("draw");
    expect(duelOutcome({ score: 0, played: true }, { score: 1000, played: false })).toBe("a");
  });
  it("Elo K=32 from 1200: winner +16, loser -16, zero-sum", () => {
    expect(eloUpdate(1200, 1200, "a")).toEqual({ a: 1216, b: 1184 });
    expect(eloUpdate(1200, 1200, "b")).toEqual({ a: 1184, b: 1216 });
    expect(eloUpdate(1200, 1200, "draw")).toEqual({ a: 1200, b: 1200 });
  });
  it("upsets move more; favorites gain less", () => {
    const up = eloUpdate(1000, 1400, "a");
    expect(up.a - 1000).toBeGreaterThan(28);
    const fav = eloUpdate(1400, 1000, "a");
    expect(fav.a - 1400).toBeLessThan(4);
    expect(up.a + up.b).toBe(2400);
  });
  it("tiers", () => {
    expect([1099, 1100, 1199, 1200, 1299, 1300, 1449, 1450].map(tierForRating)).toEqual([
      "Bronze", "Silver", "Silver", "Gold", "Gold", "Platinum", "Platinum", "Diamond",
    ]);
  });
});

describe("contestWindowFor", () => {
  it("week starts in 30 minutes and runs 7 days", () => {
    const now = d("2026-12-16T15:00:00Z");
    const w = contestWindowFor("week", now);
    expect(w.startsAt.getTime()).toBe(now.getTime() + 30 * 60_000);
    expect(w.endsAt.getTime() - w.startsAt.getTime()).toBe(7 * 24 * HOUR);
  });
  it("tonight is 6 PM ET to 6 AM next day; late in the evening starts soon", () => {
    const early = contestWindowFor("tonight", d("2026-12-16T15:00:00Z")); // 10 AM ET Wed
    expect(early.startsAt.toISOString()).toBe("2026-12-16T23:00:00.000Z");
    expect(early.endsAt.toISOString()).toBe("2026-12-17T11:00:00.000Z");
    const late = contestWindowFor("tonight", d("2026-12-17T01:00:00Z")); // 8 PM ET Wed
    expect(late.startsAt.toISOString()).toBe("2026-12-17T01:30:00.000Z");
  });
  it("weekend is Sat 00:00 to Mon 00:00 ET", () => {
    const w = contestWindowFor("weekend", d("2026-12-16T15:00:00Z")); // Wed
    expect(w.startsAt.toISOString()).toBe("2026-12-19T05:00:00.000Z");
    expect(w.endsAt.toISOString()).toBe("2026-12-21T05:00:00.000Z");
    const sun = contestWindowFor("weekend", d("2026-12-20T15:00:00Z")); // Sun 10 AM ET
    expect(sun.startsAt.toISOString()).toBe("2026-12-20T15:30:00.000Z");
    expect(sun.endsAt.toISOString()).toBe("2026-12-21T05:00:00.000Z");
  });
});

describe("planSystemTournaments", () => {
  const now = d("2026-12-16T15:00:00Z"); // Wed 10 AM ET
  it("plans NBA Night from that night's 6 PM+ games and NFL Sunday Open from Sunday's games", () => {
    const events = [
      { league: "NBA" as const, startsAt: d("2026-12-16T22:00:00Z") }, // 5 PM ET: excluded
      { league: "NBA" as const, startsAt: d("2026-12-17T00:00:00Z") }, // 7 PM ET
      { league: "NBA" as const, startsAt: d("2026-12-17T02:30:00Z") }, // 9:30 PM ET
      { league: "NFL" as const, startsAt: d("2026-12-20T18:00:00Z") },
      { league: "NFL" as const, startsAt: d("2026-12-21T01:20:00Z") }, // Sun 8:20 PM ET
      { league: "NFL" as const, startsAt: d("2026-12-19T18:00:00Z") }, // Saturday: excluded
    ];
    const plans = planSystemTournaments(events, now);
    const nba = plans.find((p) => p.key === "nba-night:2026-12-16")!;
    expect(nba.startsAt.toISOString()).toBe("2026-12-17T00:00:00.000Z");
    expect(nba.endsAt.toISOString()).toBe("2026-12-17T05:30:00.000Z");
    const nfl = plans.find((p) => p.key === "nfl-sunday:2026-12-20")!;
    expect(nfl.startsAt.toISOString()).toBe("2026-12-20T18:00:00.000Z");
    expect(nfl.endsAt.toISOString()).toBe("2026-12-21T04:50:00.000Z");
    expect(nfl.name).toBe("NFL Sunday Open");
    expect(plans).toHaveLength(2);
  });
  it("skips nights whose first game already started", () => {
    const events = [{ league: "NBA" as const, startsAt: d("2026-12-16T23:30:00Z") }];
    expect(planSystemTournaments(events, d("2026-12-16T23:45:00Z"))).toEqual([]);
  });
});

describe("isPickVisible", () => {
  const now = d("2026-12-16T20:00:00Z");
  it("hides other players' open picks until the game starts", () => {
    const future = d("2026-12-16T21:00:00Z");
    expect(isPickVisible({ isOwner: true, betStatus: "open", eventStartsAt: future, now })).toBe(true);
    expect(isPickVisible({ isOwner: false, betStatus: "open", eventStartsAt: future, now })).toBe(false);
    expect(isPickVisible({ isOwner: false, betStatus: "open", eventStartsAt: null, now })).toBe(false);
    expect(isPickVisible({ isOwner: false, betStatus: "open", eventStartsAt: now, now })).toBe(true);
    expect(isPickVisible({ isOwner: false, betStatus: "won", eventStartsAt: future, now })).toBe(true);
  });
});
