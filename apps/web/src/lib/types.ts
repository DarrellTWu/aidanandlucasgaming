import type { League, PlayerFlair } from "@alg/core";
import type { LbParams } from "./leaderboard-params";
import type { AchievementCategory, AchievementTier, ActivityKind, Market, ReactionKind, SportEvent } from "@alg/core";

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

/** A round robin: parent summary over its child parlays. */
export interface BetGroupView {
  id: string;
  placedAt: Date;
  selectionCount: number;
  legsPerParlay: number;
  stakePerBet: number;
  totalStake: number;
  /** Sum of payouts of settled and closed children */
  totalPayout: number;
  openCount: number;
  status: "open" | "settled";
  children: BetView[];
}

export interface FuturesSelectionView {
  id: string;
  team: string;
  americanOdds: number;
}

export interface FuturesMarketView {
  id: string;
  league: "NFL" | "NBA";
  title: string;
  closesAt: Date;
  endsAt: Date;
  selections: FuturesSelectionView[];
}

export interface ReactionSummaryView {
  counts: Record<ReactionKind, number>;
  mine: ReactionKind | null;
}

export interface BetView {
  id: string;
  placedAt: Date;
  stake: number;
  /** Combined decimal odds locked at placement */
  potentialPayout: number;
  /** "closed" = settled early via Close bet (ADR 0008) */
  status: "open" | "won" | "lost" | "push" | "void" | "closed";
  /** standard = single/parlay, sgp = same-game parlay, teaser, future (ADR 0008) */
  kind: "standard" | "sgp" | "teaser" | "future";
  /** Placed in play */
  isLive: boolean;
  /** Round robin group this parlay belongs to */
  groupId: string | null;
  /** Coins returned when settled (0 for a loss) */
  payout: number | null;
  legs: BetLegView[];
  /** Distinct people who tailed / faded this bet (shown only when someone did) */
  tailCounts?: { tailed: number; faded: number };
  /** Set when this bet copies or bets against another player's bet */
  tailedFrom?: { betId: string; mode: "tail" | "fade"; bettorName: string } | null;
  /** The viewer may tail / fade this bet right now (visible, unstarted, not theirs) */
  canTail?: boolean;
  reactions?: ReactionSummaryView;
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
  /** Avatar, frame, level and fandom badges (ADR 0011); filled in by the hub query */
  flair?: PlayerFlair;
  /** Set on a sport board (Profit / Month / NBA or NFL) when the player is prize-eligible there: that league is their main */
  sportPrize?: League;
}

export interface LeaderboardRow extends ScoreRow {
  balance: number;
  openStakes: number;
  /** Coins granted this season (start bankroll + daily allowances) */
  granted: number;
}

/** A row of the skill (Sharpness) board. */
export interface SkillRowView {
  userId: string;
  displayName: string;
  /** Sharpness: z-score of beating the market */
  z: number;
  /** 0-1 */
  hitRate: number;
  /** 0-1: the hit rate the market's prices implied */
  marketRate: number;
  /** graded legs */
  n: number;
  rank: number | null;
  flair?: PlayerFlair;
}

/** A row of the XP board (progression.md section 11). */
export interface XpRowView {
  userId: string;
  displayName: string;
  xp: number;
  rank: number;
  flair?: PlayerFlair;
}

interface LeaderboardCommon {
  /** e.g. "December 2026", "Dec 14 \u2013 Dec 20 (Mon\u2013Sun, ET)", "2026" */
  periodLabel: string;
  /** Minimum settled bets (profit) or graded legs (skill) to be ranked */
  minRequired: number;
}

export type LeaderboardView = LeaderboardCommon &
  (
    | { metric: "profit"; ranked: ScoreRow[]; unranked: ScoreRow[] }
    | { metric: "skill"; ranked: SkillRowView[]; unranked: SkillRowView[] }
    | { metric: "xp"; ranked: XpRowView[]; unranked: XpRowView[] }
  );

/** What the hub page needs around the board: who is looking, which groups they can scope to. */
export interface LeaderboardHubView {
  params: LbParams;
  viewerId: string | null;
  groups: { id: string; name: string }[];
  board: LeaderboardView;
  /** Set on the sport board (Profit / Month / NBA or NFL); null elsewhere */
  sport: { league: League; viewerMain: League | null } | null;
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
  viewerId: string;
  name: string;
  inviteCode: string;
  isOwner: boolean;
  ownerName: string;
  members: { userId: string; displayName: string; isOwner: boolean }[];
  /** This month's profit board among members */
  leaderboard: Extract<LeaderboardView, { metric: "profit" }>;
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
  userId: string;
  followers: number;
  following: number;
  /** Viewer follows this player (false when signed out or on your own profile) */
  isFollowing: boolean;
  achievements: AchievementView[];
  /** Pinned achievements (up to 3), in slot order, with rarity */
  showcase: AchievementView[];
  /** Own profile only: "Share my open picks with friends" setting */
  shareOpenPicks: boolean | null;
  /** Open picks this player shares with the viewer's groups (tail / fade offered) */
  sharedPicks: SharedPickView[];
  /** Seasons with a recap, newest first */
  recapSeasons: { id: string; label: string }[];
  /** Board finishes and competition wins, newest first within kind (season, week, tournament, bracket, league) */
  trophies: TrophyView[];
}

export interface TrophyView {
  key: string;
  kind: "season" | "week" | "tournament" | "bracket" | "league";
  /** "Season champion", "Season top 10", "Weekly top 10", "Tournament champion"... */
  title: string;
  /** Which season / week / event */
  detail: string;
  /** Ordinal rank for board finishes ("#3") */
  rank: number | null;
  href: string | null;
  tone: "champion" | "top10" | "top100" | "win";
}

export interface AchievementView {
  id: string;
  name: string;
  description: string;
  tier: AchievementTier;
  category: AchievementCategory;
  /** How to earn it (shown on locked badges) */
  hint: string;
  /** Set when the badge cannot be earned yet (e.g. streaks) */
  pending: string | null;
  /** XP the unlock pays */
  xp: number;
  earned: boolean;
  earnedAt: Date | null;
  /** Share of active players holding it, e.g. "12.4% of players"; filled in where rarity is shown */
  rarity?: string;
  /** Pinned to the player's profile showcase */
  pinned?: boolean;
}

export interface SharedPickView {
  bet: BetView;
  bettorName: string;
}

export interface FeedItemView {
  id: string;
  kind: ActivityKind;
  actorName: string;
  actorFlair?: PlayerFlair;
  /** Sentence continuing the actor's name, e.g. "won 1,250 coins on a 3-leg parlay" */
  headline: string;
  href: string | null;
  whenLabel: string;
  achievementId: string | null;
  reactions: ReactionSummaryView;
}

export interface FeedView {
  signedIn: boolean;
  items: FeedItemView[];
  /** Pass back as ?cursor= for the next page */
  nextCursor: string | null;
  /** Open picks group co-members chose to share (first page only) */
  sharedPicks: SharedPickView[];
  sharingEnabled: boolean;
}

export interface RecapView {
  displayName: string;
  seasonId: string;
  seasonLabel: string;
  profit: number | null;
  rank: number | null;
  rankedOf: number;
  record: { won: number; lost: number; push: number };
  biggestHit: { betId: string; profit: number; pickLabel: string } | null;
  bestSport: { league: string; profit: number } | null;
  duels: { won: number; lost: number; draw: number };
  achievements: AchievementView[];
  isCurrentSeason: boolean;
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
  status: "open" | "won" | "lost" | "push" | "void" | "closed";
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
  bettorId: string;
  isOwner: boolean;
  signedIn: boolean;
}
