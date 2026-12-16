// Shared domain contract. Other packages import these types; change with care.
// All coin amounts are integers. Odds are American (e.g. -110, +150).

export type Sport = "americanfootball" | "basketball";
export type League = "NFL" | "NBA";

export type EventStatus = "scheduled" | "live" | "final" | "cancelled";

export interface SportEvent {
  id: string;
  league: League;
  homeTeam: string;
  awayTeam: string;
  startsAt: Date;
  status: EventStatus;
  homeScore: number | null; // set when final
  awayScore: number | null;
}

export type MarketType = "moneyline" | "spread" | "total";

/** home/away for moneyline & spread; over/under for total */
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
  /** suspended markets cannot be bet */
  status: "open" | "suspended" | "settled";
}

/** A leg as locked at placement time. */
export interface BetLegInput {
  selectionId: string;
  eventId: string;
  marketType: MarketType;
  side: SelectionSide;
  americanOdds: number;
  line: number | null;
}

export type LegResult = "won" | "lost" | "push" | "void";
export type BetStatus = "open" | "won" | "lost" | "push" | "void";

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
