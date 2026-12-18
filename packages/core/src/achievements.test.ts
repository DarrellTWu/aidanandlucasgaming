import { describe, expect, it } from "vitest";
import { ACHIEVEMENTS, ACHIEVEMENT_CHECKS, emptyFacts, evaluateAchievements, type BetFact, type LegFact } from "./achievements";

const leg = (o: Partial<LegFact> = {}): LegFact => ({ league: "NBA", marketType: "moneyline", americanOdds: -110, result: "won", impliedProbNoVig: 0.5, ...o });
const bet = (o: Partial<BetFact> = {}, legs: LegFact[] = [leg()]): BetFact => ({ status: "won", settledAt: new Date("2026-12-16T12:00:00Z"), tailMode: null, legs, ...o });
const facts = (o: Partial<ReturnType<typeof emptyFacts>> = {}) => ({ ...emptyFacts(), ...o });

describe("definitions", () => {
  it("has ~12 unique definitions, each with a check and a tier", () => {
    expect(ACHIEVEMENTS.length).toBe(13);
    expect(new Set(ACHIEVEMENTS.map((a) => a.id)).size).toBe(13);
    for (const a of ACHIEVEMENTS) {
      expect(ACHIEVEMENT_CHECKS[a.id]).toBeTypeOf("function");
      expect(["bronze", "silver", "gold"]).toContain(a.tier);
    }
  });
  it("earns nothing from nothing", () => expect(evaluateAchievements(emptyFacts())).toEqual([]));
});

