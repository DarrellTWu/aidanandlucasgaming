import { describe, expect, it } from "vitest";
import { deriveChecklist, emptyStarterFacts, explainPrice, parlayTable, STARTER_ITEMS } from "./onboarding";

describe("explainPrice", () => {
  it("favorites and underdogs", () => {
    expect(explainPrice(100, -110)).toMatchObject({ payout: 190, profit: 90 });
    expect(explainPrice(100, -110).impliedProbability).toBeCloseTo(0.5238, 4);
    expect(explainPrice(100, 150)).toMatchObject({ payout: 250, profit: 150, impliedProbability: 0.4 });
  });
  it("rounds the payout down like a real bet", () => {
    expect(explainPrice(15, -110).payout).toBe(28);
  });
});

describe("parlayTable", () => {
  const t = parlayTable(-110);
  it("has one row per leg count with compounding multiplier and halving hit chance", () => {
    expect(t.map((r) => r.legs)).toEqual([1, 2, 3, 4]);
    expect(t[0]!.multiplier).toBeCloseTo(1.909, 3);
    expect(t[1]!.multiplier).toBeCloseTo(3.645, 3);
    expect(t.map((r) => r.hitChance)).toEqual([0.5, 0.25, 0.125, 0.0625]);
  });
  it("expected return shrinks with every leg (the vig compounds)", () => {
    expect(t[0]!.expectedReturnPer100).toBeCloseTo(95.45, 1);
    for (let i = 1; i < t.length; i++) expect(t[i]!.expectedReturnPer100).toBeLessThan(t[i - 1]!.expectedReturnPer100);
    expect(t[3]!.expectedReturnPer100).toBeLessThan(85);
  });
});

describe("deriveChecklist", () => {
  it("starts empty", () => {
    const c = deriveChecklist(emptyStarterFacts());
    expect(c).toMatchObject({ doneCount: 0, total: STARTER_ITEMS.length, complete: false });
  });
  it("each item reads its own fact, in any order", () => {
    const f = { ...emptyStarterFacts(), multiLegBets: 1, readOddsGuide: true };
    const c = deriveChecklist(f);
    expect(c.items.filter((i) => i.done).map((i) => i.id)).toEqual(["read_odds", "first_parlay"]);
  });
  it("react OR follow completes the social item", () => {
    expect(deriveChecklist({ ...emptyStarterFacts(), reactionsGiven: 1 }).items[4]!.done).toBe(true);
    expect(deriveChecklist({ ...emptyStarterFacts(), following: 1 }).items[4]!.done).toBe(true);
  });
  it("completes when all five are done", () => {
    const c = deriveChecklist({ readOddsGuide: true, singleBets: 2, multiLegBets: 1, groups: 1, reactionsGiven: 0, following: 3 });
    expect(c).toMatchObject({ doneCount: 5, complete: true });
  });
});
