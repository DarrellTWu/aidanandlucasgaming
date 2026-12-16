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
  tournaments: ContestSummaryView[];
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
  duel: { rating: number; tier: string; wins: number; losses: number; draws: number };
  tournamentFinishes: { contestId: string; name: string; finalRank: number | null; entrants: number }[];
}

// --- Contests (ADR 0005) ---

export type ContestStatusView = "pending" | "open" | "live" | "final" | "cancelled";

export interface ContestSummaryView {
  id: string;
  kind: "duel" | "tournament";
  name: string;
  status: ContestStatusView;
  /** "NBA", "All leagues" */
  leaguesLabel: string;
  /** "Tue 7:00 PM - Wed 6:00 AM ET" */
  windowLabel: string;
  /** "ends Sun 11:59 PM ET" */
  endsLabel: string;
  entrants: number;
  joined: boolean;
  /** System-scheduled flagship tournament */
  featured: boolean;
  groupName: string | null;
}

export interface ContestStandingView {
  userId: string;
  displayName: string;
  rank: number | null;
  /** balance + open stakes at cost */
  score: number;
  balance: number;
  openStakes: number;
  betCount: number;
  isSelf: boolean;
  ratingBefore: number | null;
  ratingAfter: number | null;
}

export interface ContestBetLegView {
  /** Hidden legs (event not started, viewer is not the bettor) carry no pick information at all. */
  hidden: boolean;
  eventLabel: string;
  pickLabel: string;
  marketLabel: string;
  americanOdds: number | null;
  result: "open" | "won" | "lost" | "push" | "void";
}

export interface ContestBetView {
  id: string;
  userId: string;
  displayName: string;
  isSelf: boolean;
  placedAt: Date;
  stake: number;
  status: "open" | "won" | "lost" | "push" | "void";
  payout: number | null;
  /** Hidden for other players' open bets until their events start */
  potentialPayout: number | null;
  legs: ContestBetLegView[];
}

export interface ContestPageView extends ContestSummaryView {
  bankroll: number;
  visibilityLabel: string;
  groupId: string | null;
  createdByName: string | null;
  invitedName: string | null;
  standings: ContestStandingView[];
  bets: ContestBetView[];
  /** Final duel result */
  result: { winnerName: string | null } | null;
  viewer: {
    signedIn: boolean;
    entered: boolean;
    canJoin: boolean;
    canAccept: boolean;
    canDecline: boolean;
    canBet: boolean;
  };
}

export interface ChallengeView {
  id: string;
  name: string;
  challengerName: string;
  challengerRating: number;
  challengerTier: string;
  windowLabel: string;
  leaguesLabel: string;
  /** "invite" challenges name an opponent; "open" ones can be accepted by anyone */
  openChallenge: boolean;
  invitedName: string | null;
}

export interface DuelCardView {
  id: string;
  name: string;
  status: ContestStatusView;
  windowLabel: string;
  endsLabel: string;
  leaguesLabel: string;
  me: { displayName: string; score: number };
  opponent: { displayName: string; score: number } | null;
  /** final duels: "Won" | "Lost" | "Draw" */
  outcome: "Won" | "Lost" | "Draw" | null;
  ratingChange: number | null;
}

export interface DuelsHubView {
  rating: number;
  tier: string;
  record: { wins: number; losses: number; draws: number };
  active: DuelCardView[];
  incoming: ChallengeView[];
  /** Challenges I sent that nobody has accepted yet */
  waiting: ChallengeView[];
  open: ChallengeView[];
  recent: DuelCardView[];
}

export interface TournamentLobbyView {
  featured: ContestSummaryView[];
  group: ContestSummaryView[];
  mine: ContestSummaryView[];
  signedIn: boolean;
}

/** A wallet the bet slip can bet from. The season wallet is implicit (id "season"). */
export interface SlipWalletOption {
  id: string;
  label: string;
  balance: number;
  /** null = every league */
  leagues: ("NFL" | "NBA")[] | null;
  startsAtMs: number;
  endsAtMs: number;
}

export interface SharedBetView {
  bet: BetView;
  bettorName: string;
  isOwner: boolean;
}
