// Achievements: data-driven definitions plus pure evaluators over a player's facts. Skill, variety and
// milestone based; no volume grinds (docs/PRINCIPLES.md). Granting is the caller's job (idempotent via
// unique(userId, achievementId)); each unlock pays XP by tier (never coins). See docs/game-design/progression.md section 7.
import { weekBounds } from "./season";
import {
  ACHIEVEMENT_XP,
  BIG_SCORE_PROFIT,
  CALIBRATED_MIN_SINGLES,
  CALIBRATED_TOLERANCE,
  DOG_POUND_LEGS,
  DUEL_MASTER_WINS,
  DUEL_REGULAR_WINS,
  FIVE_LEG_CLUB_LEGS,
  GIANT_RATING_GAP,
  HOT_HAND_WINS,
  HYPE_SQUAD_REACTIONS,
  INFLUENCER_FOLLOWERS,
  LEVEL_MILESTONES,
  LONG_SHOT_ODDS,
  MOONSHOT_ODDS,
  PODIUM_MIN_ENTRANTS,
  PROP_STAR_LEGS,
  STREAK_MILESTONES,
  TALENT_SCOUT_REFERRALS,
  TASTEMAKER_TAILERS,
  THREE_LEG_CLUB_LEGS,
} from "./tuning";
import type { BetKind, League, LegResult, MarketType } from "./types";
import type { TailMode } from "./social";

export type AchievementTier = "bronze" | "silver" | "gold" | "platinum" | "diamond";
export const ACHIEVEMENT_TIERS: readonly AchievementTier[] = ["bronze", "silver", "gold", "platinum", "diamond"];

export type AchievementCategory = "Betting" | "Competition" | "Social" | "Mastery" | "Milestones";
export const ACHIEVEMENT_CATEGORIES: readonly AchievementCategory[] = ["Betting", "Competition", "Social", "Mastery", "Milestones"];

export interface AchievementDef {
  id: string;
  name: string;
  description: string;
  tier: AchievementTier;
  category: AchievementCategory;
  /** Short "how to earn it" hint for the locked state. */
  hint?: string;
  /** Cannot be earned yet (needs data that does not exist). Shown, never granted. */
  pending?: string;
}

/** XP an achievement pays when it unlocks. */
export const achievementXp = (tier: AchievementTier): number => ACHIEVEMENT_XP[tier];

const lvl = (n: number) => `Reach level ${n}.`;

