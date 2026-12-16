import { describe, expect, it } from "vitest";
import {
  americanToDecimal, decimalToAmerican, impliedProbability, isValidAmericanOdds,
  noVigProbabilities, probabilityToAmerican,
} from "./odds";

describe("odds", () => {
  it("validates", () => {
    for (const a of [100, -100, 150, -110, 10000, -10000]) expect(isValidAmericanOdds(a)).toBe(true);
    for (const a of [0, 99, -99, 50, 100.5, NaN, Infinity]) expect(isValidAmericanOdds(a)).toBe(false);
  });
  it("americanToDecimal", () => {
    expect(americanToDecimal(150)).toBe(2.5);
    expect(americanToDecimal(-200)).toBe(1.5);
    expect(americanToDecimal(100)).toBe(2);
    expect(americanToDecimal(-100)).toBe(2);
    expect(() => americanToDecimal(50)).toThrow();
  });
  it("decimalToAmerican", () => {
    expect(decimalToAmerican(2.5)).toBe(150);
    expect(decimalToAmerican(1.5)).toBe(-200);
    expect(decimalToAmerican(2)).toBe(100);
    expect(decimalToAmerican(1.9999)).toBe(-100);
    expect(decimalToAmerican(2.0001)).toBe(100);
    expect(decimalToAmerican(1.91)).toBe(-110);
    expect(() => decimalToAmerican(1)).toThrow();
    expect(() => decimalToAmerican(NaN)).toThrow();
  });
  it("round-trips common prices", () => {
    for (const a of [-110, -250, 100, 120, 300, -105, 1000]) expect(decimalToAmerican(americanToDecimal(a))).toBe(a === -100 ? 100 : a);
  });
  it("impliedProbability", () => {
    expect(impliedProbability(-100)).toBe(0.5);
    expect(impliedProbability(150)).toBeCloseTo(0.4);
    expect(impliedProbability(-200)).toBeCloseTo(2 / 3);
  });
  it("noVigProbabilities", () => {
    const p = noVigProbabilities([-110, -110]);
    expect(p[0]).toBeCloseTo(0.5);
    const q = noVigProbabilities([-200, 170]);
    expect(q[0]! + q[1]!).toBeCloseTo(1);
    expect(q[0]!).toBeGreaterThan(q[1]!);
    expect(noVigProbabilities([])).toEqual([]);
    expect(noVigProbabilities([-300, 150, 400]).reduce((s, x) => s + x, 0)).toBeCloseTo(1);
  });
  it("probabilityToAmerican", () => {
    expect(probabilityToAmerican(0.5)).toBe(100);
    expect(probabilityToAmerican(0.75)).toBe(-300);
    expect(probabilityToAmerican(0.25)).toBe(300);
    expect(probabilityToAmerican(0.5001)).toBe(-100);
    expect(() => probabilityToAmerican(0)).toThrow();
    expect(() => probabilityToAmerican(1)).toThrow();
  });
});
