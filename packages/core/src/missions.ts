// Daily missions (docs/game-design/progression.md section 6). Pure: the pool, deterministic drawing and progress.
// The db layer stores held missions and computes MissionFacts from existing data since a mission was dealt.
import { MISSION_MAIN_LEAGUE_PROB, MISSION_SPORT_WEIGHT, MISSION_UNDERDOG_MIN_AMERICAN } from "./tuning";
import type { League } from "./types";

export type MissionCategory = "variety" | "competition" | "social" | "volume";

/** Everything mission progress reads, counted from the instant a mission was dealt. */
export interface MissionFacts {
  /** bets placed (a round robin counts once) */
  bets: number;
  /** placed with 2+ legs */
  parlays: number;
  /** same-game parlays placed */
  sgps: number;
  /** placed with at least one spread leg */
  spreadBets: number;
  /** distinct leagues bet on */
  leaguesBet: number;
  betsByLeague: Record<League, number>;
  /** bets that settled won */
  wins: number;
  winsByLeague: Record<League, number>;
  /** won bets with a player prop leg */
  propWins: number;
  /** won bets paying at least MISSION_UNDERDOG_MIN_AMERICAN */
  underdogWins: number;
  /** bets settled (won, lost or push) */
  settled: number;
  duelWins: number;
  tournamentEntries: number;
  poolPicks: number;
  /** reactions given to followed players' bets or feed items */
  friendReactions: number;
  follows: number;
  tails: number;
}

export const emptyMissionFacts = (): MissionFacts => ({
  bets: 0,
  parlays: 0,
  sgps: 0,
  spreadBets: 0,
  leaguesBet: 0,
  betsByLeague: { NFL: 0, NBA: 0 },
  wins: 0,
  winsByLeague: { NFL: 0, NBA: 0 },
  propWins: 0,
  underdogWins: 0,
  settled: 0,
  duelWins: 0,
  tournamentEntries: 0,
  poolPicks: 0,
  friendReactions: 0,
  follows: 0,
  tails: 0,
});

/** A winning bet's total return divided by its stake reaches this at +MISSION_UNDERDOG_MIN_AMERICAN. */
export const UNDERDOG_MIN_RETURN_RATIO = 1 + MISSION_UNDERDOG_MIN_AMERICAN / 100;

export interface MissionTemplate {
  id: string;
  category: MissionCategory;
  title: (league: League | null) => string;
  hint: string;
  target: number;
  /** Sport missions carry a league (the player's main most of the time) */
  sport?: boolean;
  /** Relative draw weight */
  weight: number;
  progress: (f: MissionFacts, league: League | null) => number;
  /** Where to go to do it */
  href: string;
}

const L = (l: League | null) => l ?? "NBA";

