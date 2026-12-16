import { describe, expect, it } from "vitest";
import {
  REALITY_CHECK_LOSS_COINS,
  activityCredit,
  isOnBreak,
  parseDailyBetLimit,
  parseReminderMinutes,
  playRefusal,
  realityCheckTriggered,
  resolveBreak,
} from "./index";

const NOW = new Date("2026-12-16T15:00:00Z");
const H = 3_600_000;

describe("breaks", () => {
  it("starts a break from now and reports it active until it ends", () => {
    const r = resolveBreak(null, NOW, "24h");
    expect(r.ok && r.until.getTime()).toBe(NOW.getTime() + 24 * H);
    expect(isOnBreak((r as { until: Date }).until, NOW)).toBe(true);
    expect(isOnBreak((r as { until: Date }).until, new Date(NOW.getTime() + 24 * H))).toBe(false);
  });
  it("can be extended but never shortened", () => {
    const week = (resolveBreak(null, NOW, "7d") as { until: Date }).until;
    expect(resolveBreak(week, NOW, "24h")).toEqual({ ok: false, reason: "shorter_than_current" });
    expect(resolveBreak(week, NOW, "7d").ok).toBe(true);
    const longer = resolveBreak(week, NOW, "30d");
    expect(longer.ok && longer.until.getTime()).toBe(NOW.getTime() + 720 * H);
  });
  it("a finished break does not constrain a new one", () => {
    const old = new Date(NOW.getTime() - H);
    expect(resolveBreak(old, NOW, "24h").ok).toBe(true);
  });
});

describe("placement refusal", () => {
  const none = { breakUntil: null, dailyBetLimit: null };
  it("allows play with no settings", () => expect(playRefusal(none, 50, NOW)).toBeNull());
  it("refuses on a break, with the end time in kind copy", () => {
    const r = playRefusal({ ...none, breakUntil: new Date(NOW.getTime() + H) }, 0, NOW);
    expect(r?.code).toBe("on_break");
    expect(r?.message).toMatch(/break you chose/);
  });
  it("refuses at the daily limit, not before", () => {
    const s = { ...none, dailyBetLimit: 3 };
    expect(playRefusal(s, 2, NOW)).toBeNull();
    expect(playRefusal(s, 3, NOW)?.code).toBe("daily_limit");
  });
});

describe("validation", () => {
  it("accepts null and in-range integers only", () => {
    expect(parseDailyBetLimit(null)).toEqual({ ok: true, value: null });
    expect(parseDailyBetLimit(5)).toEqual({ ok: true, value: 5 });
    for (const bad of [0, -1, 1.5, 501, "5", NaN]) expect(parseDailyBetLimit(bad).ok).toBe(false);
    expect(parseReminderMinutes(90)).toEqual({ ok: true, value: 90 });
    for (const bad of [0, 9, 721, 30.5, "30"]) expect(parseReminderMinutes(bad).ok).toBe(false);
  });
});

describe("activity credit", () => {
  const at = (s: number) => new Date(NOW.getTime() + s * 1000);
  it("credits a minute for the first ping of a day", () => expect(activityCredit(null, NOW)).toEqual({ accept: true, creditSeconds: 60 }));
  it("ignores pings under a minute apart", () => {
    expect(activityCredit(NOW, at(10)).accept).toBe(false);
    expect(activityCredit(NOW, at(30)).accept).toBe(false);
  });
  it("credits the gap for steady pings and one minute after a long idle gap", () => {
    expect(activityCredit(NOW, at(60))).toEqual({ accept: true, creditSeconds: 60 });
    expect(activityCredit(NOW, at(200))).toEqual({ accept: true, creditSeconds: 200 });
    expect(activityCredit(NOW, at(3600))).toEqual({ accept: true, creditSeconds: 60 });
  });
});

describe("reality check", () => {
  it("triggers at a net loss of half the starting bankroll in a day", () => {
    expect(REALITY_CHECK_LOSS_COINS).toBe(5_000);
    expect(realityCheckTriggered(-4_999)).toBe(false);
    expect(realityCheckTriggered(-5_000)).toBe(true);
    expect(realityCheckTriggered(-9_000)).toBe(true);
    expect(realityCheckTriggered(3_000)).toBe(false);
  });
});
