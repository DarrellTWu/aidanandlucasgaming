import { describe, expect, it } from "vitest";
import { canRebuy, seasonBounds, seasonIdFor } from "./season";

describe("season", () => {
  it("seasonIdFor uses UTC month", () => {
    expect(seasonIdFor(new Date("2026-03-15T12:00:00Z"))).toBe("2026-03");
    expect(seasonIdFor(new Date("2026-01-31T23:59:59.999Z"))).toBe("2026-01");
    expect(seasonIdFor(new Date("2026-02-01T00:00:00Z"))).toBe("2026-02");
    expect(seasonIdFor(new Date("2026-12-31T23:59:59Z"))).toBe("2026-12");
    // 2026-03-01 in UTC even though still Feb 28 in US timezones
    expect(seasonIdFor(new Date("2026-03-01T01:00:00Z"))).toBe("2026-03");
  });
  it("seasonBounds", () => {
    expect(seasonBounds("2026-03")).toEqual({ start: new Date("2026-03-01T00:00:00Z"), end: new Date("2026-04-01T00:00:00Z") });
    expect(seasonBounds("2026-12").end).toEqual(new Date("2027-01-01T00:00:00Z"));
    expect(seasonBounds("2028-02").end).toEqual(new Date("2028-03-01T00:00:00Z"));
  });
  it("seasonBounds rejects bad ids and round-trips", () => {
    for (const bad of ["2026-13", "2026-00", "26-01", "2026-1", "x"]) expect(() => seasonBounds(bad)).toThrow();
    const { start, end } = seasonBounds("2026-07");
    expect(seasonIdFor(start)).toBe("2026-07");
    expect(seasonIdFor(new Date(end.getTime() - 1))).toBe("2026-07");
  });
  it("canRebuy", () => {
    expect(canRebuy(99, 0)).toBe(true);
    expect(canRebuy(100, 0)).toBe(false);
    expect(canRebuy(50, 49)).toBe(true);
    expect(canRebuy(50, 50)).toBe(false);
    expect(canRebuy(0, 0)).toBe(true);
    expect(canRebuy(0, 5000)).toBe(false);
  });
});