export const MISSION_TEMPLATES: readonly MissionTemplate[] = [
  { id: "prop_win", category: "variety", title: () => "Win a player prop", hint: "A prop leg in a bet that wins", target: 1, weight: 1, progress: (f) => f.propWins, href: "/" },
  { id: "both_leagues", category: "variety", title: () => "Bet both leagues", hint: "One NFL bet and one NBA bet", target: 2, weight: 1, progress: (f) => f.leaguesBet, href: "/" },
  { id: "sgp_one", category: "variety", title: () => "Place a same-game parlay", hint: "Stack picks from one game", target: 1, weight: 1, progress: (f) => f.sgps, href: "/" },
  { id: "underdog_hit", category: "variety", title: () => `Hit an underdog at +${MISSION_UNDERDOG_MIN_AMERICAN} or longer`, hint: `A winning bet that pays +${MISSION_UNDERDOG_MIN_AMERICAN} or better`, target: 1, weight: 1, progress: (f) => f.underdogWins, href: "/" },
  { id: "spread_bet", category: "variety", title: () => "Bet a point spread", hint: "Cover the spread", target: 1, weight: 1, progress: (f) => f.spreadBets, href: "/" },
  { id: "wins_two", category: "variety", title: () => "Win 2 bets", hint: "Any two winning bets", target: 2, weight: 1, progress: (f) => f.wins, href: "/" },
  { id: "sport_bets", category: "variety", sport: true, title: (l) => `Place 3 ${L(l)} bets`, hint: "Your main sport counts double XP elsewhere", target: 3, weight: 1, progress: (f, l) => f.betsByLeague[L(l)], href: "/" },
  { id: "sport_win", category: "variety", sport: true, title: (l) => `Win a ${L(l)} bet`, hint: "Any winning bet on that league", target: 1, weight: 1, progress: (f, l) => f.winsByLeague[L(l)], href: "/" },
  { id: "duel_win", category: "competition", title: () => "Win a duel", hint: "Challenge a friend or take an open duel", target: 1, weight: 1, progress: (f) => f.duelWins, href: "/contests/duels" },
  { id: "tournament_enter", category: "competition", title: () => "Enter a tournament", hint: "Join any open tournament", target: 1, weight: 1, progress: (f) => f.tournamentEntries, href: "/contests" },
  { id: "pool_picks", category: "competition", title: () => "Make 3 pool picks", hint: "Survivor, pick'em or props pools", target: 3, weight: 1, progress: (f) => f.poolPicks, href: "/pools" },
  { id: "react_friends", category: "social", title: () => "React to 3 friends' bets", hint: "Tap a reaction on bets from players you follow", target: 3, weight: 1, progress: (f) => f.friendReactions, href: "/feed" },
  { id: "follow_player", category: "social", title: () => "Follow a player", hint: "Find one on a leaderboard", target: 1, weight: 1, progress: (f) => f.follows, href: "/leaderboard" },
  { id: "tail_bet", category: "social", title: () => "Tail or fade a friend's bet", hint: "Copy it, or bet the other side", target: 1, weight: 1, progress: (f) => f.tails, href: "/feed" },
  { id: "parlays_three", category: "volume", title: () => "Place 3 parlays", hint: "Two or more legs each", target: 3, weight: 1, progress: (f) => f.parlays, href: "/" },
  { id: "settle_five", category: "volume", title: () => "Settle 5 bets", hint: "Win, lose or push: they just have to finish", target: 5, weight: 1, progress: (f) => f.settled, href: "/bets" },
  { id: "bets_three", category: "volume", title: () => "Place 3 bets", hint: "Any bets, any league", target: 3, weight: 1, progress: (f) => f.bets, href: "/" },
];

export const missionTemplate = (id: string): MissionTemplate | undefined => MISSION_TEMPLATES.find((t) => t.id === id);

export interface MissionKey {
  templateId: string;
  league: League | null;
}

export interface MissionView extends MissionKey {
  title: string;
  hint: string;
  category: MissionCategory;
  target: number;
  progress: number;
  done: boolean;
  href: string;
}

/** Display model for a mission with its facts so far. Unknown template ids (older or newer deploys) return null. */
export function missionView(key: MissionKey, facts: MissionFacts): MissionView | null {
  const t = missionTemplate(key.templateId);
  if (!t) return null;
  const progress = Math.min(t.target, Math.max(0, Math.floor(t.progress(facts, key.league))));
  return { ...key, title: t.title(key.league), hint: t.hint, category: t.category, target: t.target, progress, done: progress >= t.target, href: t.href };
}

// --- Deterministic drawing --------------------------------------------------------------------

/** FNV-1a 32-bit hash of a string. */
function hashSeed(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** mulberry32: a small seeded generator returning [0, 1). */
export function seededRandom(seed: string): () => number {
  let a = hashSeed(seed);
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Draws one mission. Deterministic for a given seed and inputs. Missions already `exclude`d (held ones, the
 * one being rerolled) are not drawn again. Sport missions get extra weight when the player has a main sport
 * and use it MISSION_MAIN_LEAGUE_PROB of the time.
 */
export function drawMission(seed: string, main: League | null, exclude: readonly MissionKey[] = []): MissionKey {
  const rand = seededRandom(seed);
  const leagues: League[] = ["NBA", "NFL"];
  const pickLeague = (): League => (main && rand() < MISSION_MAIN_LEAGUE_PROB ? main : leagues[Math.floor(rand() * leagues.length)]!);
  // The league roll comes first for every template so the stream stays aligned whichever template is drawn.
  const league = pickLeague();
  const all = MISSION_TEMPLATES.map((t) => ({ t, key: { templateId: t.id, league: t.sport ? league : null } as MissionKey }));
  const fresh = all.filter((c) => !exclude.some((e) => e.templateId === c.t.id));
  const usable = fresh.length > 0 ? fresh : all;
  const weights = usable.map((c) => c.t.weight * (c.t.sport && main ? MISSION_SPORT_WEIGHT : 1));
  const total = weights.reduce((s, w) => s + w, 0);
  let r = rand() * total;
  for (let i = 0; i < usable.length; i++) {
    r -= weights[i]!;
    if (r < 0) return usable[i]!.key;
  }
  return usable[usable.length - 1]!.key;
}
