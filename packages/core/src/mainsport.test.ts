import { describe, expect, it } from "vitest";
import { canSetMainSport, isSportPrizeEligible, mainSportAt, mainSportMultiplier, switchesLeft, type MainSportEntry } from "./mainsport";

const at = (iso: string) => new Date(iso);
const e = (league: "NBA" | "NFL", iso: string): MainSportEntry => ({ league, setAt: at(iso) });

describe("mainSportMultiplier", () => {
  it("doubles only when every leg is in the main sport", () => {
    expect(mainSportMultiplier(["NBA"], "NBA")).toBe(2);
    expect(mainSportMultiplier(["NBA", "NBA", "NBA"], "NBA")).toBe(2);
    expect(mainSportMultiplier(["NBA", "NFL"], "NBA")).toBe(1);
    expect(mainSportMultiplier(["NFL"], "NBA")).toBe(1);
    expect(mainSportMultiplier(["NBA"], null)).toBe(1);
    expect(mainSportMultiplier([], "NBA")).toBe(1);
  });
});

describe("main sport history", () => {
  it("the first pick is free; one switch per season; same sport is a no-op", () => {
    const now = at("2026-12-10T15:00:00Z");
    expect(canSetMainSport([], now, "NBA")).toEqual({ ok: true, firstPick: true });
    const h = [e("NBA", "2026-12-02T15:00:00Z")];
    expect(canSetMainSport(h, now, "NBA")).toEqual({ ok: false, reason: "same" });
    expect(canSetMainSport(h, now, "NFL")).toEqual({ ok: true, firstPick: false }); // the first pick did not use the switch
    expect(switchesLeft(h, now)).toBe(1);
    const switched = [...h, e("NFL", "2026-12-05T15:00:00Z")];
    expect(canSetMainSport(switched, now, "NBA")).toEqual({ ok: false, reason: "switch_used" });
    expect(switchesLeft(switched, now)).toBe(0);
    // a new season resets it, and the old main carries over
    const jan = at("2027-01-03T15:00:00Z");
    expect(mainSportAt(switched, jan)).toBe("NFL");
    expect(canSetMainSport(switched, jan, "NBA")).toEqual({ ok: true, firstPick: false });
  });
});

describe("isSportPrizeEligible", () => {
  const season = "2026-12";
  it("needs the sport as main by day 7 and still at the season end", () => {
    expect(isSportPrizeEligible([e("NBA", "2026-11-20T12:00:00Z")], season, "NBA")).toBe(true); // carried over
    expect(isSportPrizeEligible([e("NBA", "2026-12-07T20:00:00Z")], season, "NBA")).toBe(true); // day 7, evening New York
    expect(isSportPrizeEligible([e("NBA", "2026-12-08T20:00:00Z")], season, "NBA")).toBe(false); // day 8: too late
    expect(isSportPrizeEligible([e("NBA", "2026-12-03T12:00:00Z")], season, "NFL")).toBe(false);
  });
  it("switching away after day 7 loses it, and switching on after day 7 does not gain it", () => {
    expect(isSportPrizeEligible([e("NBA", "2026-12-01T12:00:00Z"), e("NFL", "2026-12-20T12:00:00Z")], season, "NBA")).toBe(false);
    expect(isSportPrizeEligible([e("NBA", "2026-12-01T12:00:00Z"), e("NFL", "2026-12-20T12:00:00Z")], season, "NFL")).toBe(false);
    expect(isSportPrizeEligible([e("NBA", "2026-12-01T12:00:00Z"), e("NFL", "2026-12-05T12:00:00Z")], season, "NFL")).toBe(true);
    expect(isSportPrizeEligible([], season, "NBA")).toBe(false);
  });
});
