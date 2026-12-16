import { describe, expect, it } from "vitest";
import {
  activityKindForBet,
  allEventsUpcoming,
  decodeFeedCursor,
  encodeFeedCursor,
  matchesTailOrigin,
  oppositeSelection,
  oppositeSide,
} from "./social";

describe("oppositeSelection", () => {
  it("flips moneyline sides and keeps no line", () => {
    expect(oppositeSelection({ marketType: "moneyline", side: "home", line: null })).toEqual({ marketType: "moneyline", side: "away", line: null });
    expect(oppositeSelection({ marketType: "moneyline", side: "away", line: null }).side).toBe("home");
  });
  it("flips spread sides and the line sign", () => {
    expect(oppositeSelection({ marketType: "spread", side: "home", line: -3.5 })).toEqual({ marketType: "spread", side: "away", line: 3.5 });
    expect(oppositeSelection({ marketType: "spread", side: "away", line: 7 })).toEqual({ marketType: "spread", side: "home", line: -7 });
    expect(oppositeSelection({ marketType: "spread", side: "home", line: 0 }).line).toBe(0);
    expect(Object.is(oppositeSelection({ marketType: "spread", side: "home", line: 0 }).line, 0)).toBe(true);
  });
  it("flips over/under on totals and props, keeping the line", () => {
    expect(oppositeSelection({ marketType: "total", side: "over", line: 47.5 })).toEqual({ marketType: "total", side: "under", line: 47.5 });
    expect(oppositeSelection({ marketType: "player_prop", side: "under", line: 27.5 })).toEqual({ marketType: "player_prop", side: "over", line: 27.5 });
  });
  it("is an involution", () => {
    for (const side of ["home", "away", "over", "under"] as const) expect(oppositeSide(oppositeSide(side))).toBe(side);
    const p = { marketType: "spread" as const, side: "home" as const, line: -2.5 };
    expect(oppositeSelection({ ...oppositeSelection(p) })).toEqual(p);
  });
});

describe("allEventsUpcoming", () => {
  const now = new Date("2026-12-16T12:00:00Z");
  const future = { status: "scheduled" as const, startsAt: new Date("2026-12-16T13:00:00Z") };
  it("requires every event to be scheduled in the future", () => {
    expect(allEventsUpcoming([future, future], now)).toBe(true);
    expect(allEventsUpcoming([future, { ...future, startsAt: new Date("2026-12-16T11:00:00Z") }], now)).toBe(false);
    expect(allEventsUpcoming([future, { ...future, status: "live" }], now)).toBe(false);
    expect(allEventsUpcoming([future, { ...future, startsAt: now }], now)).toBe(false);
    expect(allEventsUpcoming([], now)).toBe(false);
  });
});

describe("matchesTailOrigin", () => {
  const orig = [
    { eventId: "e1", marketId: "m1", side: "home" as const },
    { eventId: "e2", marketId: "m2", side: "over" as const },
  ];
  it("tail needs the same sides, any order", () => {
    expect(matchesTailOrigin(orig, [orig[1]!, orig[0]!], "tail")).toBe(true);
    expect(matchesTailOrigin(orig, [orig[0]!, { ...orig[1]!, side: "under" }], "tail")).toBe(false);
  });
  it("fade needs every side flipped", () => {
    const faded = [
      { eventId: "e1", marketId: "m1", side: "away" as const },
      { eventId: "e2", marketId: "m2", side: "under" as const },
    ];
    expect(matchesTailOrigin(orig, faded, "fade")).toBe(true);
    expect(matchesTailOrigin(orig, orig, "fade")).toBe(false);
    expect(matchesTailOrigin(orig, [faded[0]!, orig[1]!], "fade")).toBe(false);
  });
  it("rejects subsets, supersets, duplicates and empties", () => {
    expect(matchesTailOrigin(orig, [orig[0]!], "tail")).toBe(false);
    expect(matchesTailOrigin(orig, [...orig, { eventId: "e3", marketId: "m3", side: "home" }], "tail")).toBe(false);
    expect(matchesTailOrigin(orig, [orig[0]!, orig[0]!], "tail")).toBe(false);
    expect(matchesTailOrigin([], [], "tail")).toBe(false);
  });
});

describe("activityKindForBet", () => {
  it("flags big parlays, big profits and long shots as wins", () => {
    expect(activityKindForBet({ status: "won", stake: 100, payout: 2000, legCount: 1 })).toBe("bet_win");
    expect(activityKindForBet({ status: "won", stake: 10, payout: 40, legCount: 3 })).toBe("bet_win");
    expect(activityKindForBet({ status: "won", stake: 10, payout: 70, legCount: 1, singleOdds: 600 })).toBe("bet_win");
    expect(activityKindForBet({ status: "won", stake: 100, payout: 190, legCount: 1, singleOdds: -110 })).toBeNull();
  });
  it("flags only big losses and never pushes or voids", () => {
    expect(activityKindForBet({ status: "lost", stake: 500, payout: 0, legCount: 2 })).toBe("bet_loss");
    expect(activityKindForBet({ status: "lost", stake: 100, payout: 0, legCount: 2 })).toBeNull();
    expect(activityKindForBet({ status: "push", stake: 5000, payout: 5000, legCount: 1 })).toBeNull();
    expect(activityKindForBet({ status: "void", stake: 5000, payout: 5000, legCount: 1 })).toBeNull();
  });
});

describe("feed cursor", () => {
  it("round-trips and rejects junk", () => {
    const c = { occurredAt: new Date("2026-12-16T12:00:00.123Z"), id: "abc-123" };
    expect(decodeFeedCursor(encodeFeedCursor(c))).toEqual(c);
    expect(decodeFeedCursor("nope")).toBeNull();
    expect(decodeFeedCursor("1_../x")).toBeNull();
  });
});
