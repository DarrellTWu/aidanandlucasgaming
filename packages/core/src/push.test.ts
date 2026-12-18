import { describe, expect, it } from "vitest";
import { PUSH_DAILY_CAP } from "./tuning";
import { decidePush, isQuietHour, streakAtRiskEligible } from "./push";

// December: New York is UTC-5.
const ny = (day: string, hour: number) => new Date(new Date(`${day}T00:30:00Z`).getTime() + (hour + 5) * 3_600_000);

describe("quiet hours", () => {
  it("covers 11 PM to 8 AM New York time, wrapping midnight", () => {
    expect(isQuietHour(ny("2026-12-16", 22))).toBe(false);
    expect(isQuietHour(ny("2026-12-16", 23))).toBe(true);
    expect(isQuietHour(new Date("2026-12-17T03:00:00Z"))).toBe(false); // 10 PM
  });
  it("is quiet at 2 AM and 7 AM, open from 8 AM", () => {
    expect(isQuietHour(new Date("2026-12-17T07:00:00Z"))).toBe(true); // 2 AM
    expect(isQuietHour(new Date("2026-12-17T12:59:00Z"))).toBe(true); // 7:59 AM
    expect(isQuietHour(new Date("2026-12-17T13:00:00Z"))).toBe(false); // 8:00 AM
  });
});

describe("decidePush", () => {
  const day = new Date("2026-12-16T17:00:00Z");
  it("sends under the cap, drops at the cap, waits in quiet hours", () => {
    expect(decidePush(day, 0)).toBe("send");
    expect(decidePush(day, PUSH_DAILY_CAP - 1)).toBe("send");
    expect(decidePush(day, PUSH_DAILY_CAP)).toBe("drop");
    expect(decidePush(new Date("2026-12-17T07:00:00Z"), 0)).toBe("wait");
  });
});

describe("streakAtRiskEligible", () => {
  const evening = new Date("2026-12-17T01:30:00Z"); // 8:30 PM on 2026-12-16 in New York
  const base = { now: evening, current: 5, lastDay: "2026-12-15", onBreak: false };
  it("needs a real streak that was last extended yesterday, in the evening", () => {
    expect(streakAtRiskEligible(base)).toBe(true);
    expect(streakAtRiskEligible({ ...base, current: 2 })).toBe(false);
    expect(streakAtRiskEligible({ ...base, lastDay: "2026-12-16" })).toBe(false); // visited today
    expect(streakAtRiskEligible({ ...base, lastDay: "2026-12-13" })).toBe(false); // already settled/ended
    expect(streakAtRiskEligible({ ...base, lastDay: null })).toBe(false);
    expect(streakAtRiskEligible({ ...base, now: new Date("2026-12-16T20:00:00Z") })).toBe(false); // 3 PM: too early
  });
  it("never fires on a break or in quiet hours", () => {
    expect(streakAtRiskEligible({ ...base, onBreak: true })).toBe(false);
    expect(streakAtRiskEligible({ ...base, now: new Date("2026-12-17T04:30:00Z") })).toBe(false); // 11:30 PM
  });
});