describe("evaluators", () => {
  it("first_win", () => {
    expect(evaluateAchievements(facts({ bets: [bet({ status: "lost" })] }))).toEqual([]);
    expect(evaluateAchievements(facts({ bets: [bet()] }))).toContain("first_win");
  });
  it("three_leg_club needs a won parlay of 3+ legs", () => {
    expect(ACHIEVEMENT_CHECKS.three_leg_club(facts({ bets: [bet({}, [leg(), leg()])] }))).toBe(false);
    expect(ACHIEVEMENT_CHECKS.three_leg_club(facts({ bets: [bet({}, [leg(), leg(), leg()])] }))).toBe(true);
    expect(ACHIEVEMENT_CHECKS.three_leg_club(facts({ bets: [bet({ status: "lost" }, [leg(), leg(), leg()])] }))).toBe(false);
  });
  it("long_shot needs a single won at +500 or longer", () => {
    expect(ACHIEVEMENT_CHECKS.long_shot(facts({ bets: [bet({}, [leg({ americanOdds: 499 })])] }))).toBe(false);
    expect(ACHIEVEMENT_CHECKS.long_shot(facts({ bets: [bet({}, [leg({ americanOdds: 500 })])] }))).toBe(true);
    expect(ACHIEVEMENT_CHECKS.long_shot(facts({ bets: [bet({}, [leg({ americanOdds: 800 }), leg({ americanOdds: 800 })])] }))).toBe(false);
  });
  it("calibrated needs 20+ singles and a win rate within 5% of implied", () => {
    const mk = (wins: number, total: number, p: number) =>
      Array.from({ length: total }, (_, i) => bet({ status: i < wins ? "won" : "lost" }, [leg({ impliedProbNoVig: p })]));
    expect(ACHIEVEMENT_CHECKS.calibrated(facts({ bets: mk(10, 19, 0.5) }))).toBe(false); // too few
    expect(ACHIEVEMENT_CHECKS.calibrated(facts({ bets: mk(10, 20, 0.5) }))).toBe(true); // 50% vs 50%
    expect(ACHIEVEMENT_CHECKS.calibrated(facts({ bets: mk(11, 20, 0.5) }))).toBe(true); // 55% vs 50%: edge, within
    expect(ACHIEVEMENT_CHECKS.calibrated(facts({ bets: mk(12, 20, 0.5) }))).toBe(false); // 60% vs 50%
    expect(ACHIEVEMENT_CHECKS.calibrated(facts({ bets: mk(4, 20, 0.5) }))).toBe(false); // 20% vs 50%
  });
  it("calibrated ignores parlays, pushes and voids", () => {
    const singles = Array.from({ length: 20 }, (_, i) => bet({ status: i < 10 ? "won" : "lost" }));
    const noise = [bet({ status: "push" }), bet({ status: "void" }), bet({}, [leg(), leg()])];
    expect(ACHIEVEMENT_CHECKS.calibrated(facts({ bets: [...singles, ...noise] }))).toBe(true);
  });
  it("duelist and giant_slayer", () => {
    const lost = { outcome: "lost" as const, ownRatingBefore: 1200, opponentRatingBefore: 1400 };
    expect(ACHIEVEMENT_CHECKS.duelist(facts({ duels: [lost, { outcome: "draw", ownRatingBefore: 1200, opponentRatingBefore: 1200 }] }))).toBe(false);
    const win = { outcome: "won" as const, ownRatingBefore: 1200, opponentRatingBefore: 1250 };
    expect(ACHIEVEMENT_CHECKS.duelist(facts({ duels: [win] }))).toBe(true);
    expect(ACHIEVEMENT_CHECKS.giant_slayer(facts({ duels: [win] }))).toBe(false);
    expect(ACHIEVEMENT_CHECKS.giant_slayer(facts({ duels: [{ ...win, opponentRatingBefore: 1300 }] }))).toBe(true);
    expect(ACHIEVEMENT_CHECKS.giant_slayer(facts({ duels: [{ ...lost }] }))).toBe(false);
    expect(ACHIEVEMENT_CHECKS.giant_slayer(facts({ duels: [{ ...win, opponentRatingBefore: null }] }))).toBe(false);
  });
  it("podium needs top 3 of 4+", () => {
    expect(ACHIEVEMENT_CHECKS.podium(facts({ tournaments: [{ finalRank: 3, entrants: 10 }] }))).toBe(true);
    expect(ACHIEVEMENT_CHECKS.podium(facts({ tournaments: [{ finalRank: 4, entrants: 10 }] }))).toBe(false);
    expect(ACHIEVEMENT_CHECKS.podium(facts({ tournaments: [{ finalRank: 1, entrants: 3 }] }))).toBe(false);
    expect(ACHIEVEMENT_CHECKS.podium(facts({ tournaments: [{ finalRank: null, entrants: 10 }] }))).toBe(false);
  });
  it("two_sport needs NBA and NFL wins in the same Mon-Sun week", () => {
    const nba = bet({ settledAt: new Date("2026-12-15T18:00:00Z") }, [leg({ league: "NBA" })]); // Tue
    const nfl = bet({ settledAt: new Date("2026-12-20T18:00:00Z") }, [leg({ league: "NFL" })]); // Sun, same week
    const nflNext = bet({ settledAt: new Date("2026-12-21T18:00:00Z") }, [leg({ league: "NFL" })]); // next Monday
    expect(ACHIEVEMENT_CHECKS.two_sport(facts({ bets: [nba, nfl] }))).toBe(true);
    expect(ACHIEVEMENT_CHECKS.two_sport(facts({ bets: [nba, nflNext] }))).toBe(false);
    expect(ACHIEVEMENT_CHECKS.two_sport(facts({ bets: [nba, { ...nfl, status: "lost" }] }))).toBe(false);
  });
  it("contrarian needs a won fade (not a won tail)", () => {
    expect(ACHIEVEMENT_CHECKS.contrarian(facts({ bets: [bet({ tailMode: "tail" })] }))).toBe(false);
    expect(ACHIEVEMENT_CHECKS.contrarian(facts({ bets: [bet({ tailMode: "fade", status: "lost" })] }))).toBe(false);
    expect(ACHIEVEMENT_CHECKS.contrarian(facts({ bets: [bet({ tailMode: "fade" })] }))).toBe(true);
  });
  it("tastemaker needs 5 tailers on one bet", () => {
    expect(ACHIEVEMENT_CHECKS.tastemaker(facts({ maxTailers: 4 }))).toBe(false);
    expect(ACHIEVEMENT_CHECKS.tastemaker(facts({ maxTailers: 5 }))).toBe(true);
  });
  it("prop_star needs a won 3-leg all-prop parlay", () => {
    const props = [leg({ marketType: "player_prop" }), leg({ marketType: "player_prop" }), leg({ marketType: "player_prop" })];
    expect(ACHIEVEMENT_CHECKS.prop_star(facts({ bets: [bet({}, props)] }))).toBe(true);
    expect(ACHIEVEMENT_CHECKS.prop_star(facts({ bets: [bet({}, [...props.slice(0, 2), leg()])] }))).toBe(false);
    expect(ACHIEVEMENT_CHECKS.prop_star(facts({ bets: [bet({}, props.slice(0, 2))] }))).toBe(false);
  });
  it("recruiter needs a referral", () => {
    expect(ACHIEVEMENT_CHECKS.recruiter(facts({ referrals: 0 }))).toBe(false);
    expect(ACHIEVEMENT_CHECKS.recruiter(facts({ referrals: 1 }))).toBe(true);
  });
  it("rookie needs the completed Starter checklist", () => {
    expect(ACHIEVEMENT_CHECKS.rookie(facts())).toBe(false);
    expect(ACHIEVEMENT_CHECKS.rookie(facts({ starterComplete: true }))).toBe(true);
  });
});