export const ACHIEVEMENTS = [
  // --- Betting
  { id: "first_win", name: "First Win", description: "Win a bet.", tier: "bronze", category: "Betting" },
  { id: "three_leg_club", name: "Three-Leg Club", description: `Hit a parlay with ${THREE_LEG_CLUB_LEGS} or more legs.`, tier: "silver", category: "Betting" },
  { id: "long_shot", name: "Long Shot", description: `Win a single bet at +${LONG_SHOT_ODDS} or longer.`, tier: "silver", category: "Betting" },
  { id: "sgp_hit", name: "Same-Game Hit", description: "Win a same-game parlay.", tier: "silver", category: "Betting" },
  { id: "teaser_sweep", name: "Teaser Sweep", description: "Win a teaser.", tier: "silver", category: "Betting" },
  { id: "round_robin_hit", name: "Robin's Nest", description: "Win at least one parlay inside a round robin.", tier: "silver", category: "Betting" },
  { id: "live_win", name: "Right Now", description: "Win a bet you placed live, in play.", tier: "bronze", category: "Betting" },
  { id: "five_leg_club", name: "Five-Leg Club", description: `Hit a parlay with ${FIVE_LEG_CLUB_LEGS} or more legs.`, tier: "gold", category: "Betting" },
  { id: "futures_hit", name: "Called It", description: "Win a futures bet.", tier: "gold", category: "Betting" },
  { id: "big_score", name: "Big Score", description: `Profit ${BIG_SCORE_PROFIT.toLocaleString("en-US")} coins or more on one winning bet.`, tier: "gold", category: "Betting" },
  { id: "hot_hand", name: "Hot Hand", description: `Win ${HOT_HAND_WINS} bets in a row.`, tier: "gold", category: "Betting" },
  { id: "moonshot", name: "Moonshot", description: `Win a single bet at +${MOONSHOT_ODDS} or longer.`, tier: "platinum", category: "Betting" },
  // --- Competition
  { id: "duelist", name: "Duelist", description: "Win your first duel.", tier: "bronze", category: "Competition" },
  { id: "duel_regular", name: "Duel Regular", description: `Win ${DUEL_REGULAR_WINS} duels.`, tier: "silver", category: "Competition" },
  { id: "giant_slayer", name: "Giant Slayer", description: `Beat a duel opponent rated ${GIANT_RATING_GAP} or more above you.`, tier: "gold", category: "Competition" },
  { id: "duel_master", name: "Duel Master", description: `Win ${DUEL_MASTER_WINS} duels.`, tier: "platinum", category: "Competition" },
  { id: "podium", name: "Podium", description: `Finish top 3 in a tournament of ${PODIUM_MIN_ENTRANTS} or more players.`, tier: "silver", category: "Competition" },
  { id: "tournament_win", name: "Tournament Champion", description: `Win a tournament of ${PODIUM_MIN_ENTRANTS} or more players.`, tier: "gold", category: "Competition" },
  { id: "bracket_champion", name: "Bracket Champion", description: "Win a knockout bracket.", tier: "gold", category: "Competition" },
  { id: "league_champion", name: "League Champion", description: "Win a group league.", tier: "gold", category: "Competition" },
  { id: "survivor_win", name: "Last One Standing", description: "Win a survivor pool.", tier: "gold", category: "Competition" },
  { id: "weekly_top10", name: "Weekly Top 10", description: "Finish in the top 10 of a weekly coin board.", tier: "silver", category: "Competition" },
  { id: "season_top100", name: "Season Top 100", description: "Finish a season in the top 100 of the coin board.", tier: "gold", category: "Competition" },
  { id: "season_top10", name: "Season Top 10", description: "Finish a season in the top 10 of the coin board.", tier: "platinum", category: "Competition" },
  { id: "season_champion", name: "Season Champion", description: "Finish a season at #1 on the coin board.", tier: "diamond", category: "Competition" },
  // --- Social
  { id: "recruiter", name: "Recruiter", description: "Bring a friend in through your group invite. Recognition only.", tier: "bronze", category: "Social" },
  { id: "founder", name: "Founder", description: "Start a group.", tier: "bronze", category: "Social" },
  { id: "hype_squad", name: "Hype Squad", description: `React to ${HYPE_SQUAD_REACTIONS} different bets or moments.`, tier: "bronze", category: "Social" },
  { id: "contrarian", name: "Contrarian", description: "Win a bet you made by fading someone else.", tier: "silver", category: "Social" },
  { id: "talent_scout", name: "Talent Scout", description: `Bring ${TALENT_SCOUT_REFERRALS} friends in through your group invites.`, tier: "silver", category: "Social" },
  { id: "influencer", name: "Influencer", description: `Get ${INFLUENCER_FOLLOWERS} followers.`, tier: "silver", category: "Social" },
  { id: "tastemaker", name: "Tastemaker", description: `Get ${TASTEMAKER_TAILERS} different people to tail one of your bets.`, tier: "gold", category: "Social" },
  // --- Mastery
  { id: "two_sport", name: "Two-Sport", description: "Win bets in both the NBA and the NFL in the same week.", tier: "silver", category: "Mastery" },
  { id: "prop_star", name: "Prop Star", description: `Hit a parlay of ${PROP_STAR_LEGS} or more player props.`, tier: "gold", category: "Mastery" },
  {
    id: "calibrated",
    name: "Calibrated",
    description: `Over ${CALIBRATED_MIN_SINGLES}+ settled singles, win about as often as the market said you would (within ${Math.round(CALIBRATED_TOLERANCE * 100)}%).`,
    tier: "gold",
    category: "Mastery",
  },
  { id: "dog_pound", name: "Dog Pound", description: `Hit a parlay of ${DOG_POUND_LEGS} or more legs where every leg was plus-money.`, tier: "gold", category: "Mastery" },
  { id: "full_menu", name: "Full Menu", description: "Settle a standard bet, a same-game parlay, a teaser and a futures bet.", tier: "gold", category: "Mastery" },
  // --- Milestones
  { id: "rookie", name: "Rookie", description: "Finish the Rookie quests: pick your teams, learn odds, place a bet, build a parlay, check your rank, enter a competition, join a group. Recognition only.", tier: "bronze", category: "Milestones" },
  { id: "level_10", name: "Level 10", description: lvl(LEVEL_MILESTONES[0]!), tier: "silver", category: "Milestones" },
  { id: "level_25", name: "Level 25", description: lvl(LEVEL_MILESTONES[1]!), tier: "gold", category: "Milestones" },
  { id: "level_50", name: "Level 50", description: lvl(LEVEL_MILESTONES[2]!), tier: "diamond", category: "Milestones" },
  { id: "streak_7", name: "Week Streak", description: `Keep a ${STREAK_MILESTONES[0]}-day play streak.`, tier: "silver", category: "Milestones", pending: "Streaks are not live yet." },
  { id: "streak_30", name: "Month Streak", description: `Keep a ${STREAK_MILESTONES[1]}-day play streak.`, tier: "gold", category: "Milestones", pending: "Streaks are not live yet." },
] as const satisfies readonly AchievementDef[];

