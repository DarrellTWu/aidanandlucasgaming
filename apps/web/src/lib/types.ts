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

/** What every board table needs. Season rows add the balance breakdown below. */
export interface ScoreRow {
  userId: string;
  displayName: string;
  /** Season board: balance + openStakes - granted. Weekly / league boards: realized profit (payouts - stakes). */
  profit: number;
  settledBets: number;
  /** Competition rank (ties share a rank); null when unranked */
  rank: number | null;
}

export interface LeaderboardRow extends ScoreRow {
  balance: number;
  openStakes: number;
  /** Coins granted this season (start bankroll + daily allowances) */
  granted: number;
}

export type LeaderboardPeriod = "season" | "week";
export type LeaderboardLeague = "all" | "NBA" | "NFL";

export interface LeaderboardView {
  seasonLabel: string;
  period: LeaderboardPeriod;
  league: LeaderboardLeague;
  /** e.g. "Dec 14 – Dec 20" for the weekly board; null for the season board */
  weekLabel: string | null;
  ranked: ScoreRow[];
  unranked: ScoreRow[];
  minSettledBets: number;
}

export interface WalletView {
  balance: number;
  seasonLabel: string;
}

export interface GroupSummaryView {
  id: string;
  name: string;
  memberCount: number;
}

export interface GroupPageView {
  id: string;
  name: string;
  inviteCode: string;
  isOwner: boolean;
  ownerName: string;
  members: { userId: string; displayName: string; isOwner: boolean }[];
  leaderboard: LeaderboardView;
}

export interface JoinPreview {
  groupId: string;
  name: string;
  inviteCode: string;
  memberCount: number;
  ownerName: string;
  signedIn: boolean;
  alreadyMember: boolean;
}

export interface ProfileView {
  displayName: string;
  isSelf: boolean;
  seasonLabel: string;
  /** null when the player has no wallet this season yet */
  profit: number | null;
  rank: number | null;
  seasonSettledBets: number;
  /** All-time settled record */
  record: { won: number; lost: number; push: number };
  recent: BetView[];
  commonGroups: { id: string; name: string }[];
  /** Only populated on your own profile */
  friendsBroughtIn: number | null;
  signedIn: boolean;
}

export interface SharedBetView {
  bet: BetView;
  bettorName: string;
  isOwner: boolean;
}
