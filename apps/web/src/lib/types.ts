import type { Market, SportEvent } from "@alg/core";

export interface BoardGame {
  event: SportEvent;
  markets: Market[];
}

export interface BoardDay {
  dateLabel: string;
  games: BoardGame[];
}

export interface BoardLeague {
  league: SportEvent["league"];
  days: BoardDay[];
}

export interface BetLegView {
  eventLabel: string;
  pickLabel: string; // e.g. "Celtics -3.5"
  marketLabel: string; // e.g. "Spread"
  americanOdds: number;
  result: "open" | "won" | "lost" | "push" | "void";
}

export interface BetView {
  id: string;
  placedAt: Date;
  stake: number;
  /** Combined decimal odds locked at placement */
  potentialPayout: number;
  status: "open" | "won" | "lost" | "push" | "void";
  /** Coins returned when settled (0 for a loss) */
  payout: number | null;
  legs: BetLegView[];
}

export interface LeaderboardRow {
  userId: string;
  displayName: string;
  balance: number;
  openStakes: number;
  /** Coins granted this season (start bankroll + daily allowances) */
  granted: number;
  /** balance + openStakes - granted */
  profit: number;
  settledBets: number;
  /** Competition rank (ties share a rank); null when unranked */
  rank: number | null;
}

export interface LeaderboardView {
  seasonLabel: string;
  ranked: LeaderboardRow[];
  unranked: LeaderboardRow[];
  minSettledBets: number;
}

export interface WalletView {
  balance: number;
  seasonLabel: string;
}
