import { describe, expect, it } from "vitest";
import { DEFAULT_LB, leaderboardHref, parseLeaderboardParams } from "./leaderboard-params";

describe("parseLeaderboardParams", () => {
  it("defaults", () => {
    expect(parseLeaderboardParams({})).toEqual(DEFAULT_LB);
  });
  it("accepts every valid value", () => {
    expect(parseLeaderboardParams({ metric: "skill", period: "year", scope: "group:abc-1" })).toEqual({
      metric: "skill", period: "year", scope: { kind: "group", groupId: "abc-1" },
    });
    expect(parseLeaderboardParams({ scope: "NFL" }).scope).toEqual({ kind: "league", league: "NFL" });
    expect(parseLeaderboardParams({ scope: "following", period: "week" })).toMatchObject({ period: "week", scope: { kind: "following" } });
  });
  it("falls back per field on bad values", () => {
    expect(parseLeaderboardParams({ metric: "nope", period: ["x"], scope: "group:bad id!" })).toEqual(DEFAULT_LB);
    expect(parseLeaderboardParams({ metric: "skill", period: "decade", scope: "MLB" })).toEqual({ ...DEFAULT_LB, metric: "skill" });
  });
  it("maps the old URLs", () => {
    expect(parseLeaderboardParams({ period: "week", league: "NBA" })).toEqual({ metric: "profit", period: "week", scope: { kind: "league", league: "NBA" } });
    expect(parseLeaderboardParams({ period: "season" })).toEqual(DEFAULT_LB);
    expect(parseLeaderboardParams({ league: "bogus" })).toEqual(DEFAULT_LB);
    // an explicit scope wins over the legacy league param
    expect(parseLeaderboardParams({ scope: "NFL", league: "NBA" }).scope).toEqual({ kind: "league", league: "NFL" });
  });
});

describe("leaderboardHref", () => {
  it("omits defaults and round-trips", () => {
    expect(leaderboardHref()).toBe("/leaderboard");
    const p = { metric: "skill", period: "week", scope: { kind: "group", groupId: "g1" } } as const;
    expect(leaderboardHref(p)).toBe("/leaderboard?metric=skill&period=week&scope=group%3Ag1");
    const url = new URL(leaderboardHref(p), "http://x");
    expect(parseLeaderboardParams(Object.fromEntries(url.searchParams))).toEqual(p);
  });
  it("XP metric: year maps to all time, league scope falls back to all, and back", () => {
    expect(parseLeaderboardParams({ metric: "xp", period: "year" })).toEqual({ metric: "xp", period: "all", scope: { kind: "all" } });
    expect(parseLeaderboardParams({ metric: "xp", period: "all", scope: "NBA" })).toEqual({ metric: "xp", period: "all", scope: { kind: "all" } });
    expect(parseLeaderboardParams({ metric: "xp", period: "week", scope: "following" })).toMatchObject({ period: "week", scope: { kind: "following" } });
    expect(parseLeaderboardParams({ metric: "profit", period: "all" }).period).toBe("year");
  });
  it("switching metric keeps a sensible period in links", () => {
    expect(leaderboardHref({ metric: "xp", period: "year" })).toBe("/leaderboard?metric=xp&period=all");
    expect(leaderboardHref({ metric: "profit", period: "all" })).toBe("/leaderboard?period=year");
    expect(leaderboardHref({ metric: "xp", scope: { kind: "league", league: "NBA" } })).toBe("/leaderboard?metric=xp");
  });
});
