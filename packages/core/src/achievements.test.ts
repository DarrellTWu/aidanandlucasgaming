import { describe, expect, it } from "vitest";
import {
  ACHIEVEMENTS,
  ACHIEVEMENT_CATEGORIES,
  ACHIEVEMENT_CHECKS,
  ACHIEVEMENT_TIERS,
  achievementXp,
  emptyFacts,
  evaluateAchievements,
  longestWinRun,
  rarityLabel,
  rarityPercent,
  type BetFact,
  type LegFact,
} from "./achievements";
import { boardFinishXp } from "./progression";
import { rankXp } from "./leaderboard";

const leg = (o: Partial<LegFact> = {}): LegFact => ({ league: "NBA", marketType: "moneyline", americanOdds: -110, result: "won", impliedProbNoVig: 0.5, ...o });
const bet = (o: Partial<BetFact> = {}, legs: LegFact[] = [leg()]): BetFact => ({ status: "won", settledAt: new Date("2026-12-16T12:00:00Z"), tailMode: null, legs, ...o });
const facts = (o: Partial<ReturnType<typeof emptyFacts>> = {}) => ({ ...emptyFacts(), ...o });

describe("definitions", () => {
  it("has about 40 unique definitions, each with a check, a tier and a category", () => {
    expect(ACHIEVEMENTS.length).toBeGreaterThanOrEqual(40);
    expect(new Set(ACHIEVEMENTS.map((a) => a.id)).size).toBe(ACHIEVEMENTS.length);
    for (const a of ACHIEVEMENTS) {
      expect(ACHIEVEMENT_CHECKS[a.id]).toBeTypeOf("function");
      expect(ACHIEVEMENT_TIERS).toContain(a.tier);
      expect(ACHIEVEMENT_CATEGORIES).toContain(a.category);
    }
    for (const c of ACHIEVEMENT_CATEGORIES) expect(ACHIEVEMENTS.some((a) => a.category === c)).toBe(true);
    for (const t of ACHIEVEMENT_TIERS) expect(ACHIEVEMENTS.some((a) => a.tier === t)).toBe(true);
  });
  it("keeps the original 13 ids", () => {
    const ids = ACHIEVEMENTS.map((a) => a.id) as string[];
    for (const id of ["first_win", "three_leg_club", "long_shot", "calibrated", "duelist", "giant_slayer", "podium", "two_sport", "contrarian", "tastemaker", "prop_star", "recruiter", "rookie"]) {
      expect(ids).toContain(id);
    }
  });
  it("pays 50 / 100 / 250 / 500 / 1000 XP by tier", () => {
    expect(ACHIEVEMENT_TIERS.map(achievementXp)).toEqual([50, 100, 250, 500, 1000]);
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
  it("rookie needs the completed Rookie quests", () => {
    expect(ACHIEVEMENT_CHECKS.rookie(facts())).toBe(false);
    expect(ACHIEVEMENT_CHECKS.rookie(facts({ starterComplete: true }))).toBe(true);
  });
});

describe("new evaluators", () => {
  it("bet kinds", () => {
    expect(ACHIEVEMENT_CHECKS.sgp_hit(facts({ bets: [bet({ kind: "sgp" })] }))).toBe(true);
    expect(ACHIEVEMENT_CHECKS.sgp_hit(facts({ bets: [bet({ kind: "sgp", status: "lost" })] }))).toBe(false);
    expect(ACHIEVEMENT_CHECKS.teaser_sweep(facts({ bets: [bet({ kind: "teaser" })] }))).toBe(true);
    expect(ACHIEVEMENT_CHECKS.round_robin_hit(facts({ bets: [bet({ roundRobin: true })] }))).toBe(true);
    expect(ACHIEVEMENT_CHECKS.round_robin_hit(facts({ bets: [bet()] }))).toBe(false);
    expect(ACHIEVEMENT_CHECKS.live_win(facts({ bets: [bet({ isLive: true })] }))).toBe(true);
    expect(ACHIEVEMENT_CHECKS.futures_hit(facts({ futuresWon: 1 }))).toBe(true);
  });
  it("big score, moonshot, five-leg, dog pound", () => {
    expect(ACHIEVEMENT_CHECKS.big_score(facts({ bets: [bet({ profit: 4999 })] }))).toBe(false);
    expect(ACHIEVEMENT_CHECKS.big_score(facts({ bets: [bet({ profit: 5000 })] }))).toBe(true);
    expect(ACHIEVEMENT_CHECKS.moonshot(facts({ bets: [bet({}, [leg({ americanOdds: 999 })])] }))).toBe(false);
    expect(ACHIEVEMENT_CHECKS.moonshot(facts({ bets: [bet({}, [leg({ americanOdds: 1000 })])] }))).toBe(true);
    const five = Array.from({ length: 5 }, () => leg());
    expect(ACHIEVEMENT_CHECKS.five_leg_club(facts({ bets: [bet({}, five)] }))).toBe(true);
    expect(ACHIEVEMENT_CHECKS.five_leg_club(facts({ bets: [bet({}, five.slice(1))] }))).toBe(false);
    const dogs = [leg({ americanOdds: 120 }), leg({ americanOdds: 150 }), leg({ americanOdds: 105 })];
    expect(ACHIEVEMENT_CHECKS.dog_pound(facts({ bets: [bet({}, dogs)] }))).toBe(true);
    expect(ACHIEVEMENT_CHECKS.dog_pound(facts({ bets: [bet({}, [...dogs.slice(1), leg({ americanOdds: -110 })])] }))).toBe(false);
  });
  it("hot hand counts consecutive wins in settlement order, skipping pushes", () => {
    const at = (i: number, status: BetFact["status"]) => bet({ status, settledAt: new Date(Date.UTC(2026, 11, 1, i)) });
    const run = (...s: BetFact["status"][]) => s.map((st, i) => at(i, st));
    expect(longestWinRun(run("won", "won", "lost", "won", "won", "won"))).toBe(3);
    expect(longestWinRun(run("won", "won", "push", "won", "won", "won"))).toBe(5);
    expect(ACHIEVEMENT_CHECKS.hot_hand(facts({ bets: run("won", "won", "won", "won", "won") }))).toBe(true);
    expect(ACHIEVEMENT_CHECKS.hot_hand(facts({ bets: run("won", "won", "won", "won", "lost", "won") }))).toBe(false);
  });
  it("competition ladder", () => {
    const duel = (n: number) => Array.from({ length: n }, () => ({ outcome: "won" as const, ownRatingBefore: 1200, opponentRatingBefore: 1200 }));
    expect(ACHIEVEMENT_CHECKS.duel_regular(facts({ duels: duel(4) }))).toBe(false);
    expect(ACHIEVEMENT_CHECKS.duel_regular(facts({ duels: duel(5) }))).toBe(true);
    expect(ACHIEVEMENT_CHECKS.duel_master(facts({ duels: duel(24) }))).toBe(false);
    expect(ACHIEVEMENT_CHECKS.duel_master(facts({ duels: duel(25) }))).toBe(true);
    expect(ACHIEVEMENT_CHECKS.tournament_win(facts({ tournaments: [{ finalRank: 1, entrants: 3 }] }))).toBe(false);
    expect(ACHIEVEMENT_CHECKS.tournament_win(facts({ tournaments: [{ finalRank: 1, entrants: 4 }] }))).toBe(true);
    expect(ACHIEVEMENT_CHECKS.bracket_champion(facts({ bracketTitles: 1 }))).toBe(true);
    expect(ACHIEVEMENT_CHECKS.league_champion(facts({ leagueTitles: 1 }))).toBe(true);
    expect(ACHIEVEMENT_CHECKS.survivor_win(facts({ survivorWins: 1 }))).toBe(true);
    expect(ACHIEVEMENT_CHECKS.weekly_top10(facts({ weeklyTop10: 1 }))).toBe(true);
    const best = (r: number | null) => facts({ bestSeasonRank: r });
    expect([100, 11, 10, 2, 1].map((r) => [ACHIEVEMENT_CHECKS.season_top100(best(r)), ACHIEVEMENT_CHECKS.season_top10(best(r)), ACHIEVEMENT_CHECKS.season_champion(best(r))])).toEqual([
      [true, false, false],
      [true, false, false],
      [true, true, false],
      [true, true, false],
      [true, true, true],
    ]);
    expect(ACHIEVEMENT_CHECKS.season_top100(best(101))).toBe(false);
    expect(ACHIEVEMENT_CHECKS.season_top100(best(null))).toBe(false);
  });
  it("social, mastery and milestones", () => {
    expect(ACHIEVEMENT_CHECKS.founder(facts({ groupsFounded: 1 }))).toBe(true);
    expect(ACHIEVEMENT_CHECKS.hype_squad(facts({ reactionsGiven: 9 }))).toBe(false);
    expect(ACHIEVEMENT_CHECKS.hype_squad(facts({ reactionsGiven: 10 }))).toBe(true);
    expect(ACHIEVEMENT_CHECKS.talent_scout(facts({ referrals: 5 }))).toBe(true);
    expect(ACHIEVEMENT_CHECKS.influencer(facts({ followers: 10 }))).toBe(true);
    const menu = [bet(), bet({ kind: "sgp" }), bet({ kind: "teaser", status: "lost" })];
    expect(ACHIEVEMENT_CHECKS.full_menu(facts({ bets: menu }))).toBe(false);
    expect(ACHIEVEMENT_CHECKS.full_menu(facts({ bets: menu, futuresSettled: 1 }))).toBe(true);
    expect([9, 10, 24, 25, 49, 50].map((l) => [ACHIEVEMENT_CHECKS.level_10(facts({ level: l })), ACHIEVEMENT_CHECKS.level_25(facts({ level: l })), ACHIEVEMENT_CHECKS.level_50(facts({ level: l }))])).toEqual([
      [false, false, false],
      [true, false, false],
      [true, false, false],
      [true, true, false],
      [true, true, false],
      [true, true, true],
    ]);
  });
  it("streak milestones are earned from the longest streak", () => {
    expect(evaluateAchievements(facts())).not.toContain("streak_7");
    expect(ACHIEVEMENTS.some((a) => "pending" in a)).toBe(false);
    expect(ACHIEVEMENT_CHECKS.streak_7(facts({ bestStreak: 7 }))).toBe(true);
    expect(ACHIEVEMENT_CHECKS.streak_30(facts({ bestStreak: 29 }))).toBe(false);
    expect(ACHIEVEMENT_CHECKS.streak_30(facts({ bestStreak: 30 }))).toBe(true);
  });
});

describe("rarity", () => {
  it("is holders over active players, to one decimal, never above 100%", () => {
    expect(rarityPercent(1, 8)).toBe(12.5);
    expect(rarityPercent(1, 3)).toBe(33.3);
    expect(rarityPercent(0, 10)).toBe(0);
    expect(rarityPercent(12, 10)).toBe(100);
    expect(rarityPercent(3, 0)).toBeNull();
  });
  it("labels", () => {
    expect(rarityLabel(1, 8)).toBe("12.5% of players");
    expect(rarityLabel(1, 5000)).toBe("<0.1% of players");
    expect(rarityLabel(0, 10)).toBe("0% of players");
    expect(rarityLabel(0, 0)).toBe("No data yet");
  });
});

describe("board finish XP and XP ranking", () => {
  it("weekly top 10 pays 300", () => {
    expect([1, 10, 11, null].map((r) => boardFinishXp("week", r))).toEqual([300, 300, 0, 0]);
  });
  it("season pays 1,000 / 2,500 / 5,000", () => {
    expect([1, 2, 10, 11, 100, 101, null].map((r) => boardFinishXp("season", r))).toEqual([5000, 2500, 2500, 1000, 1000, 0, 0]);
  });
  it("rankXp is competition ranking over players with XP, ties by id", () => {
    const rows = [
      { userId: "c", displayName: "C", xp: 50 },
      { userId: "a", displayName: "A", xp: 100 },
      { userId: "b", displayName: "B", xp: 100 },
      { userId: "z", displayName: "Z", xp: 0 },
    ];
    expect(rankXp(rows).map((r) => [r.userId, r.rank])).toEqual([["a", 1], ["b", 1], ["c", 3]]);
  });
});
