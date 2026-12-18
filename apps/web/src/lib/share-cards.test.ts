import { describe, expect, it } from "vitest";
import { americanFromMultiplier, clip, mostFrequent, rarityLine, resolveOrigin, sanitizeRef, shapeBetCard, shapeRecapCard, withRef } from "./share-cards";

describe("origin and ref links", () => {
  it("prefers BETTER_AUTH_URL, then the forwarded host, then localhost", () => {
    expect(resolveOrigin({ envUrl: "https://alg.example/app", host: "x.test" })).toBe("https://alg.example");
    expect(resolveOrigin({ envUrl: null, host: "x.test", proto: "http" })).toBe("http://x.test");
    expect(resolveOrigin({ host: "x.test" })).toBe("https://x.test");
    expect(resolveOrigin({ envUrl: "not a url" })).toBe("http://localhost:3000");
  });
  it("accepts only valid display names as refs", () => {
    expect(sanitizeRef("Bea_22")).toBe("Bea_22");
    expect(sanitizeRef(["Bea", "x"])).toBe("Bea");
    expect(sanitizeRef("a b")).toBeNull();
    expect(sanitizeRef("<script>")).toBeNull();
    expect(sanitizeRef(undefined)).toBeNull();
  });
  it("adds or replaces ?ref and keeps other params and hashes", () => {
    expect(withRef("/bet/1", "Bea")).toBe("/bet/1?ref=Bea");
    expect(withRef("/bet/1?x=1", "Bea")).toBe("/bet/1?x=1&ref=Bea");
    expect(withRef("/u/A?ref=Old#top", "Bea")).toBe("/u/A?ref=Bea#top");
    expect(withRef("/bet/1", "bad name")).toBe("/bet/1");
    expect(withRef("/bet/1", null)).toBe("/bet/1");
  });
});

describe("card shaping", () => {
  const leg = (n: number) => ({ eventLabel: "A @ B", pickLabel: `Pick ${n}`, marketLabel: "Spread", americanOdds: n % 2 ? 150 : -110, result: "won" });
  it("shapes a won parlay with net winnings and combined odds", () => {
    const c = shapeBetCard({ status: "won", kind: "standard", stake: 100, potentialPayout: 600, payout: 600, legs: [1, 2, 3, 4, 5, 6].map(leg) });
    expect(c.stamp).toBe("WON");
    expect(c.title).toBe("6-leg parlay");
    expect(c.legs).toHaveLength(4);
    expect(c.moreLegs).toBe(2);
    expect(c.net).toBe("+500");
    expect(c.payoutLabel).toBe("PAID");
    expect(c.combinedOdds).toBe("+500");
  });
  it("shows a loss as zero payout and an open bet as to-pay", () => {
    const lost = shapeBetCard({ status: "lost", kind: "standard", stake: 50, potentialPayout: 100, payout: 0, legs: [leg(1)] });
    expect(lost).toMatchObject({ stamp: "LOST", payout: "0", net: null, title: "Single", combinedOdds: null });
    const open = shapeBetCard({ status: "open", kind: "sgp", stake: 50, potentialPayout: 125, payout: null, legs: [leg(1), leg(2)] });
    expect(open).toMatchObject({ stamp: "OPEN", payoutLabel: "TO PAY", payout: "125", title: "Same-game parlay" });
  });
  it("converts multipliers to american odds", () => {
    expect(americanFromMultiplier(3)).toBe(200);
    expect(americanFromMultiplier(1.5)).toBe(-200);
    expect(americanFromMultiplier(1)).toBeNull();
  });
  it("shapes a recap with empty states", () => {
    const r = shapeRecapCard({ profit: -40, rank: null, rankedOf: 9, biggestHit: null, biggestParlay: null, favouriteTeam: null, record: { won: 1, lost: 2, push: 0 } });
    expect(r).toMatchObject({ profit: "-40", profitPositive: false, rank: "Unranked", record: "1-2-0", bestHit: "None yet", favouriteTeam: "Undecided" });
    const g = shapeRecapCard({ profit: 1200, rank: 3, rankedOf: 40, biggestHit: { profit: 900, pickLabel: "Celtics -3.5" }, biggestParlay: { profit: 700, legs: 4 }, favouriteTeam: "Celtics", record: { won: 5, lost: 2, push: 1 } });
    expect(g).toMatchObject({ profit: "+1,200", rank: "#3", rankSub: "of 40", biggestParlay: "+700", biggestParlaySub: "4-leg parlay", bestHit: "+900", bestHitSub: "Celtics -3.5" });
  });
  it("helpers", () => {
    expect(clip("abcdefghij", 5)).toBe("abcd\u2026");
    expect(rarityLine("12.4% of players")).toBe("12.4% of players have this");
    expect(rarityLine("<0.1% of players")).toBe("<0.1% of players have this");
    expect(rarityLine("No data yet")).toBe("Be one of the first to earn it");
    expect(mostFrequent(["a", "b", "b"])).toBe("b");
    expect(mostFrequent([])).toBeNull();
  });
});
