import { describe, expect, it } from "vitest";
import { advanceStreak, daysToNextFreeze, emptyStreak, streakXp, type StreakState } from "./streaks";

const run = (days: string[], start: StreakState = emptyStreak(), brk: { from: string; to: string } | null = null) => {
  let s = start;
  const steps = days.map((d) => {
    const step = advanceStreak(s, d, brk);
    s = step.state;
    return step;
  });
  return { s, steps };
};

describe("streak XP", () => {
  it("is 10 x length, capped at 70", () => {
    expect([1, 2, 6, 7, 8, 30].map(streakXp)).toEqual([10, 20, 60, 70, 70, 70]);
    expect(streakXp(0)).toBe(0);
  });
});

describe("advanceStreak", () => {
  it("counts consecutive days and ignores a repeat visit the same day", () => {
    const { s, steps } = run(["2026-12-01", "2026-12-02", "2026-12-02", "2026-12-03"]);
    expect(s).toMatchObject({ current: 3, longest: 3, lastDay: "2026-12-03" });
    expect(steps.map((x) => x.newDay)).toEqual([true, true, false, true]);
    expect(steps.map((x) => x.xp)).toEqual([10, 20, 0, 30]);
  });

  it("earns a freeze every 7th day and holds at most 2", () => {
    const days = Array.from({ length: 21 }, (_, i) => `2026-12-${String(i + 1).padStart(2, "0")}`);
    const { s, steps } = run(days);
    expect(steps.filter((x) => x.freezeEarned).map((x) => x.state.current)).toEqual([7, 14]);
    expect(s.freezes).toBe(2); // the 21st day would be a third: held at 2
    expect(daysToNextFreeze(s.current)).toBe(7);
  });

  it("uses a freeze automatically on a missed day, then breaks when none are left", () => {
    const held: StreakState = { current: 10, longest: 10, freezes: 1, lastDay: "2026-12-10" };
    const covered = advanceStreak(held, "2026-12-12"); // missed the 11th
    expect(covered.state).toMatchObject({ current: 11, freezes: 0 });
    expect(covered.freezesUsed).toBe(1);
    expect(covered.brokeFrom).toBeNull();

    const twoMissed = advanceStreak(held, "2026-12-13"); // missed 11th and 12th, one freeze
    expect(twoMissed.state).toMatchObject({ current: 1, freezes: 0 });
    expect(twoMissed.brokeFrom).toBe(10);
    expect(twoMissed.freezesUsed).toBe(1);
    expect(twoMissed.state.longest).toBe(10);
  });

  it("a long gap restarts at 1", () => {
    const r = advanceStreak({ current: 5, longest: 5, freezes: 2, lastDay: "2025-01-01" }, "2026-12-18");
    expect(r.state.current).toBe(1);
    expect(r.state.freezes).toBe(0);
  });

  it("days inside a self-chosen break neither break the streak nor use freezes", () => {
    const held: StreakState = { current: 9, longest: 9, freezes: 1, lastDay: "2026-12-10" };
    const brk = { from: "2026-12-10", to: "2026-12-16" };
    const r = advanceStreak(held, "2026-12-17", brk);
    expect(r.state).toMatchObject({ current: 10, freezes: 1 });
    expect(r.freezesUsed).toBe(0);
    // a miss after the break ends still costs a freeze
    const after = advanceStreak(held, "2026-12-18", brk);
    expect(after.freezesUsed).toBe(1);
    expect(after.state.current).toBe(10);
    // and with no freeze, that miss breaks it
    const broke = advanceStreak({ ...held, freezes: 0 }, "2026-12-18", brk);
    expect(broke.state.current).toBe(1);
    expect(broke.brokeFrom).toBe(9);
  });

  it("the first visit starts a streak of 1; the past is a no-op", () => {
    expect(advanceStreak(emptyStreak(), "2026-12-18").state).toMatchObject({ current: 1, lastDay: "2026-12-18" });
    const s: StreakState = { current: 3, longest: 3, freezes: 0, lastDay: "2026-12-18" };
    expect(advanceStreak(s, "2026-12-17").newDay).toBe(false);
  });
});
