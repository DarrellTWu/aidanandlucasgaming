// Shared domain contract. Other packages import these types; change with care.
// All coin amounts are integers. Odds are American (e.g. -110, +150).

export type Sport = "americanfootball" | "basketball";
export type League = "NFL" | "NBA";

export type EventStatus = "scheduled" | "live" | "final" | "cancelled";

/** Player stat categories a prop can be written on. See docs/adr/0004-player-props.md. */
export type PropType = "points" | "pass_yds" | "rush_yds";

/** A player's final numbers for an event. A stat is absent when it is not tracked for that player. */
export interface PlayerStatLine {
  playerName: string;
  team: "home" | "away";
  stats: Partial<Record<PropType, number>>;
}

/** In-play state of a live event (derived from the provider at request time, never stored). */
export interface LiveState {
  homeScore: number;
  awayScore: number;
  /** fraction of the game played, in [0, 1) while live */
  elapsed: number;
  /** e.g. "Q3" / "H2" style label */
  period: string;
  /** game clock remaining in the period, "mm:ss" */
  clock: string;
}

export interface SportEvent {
  id: string;
  league: League;
  homeTeam: string;
  awayTeam: string;
  startsAt: Date;
  status: EventStatus;
  homeScore: number | null; // set when final
  awayScore: number | null;
  /**
   * Final player stats, present only once the provider can supply them for a final event.
   * `undefined`/`null` means "not available (yet)"; a final event whose list lacks a prop's player
   * means that player did not play.
   */
  playerStats?: PlayerStatLine[] | null;
  /** Present only while the event is live (docs/adr/0008-advanced-bet-types.md). */
  live?: LiveState | null;
}

export type MarketType = "moneyline" | "spread" | "total" | "player_prop";

/** home/away for moneyline & spread; over/under for total and player props */
export type SelectionSide = "home" | "away" | "over" | "under";

export interface Selection {
  id: string;
  marketId: string;
  side: SelectionSide;
  americanOdds: number; // never in (-100, 100)
  /** spread: points applied to this side (e.g. -3.5 for home fav). total: the total (e.g. 47.5). moneyline: null */
  line: number | null;
}

export interface Market {
  id: string;
  eventId: string;
  type: MarketType;
  selections: Selection[];
  /** player_prop markets only: which stat and which player (one market per player per stat) */
  propType?: PropType | null;
  playerName?: string | null;
  /** suspended markets cannot be bet */
  status: "open" | "suspended" | "settled";
  /** In-play market: priced from the live score and clock; bets on it are re-priced server-side (ADR 0008). */
  live?: boolean;
  /** player_prop markets only: which side the player is on (needed for same-game-parlay correlation) */
  playerTeam?: "home" | "away" | null;
}

/** A leg as locked at placement time. */
export interface BetLegInput {
  selectionId: string;
  eventId: string;
  marketType: MarketType;
  side: SelectionSide;
  americanOdds: number;
  line: number | null;
  /** player_prop legs only */
  propType?: PropType | null;
  playerName?: string | null;
}

export type LegResult = "won" | "lost" | "push" | "void";
/** `closed` = settled early by the player at a fair value minus a margin ("Close bet", ADR 0008). */
export type BetStatus = "open" | "won" | "lost" | "push" | "void" | "closed";
/**
 * standard = single or parlay; sgp = same-game parlay; teaser = moved lines, fixed payout table;
 * future = futures market bet (no legs). Round robins are groups of `standard` parlays.
 */
export type BetKind = "standard" | "sgp" | "teaser" | "future";

export interface FinalScore {
  homeScore: number;
  awayScore: number;
}

// --- Economy constants (see docs/adr/0002-bankroll-and-ranking.md) ---
/** Coins every player holds on the first day of a season. */
export const SEASON_START_BANKROLL = 10_000;
/** Fixed coins granted to every player for each subsequent calendar day of the season. */
export const DAILY_ALLOWANCE = 1_000;
/** Days and seasons are cut at midnight in this timezone. */
export const BOOK_TIMEZONE = "America/New_York";
export const MIN_STAKE = 10;
export const MAX_PARLAY_LEGS = 10;
export const LEADERBOARD_MIN_SETTLED_BETS = 10;
/** A weekly board needs fewer settled bets than a season board (ADR 0002, weekly addendum). */
export const WEEKLY_MIN_SETTLED_BETS = 5;
