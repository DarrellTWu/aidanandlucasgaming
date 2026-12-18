import { describe, expect, it } from "vitest";
import { nextPrizeLine, seasonDaysLeft } from "./prize";

const profits = Array.from({ length: 150 }, (_, i) => 1500 - i * 10); // rank r has 1510 - 10r

describe("nextPrizeLine", () => {
  it("is null when unranked or champion", () => {
    expect(nextPrizeLine(null, 0, profits)).toBeNull();
    expect(nextPrizeLine(1, 1500, profits)).toBeNull();
  });
  it("targets top 100 from outside, then 10, then 1", () => {
    expect(nextPrizeLine(120, 310, profits)).toEqual({ line: 100, gap: 510 - 310 });
    expect(nextPrizeLine(100, 510, profits)).toEqual({ line: 10, gap: 1410 - 510 });
    expect(nextPrizeLine(11, 1400, profits)).toEqual({ line: 10, gap: 10 });
    expect(nextPrizeLine(10, 1410, profits)).toEqual({ line: 1, gap: 0 + 90 });
    expect(nextPrizeLine(2, 1490, profits)).toEqual({ line: 1, gap: 10 });
  });
  it("small fields skip lines that do not exist", () => {
    expect(nextPrizeLine(5, 100, [500, 400, 300, 200, 100])).toEqual({ line: 1, gap: 400 });
  });
});

describe("seasonDaysLeft", () => {
  it("counts days to the end of the New York month", () => {
    expect(seasonDaysLeft(new Date("2026-12-18T15:00:00Z"))).toBe(14);
    expect(seasonDaysLeft(new Date("2026-12-31T20:00:00Z"))).toBe(1);
  });
});
