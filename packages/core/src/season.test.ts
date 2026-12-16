import { describe, expect, it } from "vitest";
import { daysElapsedInSeason, dayIdFor, seasonBounds, seasonGrantedThrough, seasonIdFor, weekBounds } from "./season";

describe("seasonIdFor / dayIdFor (America/New_York)", () => {
  it("mid-month", () => {
    expect(seasonIdFor(new Date("2026-03-15T12:00:00Z"))).toBe("2026-03");
    expect(dayIdFor(new Date("2026-03-15T12:00:00Z"))).toBe("2026-03-15");
  });
  it("2026-12-01T04:30Z is still November in New York (EST, UTC-5)", () => {
    const d = new Date("2026-12-01T04:30:00Z");
    expect(seasonIdFor(d)).toBe("2026-11");
    expect(dayIdFor(d)).toBe("2026-11-30");
  });
  it("month rolls over at 05:00Z in winter", () => {
    expect(seasonIdFor(new Date("2026-12-01T04:59:59.999Z"))).toBe("2026-11");
    expect(seasonIdFor(new Date("2026-12-01T05:00:00Z"))).toBe("2026-12");
  });
  it("month rolls over at 04:00Z in summer (EDT, UTC-4)", () => {
    expect(seasonIdFor(new Date("2026-07-01T03:59:59.999Z"))).toBe("2026-06");
    expect(seasonIdFor(new Date("2026-07-01T04:00:00Z"))).toBe("2026-07");
    expect(dayIdFor(new Date("2026-07-01T03:59:59Z"))).toBe("2026-06-30");
  });
  it("year boundary", () => {
    expect(seasonIdFor(new Date("2027-01-01T04:59:59Z"))).toBe("2026-12");
    expect(dayIdFor(new Date("2027-01-01T05:00:00Z"))).toBe("2027-01-01");
  });
  it("DST transition days", () => {
    // spring forward 2026-03-08 (02:00 EST -> 03:00 EDT at 07:00Z)
    expect(dayIdFor(new Date("2026-03-08T06:59:59Z"))).toBe("2026-03-08");
    expect(dayIdFor(new Date("2026-03-09T03:59:59Z"))).toBe("2026-03-08");
    expect(dayIdFor(new Date("2026-03-09T04:00:00Z"))).toBe("2026-03-09");
    // fall back 2026-11-01 (day is 25h)
    expect(dayIdFor(new Date("2026-11-01T03:59:59Z"))).toBe("2026-10-31");
    expect(dayIdFor(new Date("2026-11-01T04:00:00Z"))).toBe("2026-11-01");
    expect(dayIdFor(new Date("2026-11-02T04:59:59Z"))).toBe("2026-11-01");
    expect(dayIdFor(new Date("2026-11-02T05:00:00Z"))).toBe("2026-11-02");
  });
});

describe("seasonBounds", () => {
  it("returns New York month boundaries as UTC instants", () => {
    expect(seasonBounds("2026-12")).toEqual({
      start: new Date("2026-12-01T05:00:00Z"),
      end: new Date("2027-01-01T05:00:00Z"),
    });
    expect(seasonBounds("2026-07")).toEqual({
      start: new Date("2026-07-01T04:00:00Z"),
      end: new Date("2026-08-01T04:00:00Z"),
    });
  });
  it("handles months containing a DST change", () => {
    // March: starts EST (05:00Z), ends EDT (04:00Z)
    expect(seasonBounds("2026-03")).toEqual({
      start: new Date("2026-03-01T05:00:00Z"),
      end: new Date("2026-04-01T04:00:00Z"),
    });
    // November: starts EDT, ends EST
    expect(seasonBounds("2026-11")).toEqual({
      start: new Date("2026-11-01T04:00:00Z"),
      end: new Date("2026-12-01T05:00:00Z"),
    });
    expect(seasonBounds("2028-02").end).toEqual(new Date("2028-03-01T05:00:00Z"));
  });
  it("rejects bad ids and round-trips", () => {
    for (const bad of ["2026-13", "2026-00", "26-01", "2026-1", "x"]) expect(() => seasonBounds(bad)).toThrow();
    for (const id of ["2026-03", "2026-07", "2026-11", "2026-12", "2027-01"]) {
      const { start, end } = seasonBounds(id);
      expect(seasonIdFor(start)).toBe(id);
      expect(seasonIdFor(new Date(start.getTime() - 1))).not.toBe(id);
      expect(seasonIdFor(new Date(end.getTime() - 1))).toBe(id);
      expect(seasonIdFor(end)).not.toBe(id);
    }
  });
});

describe("seasonGrantedThrough", () => {
  it("start bankroll on day 1, +1,000 per later day", () => {
    expect(daysElapsedInSeason("2026-12", "2026-12-01")).toBe(1);
    expect(seasonGrantedThrough("2026-12", "2026-12-01")).toBe(10_000);
    expect(seasonGrantedThrough("2026-12", "2026-12-02")).toBe(11_000);
    expect(seasonGrantedThrough("2026-12", "2026-12-16")).toBe(25_000);
    expect(seasonGrantedThrough("2026-12", "2026-12-31")).toBe(40_000);
  });
  it("rejects days outside the season", () => {
    expect(() => seasonGrantedThrough("2026-12", "2027-01-01")).toThrow(RangeError);
    expect(() => seasonGrantedThrough("2026-02", "2026-02-30")).toThrow(RangeError);
    expect(() => seasonGrantedThrough("2026-12", "bad")).toThrow(RangeError);
  });
});

describe("weekBounds (Monday-Sunday, America/New_York)", () => {
  it("a Wednesday maps to its Monday", () => {
    const w = weekBounds(new Date("2026-12-16T15:00:00Z"));
    expect(w.id).toBe("2026-12-14");
    expect(w.start.toISOString()).toBe("2026-12-14T05:00:00.000Z");
    expect(w.end.toISOString()).toBe("2026-12-21T05:00:00.000Z");
  });
  it("Sunday night ET still belongs to the week; Monday 00:00 ET starts the next", () => {
    expect(weekBounds(new Date("2026-12-21T04:59:59Z")).id).toBe("2026-12-14");
    expect(weekBounds(new Date("2026-12-21T05:00:00Z")).id).toBe("2026-12-21");
    expect(weekBounds(new Date("2026-12-14T04:59:59Z")).id).toBe("2026-12-07");
  });
  it("crosses month and year boundaries", () => {
    expect(weekBounds(new Date("2027-01-01T17:00:00Z")).id).toBe("2026-12-28");
    expect(weekBounds(new Date("2026-03-01T17:00:00Z")).id).toBe("2026-02-23");
  });
  it("handles DST: weeks are 7 calendar days, not 168 hours", () => {
    const w = weekBounds(new Date("2026-03-10T12:00:00Z")); // DST starts Sun 2026-03-08
    expect(w.id).toBe("2026-03-09");
    expect(w.start.toISOString()).toBe("2026-03-09T04:00:00.000Z");
    const prev = weekBounds(new Date("2026-03-05T12:00:00Z"));
    expect(prev.end.getTime() - prev.start.getTime()).toBe(167 * 3_600_000);
    expect(prev.end.toISOString()).toBe(w.start.toISOString());
  });
});
