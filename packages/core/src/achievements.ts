// Achievements: data-driven definitions plus pure evaluators over a player's facts. Skill and
// variety based; no volume grinds, no streak maintenance (docs/PRINCIPLES.md). Granting is the
// caller's job (idempotent via unique(userId, achievementId)).
import { weekBounds } from "./season";
import {
  CALIBRATED_MIN_SINGLES,
  CALIBRATED_TOLERANCE,
  GIANT_RATING_GAP,
  LONG_SHOT_ODDS,
  PODIUM_MIN_ENTRANTS,
  PROP_STAR_LEGS,
  TASTEMAKER_TAILERS,
  THREE_LEG_CLUB_LEGS,
} from "./tuning";
import type { League, LegResult, MarketType } from "./types";
import type { TailMode } from "./social";

export type AchievementTier = "bronze" | "silver" | "gold";

export interface AchievementDef {
  id: string;
  name: string;
  description: string;
  tier: AchievementTier;
}

export const ACHIEVEMENTS = [
  { id: "first_win", name: "First Win", description: "Win a bet.", tier: "bronze" },
  { id: "three_leg_club", name: "Three-Leg Club", description: `Hit a parlay with ${THREE_LEG_CLUB_LEGS} or more legs.`, tier: "silver" },
  { id: "long_shot", name: "Long Shot", description: `Win a single bet at +${LONG_SHOT_ODDS} or longer.`, tier: "silver" },
  {
    id: "calibrated",
    name: "Calibrated",
    description: `Over ${CALIBRATED_MIN_SINGLES}+ settled singles, win about as often as the market said you would (within ${Math.round(CALIBRATED_TOLERANCE * 100)}%).`,
    tier: "gold",
  },
  { id: "duelist", name: "Duelist", description: "Win your first duel.", tier: "bronze" },
  { id: "giant_slayer", name: "Giant Slayer", description: `Beat a duel opponent rated ${GIANT_RATING_GAP} or more above you.`, tier: "gold" },
  { id: "podium", name: "Podium", description: `Finish top 3 in a tournament of ${PODIUM_MIN_ENTRANTS} or more players.`, tier: "silver" },
  { id: "two_sport", name: "Two-Sport", description: "Win bets in both the NBA and the NFL in the same week.", tier: "silver" },
  { id: "contrarian", name: "Contrarian", description: "Win a bet you made by fading someone else.", tier: "silver" },
  { id: "tastemaker", name: "Tastemaker", description: `Get ${TASTEMAKER_TAILERS} different people to tail one of your bets.`, tier: "gold" },
  { id: "prop_star", name: "Prop Star", description: `Hit a parlay of ${PROP_STAR_LEGS} or more player props.`, tier: "gold" },
  { id: "recruiter", name: "Recruiter", description: "Bring a friend in through your group invite. Recognition only.", tier: "bronze" },
  { id: "rookie", name: "Rookie", description: "Finish the Rookie quests: pick your teams, learn odds, place a bet, build a parlay, check your rank, enter a competition, join a group. Recognition only.", tier: "bronze" },
] as const satisfies readonly AchievementDef[];

export type AchievementId = (typeof ACHIEVEMENTS)[number]["id"];

const BY_ID = new Map<string, AchievementDef>(ACHIEVEMENTS.map((a) => [a.id, a]));
export const achievementById = (id: string): AchievementDef | undefined => BY_ID.get(id);

// --- Facts (what the db layer gathers; evaluators read nothing else) ---------

export interface LegFact {
  league: League;
  marketType: MarketType;
  americanOdds: number;
  result: LegResult | null;
  impliedProbNoVig: number;
}

/** A settled season bet (contest bets are excluded by the caller). */
export interface BetFact {
  status: "won" | "lost" | "push" | "void";
  settledAt: Date | null;
  tailMode: TailMode | null;
  legs: LegFact[];
}

export interface DuelFact {
  outcome: "won" | "lost" | "draw";
  ownRatingBefore: number | null;
  opponentRatingBefore: number | null;
}

export interface TournamentFact {
  finalRank: number | null;
  entrants: number;
}

export interface AchievementFacts {
  bets: BetFact[];
  duels: DuelFact[];
  tournaments: TournamentFact[];
  /** Most distinct people who tailed any single bet of this player's (open or settled) */
  maxTailers: number;
  /** Friends brought in through this player's group invites */
  referrals: number;
  /** All Rookie quests done (see progression.ts) */
  starterComplete: boolean;
}

export const emptyFacts = (): AchievementFacts => ({ bets: [], duels: [], tournaments: [], maxTailers: 0, referrals: 0, starterComplete: false });

const won = (b: BetFact) => b.status === "won";

type Check = (f: AchievementFacts) => boolean;

export const ACHIEVEMENT_CHECKS: Record<AchievementId, Check> = {
  first_win: (f) => f.bets.some(won),
  three_leg_club: (f) => f.bets.some((b) => won(b) && b.legs.length >= THREE_LEG_CLUB_LEGS),
  long_shot: (f) => f.bets.some((b) => won(b) && b.legs.length === 1 && b.legs[0]!.americanOdds >= LONG_SHOT_ODDS),
  calibrated: (f) => {
    const singles = f.bets.filter((b) => b.legs.length === 1 && (b.status === "won" || b.status === "lost"));
    if (singles.length < CALIBRATED_MIN_SINGLES) return false;
    const winRate = singles.filter(won).length / singles.length;
    const implied = singles.reduce((s, b) => s + b.legs[0]!.impliedProbNoVig, 0) / singles.length;
    return Math.abs(winRate - implied) <= CALIBRATED_TOLERANCE + 1e-9;
  },
  duelist: (f) => f.duels.some((d) => d.outcome === "won"),
  giant_slayer: (f) =>
    f.duels.some(
      (d) =>
        d.outcome === "won" &&
        d.ownRatingBefore !== null &&
        d.opponentRatingBefore !== null &&
        d.opponentRatingBefore - d.ownRatingBefore >= GIANT_RATING_GAP,
    ),
  podium: (f) => f.tournaments.some((t) => t.finalRank !== null && t.finalRank <= 3 && t.entrants >= PODIUM_MIN_ENTRANTS),
  two_sport: (f) => {
    const leaguesByWeek = new Map<string, Set<League>>();
    for (const b of f.bets) {
      if (!won(b) || !b.settledAt) continue;
      const week = weekBounds(b.settledAt).id;
      const set = leaguesByWeek.get(week) ?? new Set<League>();
      for (const l of b.legs) set.add(l.league);
      leaguesByWeek.set(week, set);
    }
    return [...leaguesByWeek.values()].some((s) => s.has("NBA") && s.has("NFL"));
  },
  contrarian: (f) => f.bets.some((b) => won(b) && b.tailMode === "fade"),
  tastemaker: (f) => f.maxTailers >= TASTEMAKER_TAILERS,
  prop_star: (f) => f.bets.some((b) => won(b) && b.legs.length >= PROP_STAR_LEGS && b.legs.every((l) => l.marketType === "player_prop")),
  recruiter: (f) => f.referrals >= 1,
  rookie: (f) => f.starterComplete,
};

/** Every achievement the facts currently satisfy (the caller grants the ones not yet held). */
export function evaluateAchievements(facts: AchievementFacts): AchievementId[] {
  return ACHIEVEMENTS.filter((a) => ACHIEVEMENT_CHECKS[a.id](facts)).map((a) => a.id);
}
