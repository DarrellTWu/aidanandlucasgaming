import { describe, expect, it } from "vitest";
import { gradeLeg, settleBet } from "./grading";
import type { BetLegInput, PlayerStatLine, SportEvent } from "./types";

const ev = (h: number | null, a: number | null, status: SportEvent["status"] = "final"): SportEvent => ({
  id: "e", league: "NBA", homeTeam: "H", awayTeam: "A", startsAt: new Date(0), status, homeScore: h, awayScore: a,
});
const leg = (marketType: BetLegInput["marketType"], side: BetLegInput["side"], line: number | null = null): BetLegInput => ({
  selectionId: "s", eventId: "e", marketType, side, americanOdds: -110, line,
});

describe("gradeLeg", () => {
  it("null until final; void when cancelled", () => {
    expect(gradeLeg(leg("moneyline", "home"), ev(null, null, "scheduled"))).toBeNull();
    expect(gradeLeg(leg("moneyline", "home"), ev(10, 5, "live"))).toBeNull();
    expect(gradeLeg(leg("moneyline", "home"), ev(null, null, "cancelled"))).toBe("void");
    expect(gradeLeg(leg("total", "over", 5), ev(null, null, "cancelled"))).toBe("void");
  });
  it("moneyline", () => {
    expect(gradeLeg(leg("moneyline", "home"), ev(20, 10))).toBe("won");
    expect(gradeLeg(leg("moneyline", "away"), ev(20, 10))).toBe("lost");
    expect(gradeLeg(leg("moneyline", "away"), ev(10, 20))).toBe("won");
    expect(gradeLeg(leg("moneyline", "home"), ev(10, 10))).toBe("push");
    expect(gradeLeg(leg("moneyline", "away"), ev(10, 10))).toBe("push");
  });
  it("spread", () => {
    expect(gradeLeg(leg("spread", "home", -3.5), ev(24, 20))).toBe("won");
    expect(gradeLeg(leg("spread", "home", -3.5), ev(24, 21))).toBe("lost");
    expect(gradeLeg(leg("spread", "home", -3), ev(23, 20))).toBe("push");
    expect(gradeLeg(leg("spread", "away", 3.5), ev(24, 21))).toBe("won");
    expect(gradeLeg(leg("spread", "away", 3.5), ev(30, 20))).toBe("lost");
    expect(gradeLeg(leg("spread", "away", 3), ev(23, 20))).toBe("push");
    expect(gradeLeg(leg("spread", "home", 7.5), ev(10, 17))).toBe("won");
  });
  it("total", () => {
    expect(gradeLeg(leg("total", "over", 47.5), ev(28, 20))).toBe("won");
    expect(gradeLeg(leg("total", "under", 47.5), ev(28, 20))).toBe("lost");
    expect(gradeLeg(leg("total", "over", 47.5), ev(20, 20))).toBe("lost");
    expect(gradeLeg(leg("total", "under", 47.5), ev(20, 20))).toBe("won");
    expect(gradeLeg(leg("total", "over", 48), ev(28, 20))).toBe("push");
    expect(gradeLeg(leg("total", "under", 48), ev(28, 20))).toBe("push");
  });
});

describe("settleBet", () => {
  const r = (result: "won" | "lost" | "push" | "void", americanOdds = 100) => ({ americanOdds, result });
  it("single outcomes", () => {
    expect(settleBet(100, [r("won", -110)])).toEqual({ status: "won", payout: 190 });
    expect(settleBet(100, [r("lost")])).toEqual({ status: "lost", payout: 0 });
    expect(settleBet(100, [r("push")])).toEqual({ status: "push", payout: 100 });
    expect(settleBet(100, [r("void")])).toEqual({ status: "void", payout: 100 });
  });
  it("any lost loses the parlay", () => {
    expect(settleBet(100, [r("won"), r("lost"), r("push")])).toEqual({ status: "lost", payout: 0 });
  });
  it("pushes and voids drop out of won parlays", () => {
    expect(settleBet(100, [r("won", 100), r("push", 500), r("won", 100)])).toEqual({ status: "won", payout: 400 });
    expect(settleBet(100, [r("won", 150), r("void", 500)])).toEqual({ status: "won", payout: 250 });
  });
  it("all push/void refunds", () => {
    expect(settleBet(100, [r("push"), r("void")])).toEqual({ status: "push", payout: 100 });
    expect(settleBet(100, [r("void"), r("void")])).toEqual({ status: "void", payout: 100 });
  });
  it("payout is uncapped", () => {
    const legs = Array(10).fill(r("won", 500));
    expect(settleBet(1000, legs).payout).toBe(60_466_176_000);
  });
  it("throws on missing results", () => {
    expect(() => settleBet(100, [r("won"), { americanOdds: 100 } as never])).toThrow();
    expect(() => settleBet(100, [undefined as never])).toThrow();
    expect(() => settleBet(100, [])).toThrow();
  });
});

describe("gradeLeg: player props", () => {
  const stats: PlayerStatLine[] = [
    { playerName: "Rex Thunderfoot", team: "home", stats: { points: 28 } },
    { playerName: "Pat Gridley", team: "away", stats: { pass_yds: 250 } },
  ];
  const final = (playerStats?: PlayerStatLine[] | null): SportEvent => ({ ...ev(100, 90), playerStats });
  const prop = (side: "over" | "under", line: number, player = "Rex Thunderfoot", propType: BetLegInput["propType"] = "points"): BetLegInput => ({
    ...leg("player_prop", side, line), propType, playerName: player,
  });
  it("over/under/push against the final stat", () => {
    expect(gradeLeg(prop("over", 27.5), final(stats))).toBe("won");
    expect(gradeLeg(prop("under", 27.5), final(stats))).toBe("lost");
    expect(gradeLeg(prop("over", 28), final(stats))).toBe("push");
    expect(gradeLeg(prop("under", 28), final(stats))).toBe("push");
    expect(gradeLeg(prop("under", 28.5), final(stats))).toBe("won");
    expect(gradeLeg(prop("over", 249.5, "Pat Gridley", "pass_yds"), final(stats))).toBe("won");
  });
  it("waits while the event is not final or stats are missing", () => {
    expect(gradeLeg(prop("over", 27.5), { ...ev(null, null, "scheduled"), playerStats: stats })).toBeNull();
    expect(gradeLeg(prop("over", 27.5), final(undefined))).toBeNull();
    expect(gradeLeg(prop("over", 27.5), final(null))).toBeNull();
  });
  it("voids when the player or stat is absent, or the event is cancelled", () => {
    expect(gradeLeg(prop("over", 10, "Nobody Here"), final(stats))).toBe("void");
    expect(gradeLeg(prop("over", 10, "Rex Thunderfoot", "rush_yds"), final(stats))).toBe("void");
    expect(gradeLeg(prop("over", 27.5), ev(null, null, "cancelled"))).toBe("void");
  });
  it("voids a malformed prop leg", () => {
    expect(gradeLeg({ ...leg("player_prop", "over", 5) }, final(stats))).toBe("void");
  });
});