export type AchievementId = (typeof ACHIEVEMENTS)[number]["id"];

const BY_ID = new Map<string, AchievementDef>(ACHIEVEMENTS.map((a) => [a.id, a]));
export const achievementById = (id: string): AchievementDef | undefined => BY_ID.get(id);

/** Locked-state how-to hint: the description is already written as an instruction. */
export const achievementHint = (a: AchievementDef): string => a.pending ?? a.hint ?? a.description;

/** Tier ordering, for "best pinned" and sorting (diamond highest). */
export const tierRank = (t: AchievementTier): number => ACHIEVEMENT_TIERS.indexOf(t);

/** Percent (one decimal) of `active` players who hold an achievement; null when nobody is active. Holders are clamped to `active`. */
export function rarityPercent(holders: number, active: number): number | null {
  if (active <= 0) return null;
  return Math.round((Math.min(holders, active) / active) * 1000) / 10;
}

/** Display label: "12.4% of players", "<0.1%" for a nonzero share that rounds to zero. */
export function rarityLabel(holders: number, active: number): string {
  const p = rarityPercent(holders, active);
  if (p === null) return "No data yet";
  if (p === 0 && holders > 0) return "<0.1% of players";
  return `${p}% of players`;
}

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
  /** standard when omitted */
  kind?: BetKind;
  /** Placed in play */
  isLive?: boolean;
  /** One parlay of a round robin */
  roundRobin?: boolean;
  /** payout minus stake of a settled bet, when known */
  profit?: number | null;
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
  /** Settled futures bets (they have no legs, so they are not in `bets`) */
  futuresSettled: number;
  futuresWon: number;
  groupsFounded: number;
  followers: number;
  reactionsGiven: number;
  bracketTitles: number;
  leagueTitles: number;
  survivorWins: number;
  /** Weekly coin boards finished in the top 10 (from the XP ledger's board finishes) */
  weeklyTop10: number;
  /** Best season coin-board rank ever finished (1 = champion), null when none */
  bestSeasonRank: number | null;
  /** Current XP level */
  level: number;
  /** Longest play streak; 0 until streak data exists */
  bestStreak: number;
}

export const emptyFacts = (): AchievementFacts => ({
  bets: [],
  duels: [],
  tournaments: [],
  maxTailers: 0,
  referrals: 0,
  starterComplete: false,
  futuresSettled: 0,
  futuresWon: 0,
  groupsFounded: 0,
  followers: 0,
  reactionsGiven: 0,
  bracketTitles: 0,
  leagueTitles: 0,
  survivorWins: 0,
  weeklyTop10: 0,
  bestSeasonRank: null,
  level: 1,
  bestStreak: 0,
});

const won = (b: BetFact) => b.status === "won";
const kindOf = (b: BetFact): BetKind => b.kind ?? "standard";

/** Longest run of consecutive wins in settlement order; pushes and voids neither extend nor break a run. */
export function longestWinRun(bets: BetFact[]): number {
  const ordered = bets
    .filter((b) => b.settledAt && (b.status === "won" || b.status === "lost"))
    .sort((a, b) => a.settledAt!.getTime() - b.settledAt!.getTime());
  let best = 0;
  let run = 0;
  for (const b of ordered) {
    run = won(b) ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return best;
}

const duelWins = (f: AchievementFacts) => f.duels.filter((d) => d.outcome === "won").length;
const BIG_KINDS: BetKind[] = ["standard", "sgp", "teaser"];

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
  sgp_hit: (f) => f.bets.some((b) => won(b) && kindOf(b) === "sgp"),
  teaser_sweep: (f) => f.bets.some((b) => won(b) && kindOf(b) === "teaser"),
  round_robin_hit: (f) => f.bets.some((b) => won(b) && b.roundRobin === true),
  live_win: (f) => f.bets.some((b) => won(b) && b.isLive === true),
  five_leg_club: (f) => f.bets.some((b) => won(b) && b.legs.length >= FIVE_LEG_CLUB_LEGS),
  futures_hit: (f) => f.futuresWon >= 1,
  big_score: (f) => f.bets.some((b) => won(b) && (b.profit ?? 0) >= BIG_SCORE_PROFIT),
  hot_hand: (f) => longestWinRun(f.bets) >= HOT_HAND_WINS,
  moonshot: (f) => f.bets.some((b) => won(b) && b.legs.length === 1 && b.legs[0]!.americanOdds >= MOONSHOT_ODDS),
  duel_regular: (f) => duelWins(f) >= DUEL_REGULAR_WINS,
  duel_master: (f) => duelWins(f) >= DUEL_MASTER_WINS,
  tournament_win: (f) => f.tournaments.some((t) => t.finalRank === 1 && t.entrants >= PODIUM_MIN_ENTRANTS),
  bracket_champion: (f) => f.bracketTitles >= 1,
  league_champion: (f) => f.leagueTitles >= 1,
  survivor_win: (f) => f.survivorWins >= 1,
  weekly_top10: (f) => f.weeklyTop10 >= 1,
  season_top100: (f) => f.bestSeasonRank !== null && f.bestSeasonRank <= 100,
  season_top10: (f) => f.bestSeasonRank !== null && f.bestSeasonRank <= 10,
  season_champion: (f) => f.bestSeasonRank === 1,
  founder: (f) => f.groupsFounded >= 1,
  hype_squad: (f) => f.reactionsGiven >= HYPE_SQUAD_REACTIONS,
  talent_scout: (f) => f.referrals >= TALENT_SCOUT_REFERRALS,
  influencer: (f) => f.followers >= INFLUENCER_FOLLOWERS,
  dog_pound: (f) => f.bets.some((b) => won(b) && b.legs.length >= DOG_POUND_LEGS && b.legs.every((l) => l.americanOdds > 0)),
  full_menu: (f) => BIG_KINDS.every((k) => f.bets.some((b) => kindOf(b) === k && (b.status === "won" || b.status === "lost"))) && f.futuresSettled >= 1,
  level_10: (f) => f.level >= LEVEL_MILESTONES[0]!,
  level_25: (f) => f.level >= LEVEL_MILESTONES[1]!,
  level_50: (f) => f.level >= LEVEL_MILESTONES[2]!,
  streak_7: (f) => f.bestStreak >= STREAK_MILESTONES[0]!,
  streak_30: (f) => f.bestStreak >= STREAK_MILESTONES[1]!,
};

/** Every achievement the facts currently satisfy (the caller grants the ones not yet held). */
export function evaluateAchievements(facts: AchievementFacts): AchievementId[] {
  return ACHIEVEMENTS.filter((a) => ACHIEVEMENT_CHECKS[a.id](facts)).map((a) => a.id);
}
