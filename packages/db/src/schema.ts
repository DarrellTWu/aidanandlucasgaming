import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { CONTEST_BANKROLL, ELO_START } from "@alg/core";
import type { ActivityKind, BetKind, League, MarketType, PlayerStatLine, PropType, ReactionKind, ReactionTarget, SelectionSide } from "@alg/core";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const uuid = () => randomUUID();

// ---------------------------------------------------------------------------
// Better Auth core tables (+ our extra user columns)
// ---------------------------------------------------------------------------

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
  // extra columns
  displayName: text("display_name").notNull().unique(),
  ageAttestedAt: ts("age_attested_at"),
  /** Group owner whose invite link brought this user in (recognition only, never a reward). */
  referredByUserId: text("referred_by_user_id").references((): AnyPgColumn => user.id, { onDelete: "set null" }),
  /** The group invite code used at sign-up, if any. */
  signupInviteCode: text("signup_invite_code"),
  /** Opt-in: group co-members may see (and tail / fade) this user's open season bets. Default off. */
  shareOpenPicks: boolean("share_open_picks").notNull().default(false),
});

export const session = pgTable("session", {
  id: text("id").primaryKey(),
  expiresAt: ts("expires_at").notNull(),
  token: text("token").notNull().unique(),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
});

export const account = pgTable("account", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: ts("access_token_expires_at"),
  refreshTokenExpiresAt: ts("refresh_token_expires_at"),
  scope: text("scope"),
  password: text("password"),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: ts("expires_at").notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

// ---------------------------------------------------------------------------
// Enums
// ---------------------------------------------------------------------------

export const ledgerKindEnum = pgEnum("ledger_kind", [
  "season_grant",
  "bet_stake",
  "bet_payout",
  "bet_refund",
  "daily_topup",
  "contest_grant",
  "bet_close",
]);
export const eventStatusEnum = pgEnum("event_status", ["scheduled", "live", "final", "cancelled"]);
export const leagueEnum = pgEnum("league", ["NFL", "NBA"]);
export const marketTypeEnum = pgEnum("market_type", ["moneyline", "spread", "total", "player_prop"]);
export const marketStatusEnum = pgEnum("market_status", ["open", "suspended", "settled"]);
export const sideEnum = pgEnum("selection_side", ["home", "away", "over", "under"]);
export const betStatusEnum = pgEnum("bet_status", ["open", "won", "lost", "push", "void", "closed"]);
export const contestKindEnum = pgEnum("contest_kind", ["duel", "tournament"]);
export const contestVisibilityEnum = pgEnum("contest_visibility", ["public", "group", "invite"]);
export const contestStatusEnum = pgEnum("contest_status", ["pending", "open", "live", "final", "cancelled"]);
export const bracketStatusEnum = pgEnum("bracket_status", ["open", "live", "final", "cancelled"]);
export const leagueStatusEnum = pgEnum("league_status", ["open", "live", "final", "cancelled"]);
export const poolKindEnum = pgEnum("pool_kind", ["survivor", "pickem", "prop_pickem"]);
export const poolVisibilityEnum = pgEnum("pool_visibility", ["public", "group"]);
export const poolStatusEnum = pgEnum("pool_status", ["open", "live", "final", "cancelled"]);
export const tailModeEnum = pgEnum("tail_mode", ["tail", "fade"]);
export const legResultEnum = pgEnum("leg_result", ["won", "lost", "push", "void"]);

// ---------------------------------------------------------------------------
// Wallets & ledger
// ---------------------------------------------------------------------------

export const wallets = pgTable(
  "wallets",
  {
    id: text("id").primaryKey().$defaultFn(uuid),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** 'YYYY-MM' */
    seasonId: text("season_id").notNull(),
    // bigint: payouts are uncapped, so balances can exceed 32 bits. mode "number" is safe to 2^53.
    balance: bigint("balance", { mode: "number" }).notNull(),
    /** Total coins granted this season: start bankroll + all daily allowances credited so far. */
    granted: bigint("granted", { mode: "number" }).notNull(),
    /** 'YYYY-MM-DD' (book timezone) of the last day an allowance was credited. */
    lastTopUpDay: text("last_top_up_day"),
    /** null = the season wallet; otherwise the contest this wallet belongs to (ADR 0005). */
    contestId: text("contest_id").references((): AnyPgColumn => contests.id),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("wallets_user_season_uq").on(t.userId, t.seasonId).where(sql`${t.contestId} is null`),
    uniqueIndex("wallets_user_contest_uq").on(t.userId, t.contestId).where(sql`${t.contestId} is not null`),
    check("wallets_balance_nonneg", sql`${t.balance} >= 0`),
    index("wallets_season_idx").on(t.seasonId),
  ],
);

/** Append-only. Amount is signed (stakes negative). Never update or delete rows. */
export const ledgerEntries = pgTable(
  "ledger_entries",
  {
    id: text("id").primaryKey().$defaultFn(uuid),
    walletId: text("wallet_id")
      .notNull()
      .references(() => wallets.id, { onDelete: "cascade" }),
    kind: ledgerKindEnum("kind").notNull(),
    amount: bigint("amount", { mode: "number" }).notNull(),
    betId: text("bet_id").references(() => bets.id),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("ledger_wallet_idx").on(t.walletId), index("ledger_bet_idx").on(t.betId)],
);

// ---------------------------------------------------------------------------
// Events, markets, selections
// ---------------------------------------------------------------------------

export const events = pgTable(
  "events",
  {
    /** provider id */
    id: text("id").primaryKey(),
    league: leagueEnum("league").notNull(),
    homeTeam: text("home_team").notNull(),
    awayTeam: text("away_team").notNull(),
    startsAt: ts("starts_at").notNull(),
    status: eventStatusEnum("status").notNull().default("scheduled"),
    homeScore: integer("home_score"),
    awayScore: integer("away_score"),
    /** Final player stats (PlayerStatLine[]) once the provider has them; null until then. */
    playerStats: jsonb("player_stats").$type<PlayerStatLine[]>(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [index("events_starts_at_idx").on(t.startsAt), index("events_status_idx").on(t.status)],
);

export const markets = pgTable(
  "markets",
  {
    id: text("id").primaryKey(),
    eventId: text("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    type: marketTypeEnum("type").notNull(),
    status: marketStatusEnum("status").notNull().default("open"),
    /** player_prop markets only (see docs/adr/0004-player-props.md) */
    propType: text("prop_type").$type<PropType>(),
    playerName: text("player_name"),
    /** In-play market (ADR 0008): its stored prices are only a display snapshot; bets are re-priced server-side. */
    live: boolean("live").notNull().default(false),
    /** player_prop markets only: 'home' | 'away' (same-game-parlay correlation) */
    playerTeam: text("player_team").$type<"home" | "away">(),
  },
  (t) => [
    // One game-line market per type per event; many prop markets, one per (stat, player).
    uniqueIndex("markets_event_type_uq").on(t.eventId, t.type).where(sql`${t.propType} is null`),
    uniqueIndex("markets_event_prop_uq").on(t.eventId, t.propType, t.playerName).where(sql`${t.propType} is not null`),
    check("markets_prop_fields", sql`(${t.propType} is null) = (${t.playerName} is null)`),
  ],
);

export const selections = pgTable(
  "selections",
  {
    id: text("id").primaryKey(),
    marketId: text("market_id")
      .notNull()
      .references(() => markets.id, { onDelete: "cascade" }),
    side: sideEnum("side").notNull(),
    americanOdds: integer("american_odds").notNull(),
    line: numeric("line", { precision: 6, scale: 2, mode: "number" }),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [index("selections_market_idx").on(t.marketId)],
);

// ---------------------------------------------------------------------------
// Bets
// ---------------------------------------------------------------------------

export const bets = pgTable(
  "bets",
  {
    id: text("id").primaryKey().$defaultFn(uuid),
    userId: text("user_id")
      .notNull()
      .references(() => user.id),
    walletId: text("wallet_id")
      .notNull()
      .references(() => wallets.id),
    seasonId: text("season_id").notNull(),
    /** null = a season bet; otherwise placed from that contest's wallet. Season queries exclude these. */
    contestId: text("contest_id").references((): AnyPgColumn => contests.id),
    stake: bigint("stake", { mode: "number" }).notNull(),
    potentialPayout: bigint("potential_payout", { mode: "number" }).notNull(),
    status: betStatusEnum("status").notNull().default("open"),
    payout: bigint("payout", { mode: "number" }),
    placedAt: ts("placed_at").notNull().defaultNow(),
    settledAt: ts("settled_at"),
    /** Set when this bet copies (tail) or bets against (fade) another player's bet. */
    tailedFromBetId: text("tailed_from_bet_id").references((): AnyPgColumn => bets.id, { onDelete: "set null" }),
    tailMode: tailModeEnum("tail_mode"),
    /** standard | sgp | teaser | future (ADR 0008) */
    kind: text("kind").$type<BetKind>().notNull().default("standard"),
    /** Round robin this bet is one parlay of (bet_groups.id); null otherwise. */
    groupId: text("group_id").references((): AnyPgColumn => betGroups.id),
    /** Placed in play at a re-derived live price. */
    isLive: boolean("is_live").notNull().default(false),
  },
  (t) => [
    index("bets_group_idx").on(t.groupId),
    index("bets_tailed_from_idx").on(t.tailedFromBetId),
    index("bets_user_season_idx").on(t.userId, t.seasonId),
    index("bets_status_idx").on(t.status),
    index("bets_wallet_idx").on(t.walletId),
    index("bets_contest_idx").on(t.contestId),
    check("bets_stake_pos", sql`${t.stake} > 0`),
  ],
);

/** A round robin: N selections played as every k-leg parlay; the parlays are ordinary bets pointing here. */
export const betGroups = pgTable(
  "bet_groups",
  {
    id: text("id").primaryKey().$defaultFn(uuid),
    userId: text("user_id")
      .notNull()
      .references(() => user.id),
    kind: text("kind").$type<"round_robin">().notNull().default("round_robin"),
    contestId: text("contest_id").references((): AnyPgColumn => contests.id),
    /** selections in the round robin, legs per parlay, and the stake on each parlay */
    selectionCount: integer("selection_count").notNull(),
    legsPerParlay: integer("legs_per_parlay").notNull(),
    stakePerBet: bigint("stake_per_bet", { mode: "number" }).notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("bet_groups_user_idx").on(t.userId)],
);

export const betLegs = pgTable(
  "bet_legs",
  {
    id: text("id").primaryKey().$defaultFn(uuid),
    betId: text("bet_id")
      .notNull()
      .references(() => bets.id, { onDelete: "cascade" }),
    selectionId: text("selection_id")
      .notNull()
      .references(() => selections.id),
    eventId: text("event_id")
      .notNull()
      .references(() => events.id),
    marketType: marketTypeEnum("market_type").notNull(),
    side: sideEnum("side").notNull(),
    americanOdds: integer("american_odds").notNull(),
    line: numeric("line", { precision: 6, scale: 2, mode: "number" }),
    /** player_prop legs only: what was bet on, locked at placement (needed to grade and to display) */
    propType: text("prop_type").$type<PropType>(),
    playerName: text("player_name"),
    /** no-vig implied probability at placement, kept for future calibration scoring */
    impliedProbNoVig: real("implied_prob_no_vig").notNull(),
    result: legResultEnum("result"),
  },
  (t) => [index("bet_legs_event_idx").on(t.eventId), index("bet_legs_bet_idx").on(t.betId)],
);

// ---------------------------------------------------------------------------
// Futures (ADR 0008)
// ---------------------------------------------------------------------------

export const futuresStatusEnum = pgEnum("futures_status", ["open", "closed", "settled"]);

/** "Most wins this month" for one league and book month. Not tied to a single event. */
export const futuresMarkets = pgTable(
  "futures_markets",
  {
    id: text("id").primaryKey(),
    league: leagueEnum("league").notNull(),
    /** 'YYYY-MM' */
    periodKey: text("period_key").notNull(),
    title: text("title").notNull(),
    status: futuresStatusEnum("status").notNull().default("open"),
    closesAt: ts("closes_at").notNull(),
    endsAt: ts("ends_at").notNull(),
    winnerSelectionId: text("winner_selection_id"),
    settledAt: ts("settled_at"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  // One live market per league and month. Settled markets are exempt so a market voided after an odds-seed rotation
  // (ids carry the seed fingerprint) can sit beside its replacement.
  (t) => [uniqueIndex("futures_markets_league_period_uq").on(t.league, t.periodKey).where(sql`${t.status} <> 'settled'`)],
);

export const futuresSelections = pgTable(
  "futures_selections",
  {
    id: text("id").primaryKey(),
    marketId: text("market_id")
      .notNull()
      .references(() => futuresMarkets.id, { onDelete: "cascade" }),
    team: text("team").notNull(),
    americanOdds: integer("american_odds").notNull(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [index("futures_selections_market_idx").on(t.marketId)],
);

/** The pick of a futures bet (bets.kind = 'future'); exactly one row per such bet. */
export const betFutures = pgTable("bet_futures", {
  betId: text("bet_id")
    .primaryKey()
    .references(() => bets.id, { onDelete: "cascade" }),
  marketId: text("market_id")
    .notNull()
    .references(() => futuresMarkets.id),
  selectionId: text("selection_id")
    .notNull()
    .references(() => futuresSelections.id),
  team: text("team").notNull(),
  americanOdds: integer("american_odds").notNull(),
  result: legResultEnum("result"),
});

// ---------------------------------------------------------------------------
// Groups (private leagues)
// ---------------------------------------------------------------------------

export const groups = pgTable("groups", {
  id: text("id").primaryKey().$defaultFn(uuid),
  name: text("name").notNull(),
  ownerId: text("owner_id")
    .notNull()
    .references(() => user.id),
  inviteCode: text("invite_code").notNull().unique(),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const groupMembers = pgTable(
  "group_members",
  {
    groupId: text("group_id")
      .notNull()
      .references(() => groups.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    joinedAt: ts("joined_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.groupId, t.userId] }), index("group_members_user_idx").on(t.userId)],
);

// ---------------------------------------------------------------------------
// Contests (duels, tournaments) — docs/adr/0005-contests.md
// ---------------------------------------------------------------------------

export const contests = pgTable(
  "contests",
  {
    id: text("id").primaryKey().$defaultFn(uuid),
    kind: contestKindEnum("kind").notNull(),
    name: text("name").notNull(),
    /** null = system-scheduled */
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    groupId: text("group_id").references(() => groups.id, { onDelete: "set null" }),
    visibility: contestVisibilityEnum("visibility").notNull(),
    /** null = every league */
    leagues: jsonb("leagues").$type<League[]>(),
    bankroll: bigint("bankroll", { mode: "number" }).notNull().default(CONTEST_BANKROLL),
    startsAt: ts("starts_at").notNull(),
    endsAt: ts("ends_at").notNull(),
    maxEntrants: integer("max_entrants"),
    status: contestStatusEnum("status").notNull(),
    /** Idempotency key for system tournaments, e.g. "nba-night:2026-12-16" */
    systemKey: text("system_key").unique(),
    /** Invite duels: the one player who may accept. null = open challenge. */
    invitedUserId: text("invited_user_id").references(() => user.id, { onDelete: "set null" }),
    /** Final duels: the winner; null with status final = draw. */
    winnerUserId: text("winner_user_id").references(() => user.id, { onDelete: "set null" }),
    /** Set when this duel is a bracket match or a league matchup (ADR 0009). */
    bracketId: text("bracket_id").references((): AnyPgColumn => brackets.id, { onDelete: "set null" }),
    leagueId: text("league_id").references((): AnyPgColumn => leagues.id, { onDelete: "set null" }),
    createdAt: ts("created_at").notNull().defaultNow(),
    finalizedAt: ts("finalized_at"),
  },
  (t) => [
    index("contests_status_idx").on(t.status),
    index("contests_bracket_idx").on(t.bracketId),
    index("contests_league_idx").on(t.leagueId),
    index("contests_group_idx").on(t.groupId),
    check("contests_window", sql`${t.endsAt} > ${t.startsAt}`),
    check("contests_bankroll_pos", sql`${t.bankroll} > 0`),
  ],
);

/** One row per entrant; the entrant's play-money lives in `walletId` (wallets.contestId = contestId). */
export const contestEntries = pgTable(
  "contest_entries",
  {
    contestId: text("contest_id")
      .notNull()
      .references(() => contests.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    walletId: text("wallet_id")
      .notNull()
      .references(() => wallets.id),
    joinedAt: ts("joined_at").notNull().defaultNow(),
    // Written once when the contest is finalized.
    finalRank: integer("final_rank"),
    finalScore: bigint("final_score", { mode: "number" }),
    played: boolean("played"),
    ratingBefore: integer("rating_before"),
    ratingAfter: integer("rating_after"),
  },
  (t) => [primaryKey({ columns: [t.contestId, t.userId] }), index("contest_entries_user_idx").on(t.userId)],
);

// ---------------------------------------------------------------------------
// Brackets and group leagues (matches are duel contests) — docs/adr/0009-brackets-and-leagues.md
// ---------------------------------------------------------------------------

export const brackets = pgTable(
  "brackets",
  {
    id: text("id").primaryKey().$defaultFn(uuid),
    name: text("name").notNull(),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    /** Set for group-only brackets; invite-link brackets may also belong to nobody. */
    groupId: text("group_id").references(() => groups.id, { onDelete: "set null" }),
    visibility: text("visibility").$type<"group" | "invite">().notNull(),
    /** Token for ?invite= links. */
    inviteCode: text("invite_code").notNull().unique(),
    league: text("league").$type<League>().notNull(),
    cadence: text("cadence").$type<"daily" | "weekly">().notNull(),
    maxEntrants: integer("max_entrants").notNull(),
    firstRoundStartsAt: ts("first_round_starts_at").notNull(),
    status: bracketStatusEnum("status").notNull().default("open"),
    /** Set at start. */
    rounds: integer("rounds"),
    championUserId: text("champion_user_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: ts("created_at").notNull().defaultNow(),
    startedAt: ts("started_at"),
    finalizedAt: ts("finalized_at"),
  },
  (t) => [index("brackets_status_idx").on(t.status), index("brackets_group_idx").on(t.groupId)],
);

export const bracketEntries = pgTable(
  "bracket_entries",
  {
    bracketId: text("bracket_id")
      .notNull()
      .references(() => brackets.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    joinedAt: ts("joined_at").notNull().defaultNow(),
    /** Written at start. */
    seed: integer("seed"),
    ratingAtSeed: integer("rating_at_seed"),
  },
  (t) => [primaryKey({ columns: [t.bracketId, t.userId] }), index("bracket_entries_user_idx").on(t.userId)],
);

/** One row per slot of the whole tree (created at start). Users fill in as winners advance. */
export const bracketMatches = pgTable(
  "bracket_matches",
  {
    id: text("id").primaryKey().$defaultFn(uuid),
    bracketId: text("bracket_id")
      .notNull()
      .references(() => brackets.id, { onDelete: "cascade" }),
    round: integer("round").notNull(),
    slot: integer("slot").notNull(),
    userAId: text("user_a_id").references(() => user.id, { onDelete: "set null" }),
    userBId: text("user_b_id").references(() => user.id, { onDelete: "set null" }),
    seedA: integer("seed_a"),
    seedB: integer("seed_b"),
    /** Which period (day or week) after the first the match's duel window uses; may shift later when play runs late. */
    periodIndex: integer("period_index").notNull(),
    windowStartsAt: ts("window_starts_at").notNull(),
    windowEndsAt: ts("window_ends_at").notNull(),
    contestId: text("contest_id").references(() => contests.id, { onDelete: "set null" }),
    winnerUserId: text("winner_user_id").references(() => user.id, { onDelete: "set null" }),
    decidedBy: text("decided_by").$type<"score" | "seed" | "bye">(),
    resolvedAt: ts("resolved_at"),
  },
  (t) => [uniqueIndex("bracket_matches_slot_uq").on(t.bracketId, t.round, t.slot), index("bracket_matches_contest_idx").on(t.contestId)],
);

export const leagues = pgTable(
  "leagues",
  {
    id: text("id").primaryKey().$defaultFn(uuid),
    name: text("name").notNull(),
    groupId: text("group_id")
      .notNull()
      .references(() => groups.id, { onDelete: "cascade" }),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    /** null = every league */
    leagueFilter: text("league_filter").$type<League>(),
    /** Calendar month "YYYY-MM" (New York) the schedule's Mondays come from. */
    monthId: text("month_id").notNull(),
    /** Monday 00:00 New York of the first week; the roster locks then. */
    startsAt: ts("starts_at").notNull(),
    /** Mondays in the schedule. */
    weeks: integer("weeks").notNull(),
    status: leagueStatusEnum("status").notNull().default("open"),
    /** Set at lock: whether the last week is a playoff week. */
    playoffs: boolean("playoffs"),
    championUserId: text("champion_user_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: ts("created_at").notNull().defaultNow(),
    lockedAt: ts("locked_at"),
    finalizedAt: ts("finalized_at"),
  },
  (t) => [index("leagues_status_idx").on(t.status), index("leagues_group_idx").on(t.groupId)],
);

export const leagueMembers = pgTable(
  "league_members",
  {
    leagueId: text("league_id")
      .notNull()
      .references(() => leagues.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    joinedAt: ts("joined_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.leagueId, t.userId] }), index("league_members_user_idx").on(t.userId)],
);

export const leagueMatches = pgTable(
  "league_matches",
  {
    id: text("id").primaryKey().$defaultFn(uuid),
    leagueId: text("league_id")
      .notNull()
      .references(() => leagues.id, { onDelete: "cascade" }),
    stage: text("stage").$type<"regular" | "semi" | "final">().notNull(),
    /** 0-based week in the schedule. */
    week: integer("week").notNull(),
    slot: integer("slot").notNull(),
    userAId: text("user_a_id").references(() => user.id, { onDelete: "set null" }),
    /** null on a regular match = bye for user A. */
    userBId: text("user_b_id").references(() => user.id, { onDelete: "set null" }),
    seedA: integer("seed_a"),
    seedB: integer("seed_b"),
    windowStartsAt: ts("window_starts_at").notNull(),
    windowEndsAt: ts("window_ends_at").notNull(),
    contestId: text("contest_id").references(() => contests.id, { onDelete: "set null" }),
    resolved: boolean("resolved").notNull().default(false),
    /** null once resolved = draw (regular) */
    winnerUserId: text("winner_user_id").references(() => user.id, { onDelete: "set null" }),
    /** Contest profit (final score - bankroll), written at resolution. */
    profitA: bigint("profit_a", { mode: "number" }),
    profitB: bigint("profit_b", { mode: "number" }),
    resolvedAt: ts("resolved_at"),
  },
  (t) => [uniqueIndex("league_matches_slot_uq").on(t.leagueId, t.stage, t.week, t.slot), index("league_matches_contest_idx").on(t.contestId)],
);

/** Elo duel rating (start 1200, K = 32). Tier is derived from the rating, never stored. */
export const duelRatings = pgTable("duel_ratings", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  rating: integer("rating").notNull().default(ELO_START),
  wins: integer("wins").notNull().default(0),
  losses: integer("losses").notNull().default(0),
  draws: integer("draws").notNull().default(0),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

// ---------------------------------------------------------------------------
// Pools (survivor, pick'em, prop pick'em) — docs/adr/0006-pools.md. No coins at stake.
// ---------------------------------------------------------------------------

export const pools = pgTable(
  "pools",
  {
    id: text("id").primaryKey().$defaultFn(uuid),
    kind: poolKindEnum("kind").notNull(),
    name: text("name").notNull(),
    league: leagueEnum("league").notNull(),
    /** null = system pool */
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    groupId: text("group_id").references(() => groups.id, { onDelete: "set null" }),
    visibility: poolVisibilityEnum("visibility").notNull(),
    startsAt: ts("starts_at").notNull(),
    endsAt: ts("ends_at").notNull(),
    status: poolStatusEnum("status").notNull(),
    /** pick'em: { confidence: true } turns on confidence points */
    options: jsonb("options").$type<{ confidence?: boolean }>().notNull().default({}),
    /** Idempotency key for system pools, e.g. "nfl-survivor:2026-12" */
    systemKey: text("system_key").unique(),
    createdAt: ts("created_at").notNull().defaultNow(),
    finalizedAt: ts("finalized_at"),
  },
  (t) => [
    index("pools_status_idx").on(t.status),
    index("pools_group_idx").on(t.groupId),
    check("pools_window", sql`${t.endsAt} > ${t.startsAt}`),
  ],
);

export const poolEntries = pgTable(
  "pool_entries",
  {
    poolId: text("pool_id")
      .notNull()
      .references(() => pools.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    joinedAt: ts("joined_at").notNull().defaultNow(),
    // Written once when the pool is finalized.
    finalRank: integer("final_rank"),
    finalScore: integer("final_score"),
    won: boolean("won"),
  },
  (t) => [primaryKey({ columns: [t.poolId, t.userId] }), index("pool_entries_user_idx").on(t.userId)],
);

export const poolPicks = pgTable(
  "pool_picks",
  {
    id: text("id").primaryKey().$defaultFn(uuid),
    poolId: text("pool_id")
      .notNull()
      .references(() => pools.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** NFL: Monday of the NY week; NBA: the NY day. */
    roundKey: text("round_key").notNull(),
    /** One pick per slot: "round:<key>" survivor, "event:<id>" pick'em, "market:<id>" props. */
    slotKey: text("slot_key").notNull(),
    eventId: text("event_id")
      .notNull()
      .references(() => events.id),
    marketType: marketTypeEnum("market_type").notNull().$type<MarketType>(),
    side: sideEnum("side").notNull().$type<SelectionSide>(),
    /** spread / prop line, locked when the pick was made */
    line: numeric("line", { precision: 6, scale: 2, mode: "number" }),
    propType: text("prop_type").$type<PropType>(),
    playerName: text("player_name"),
    /** survivor: the team picked to win */
    team: text("team"),
    confidence: integer("confidence"),
    /** cached grade, written by the tick */
    result: legResultEnum("result"),
    pickedAt: ts("picked_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("pool_picks_slot_uq").on(t.poolId, t.userId, t.slotKey),
    index("pool_picks_pool_round_idx").on(t.poolId, t.roundKey),
    index("pool_picks_event_idx").on(t.eventId),
  ],
);
// Social: follows, activity feed, reactions, achievements
// ---------------------------------------------------------------------------

export const follows = pgTable(
  "follows",
  {
    followerId: text("follower_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    followeeId: text("followee_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.followerId, t.followeeId] }),
    index("follows_followee_idx").on(t.followeeId),
    check("follows_not_self", sql`${t.followerId} <> ${t.followeeId}`),
  ],
);

/** Settled-info feed items. `key` makes every write idempotent (e.g. "bet:<id>", "ach:<user>:<id>"). */
export const activity = pgTable(
  "activity",
  {
    id: text("id").primaryKey().$defaultFn(uuid),
    actorId: text("actor_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    kind: text("kind").$type<ActivityKind>().notNull(),
    key: text("key").notNull().unique(),
    /** Set for group-scoped items (group joins, group tournaments): only that group's members see them. */
    groupId: text("group_id").references(() => groups.id, { onDelete: "cascade" }),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    occurredAt: ts("occurred_at").notNull(),
  },
  (t) => [index("activity_occurred_idx").on(t.occurredAt, t.id), index("activity_actor_idx").on(t.actorId, t.occurredAt)],
);

/** One reaction per user per item; picking another kind replaces it. */
export const reactions = pgTable(
  "reactions",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    targetType: text("target_type").$type<ReactionTarget>().notNull(),
    targetId: text("target_id").notNull(),
    kind: text("kind").$type<ReactionKind>().notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.targetType, t.targetId] }),
    index("reactions_target_idx").on(t.targetType, t.targetId),
  ],
);

export const userAchievements = pgTable(
  "user_achievements",
  {
    id: text("id").primaryKey().$defaultFn(uuid),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** An id from core ACHIEVEMENTS */
    achievementId: text("achievement_id").notNull(),
    earnedAt: ts("earned_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("user_achievements_uq").on(t.userId, t.achievementId)],
);

/** Up to SHOWCASE_MAX (3) earned achievements pinned to the profile. The limit is enforced by the repo; `slot` orders them. */
export const userShowcase = pgTable(
  "user_showcase",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    achievementId: text("achievement_id").notNull(),
    slot: integer("slot").notNull(),
    pinnedAt: ts("pinned_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.achievementId] }), uniqueIndex("user_showcase_slot_uq").on(t.userId, t.slot)],
);

// ---------------------------------------------------------------------------
// Healthy play (ADR 0010)
// ---------------------------------------------------------------------------

/** Self-set limits and break. One row per user, created on first save. All columns are the player's own choices. */
export const userPlaySettings = pgTable("user_play_settings", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  /** Max bet placements per New York day; null = none. */
  dailyBetLimit: integer("daily_bet_limit"),
  /** Show a calm reminder once the day's time on site reaches this many minutes; null = off. */
  reminderMinutes: integer("reminder_minutes"),
  /** Betting, contest entries and pool picks are refused until this instant. Never moved earlier. */
  breakUntil: ts("break_until"),
  /** 'YYYY-MM-DD' (New York) on which the reminder was last dismissed: shown at most once per day. */
  reminderDismissedDay: text("reminder_dismissed_day"),
  /** 'YYYY-MM-DD' on which the reality-check card was last dismissed. */
  realityCheckDay: text("reality_check_day"),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

/** Own-data time-on-site estimate: one row per user per New York day, written by throttled request pings. */
export const userActivityDays = pgTable(
  "user_activity_days",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** 'YYYY-MM-DD' (book timezone) */
    dayId: text("day_id").notNull(),
    firstSeenAt: ts("first_seen_at").notNull(),
    lastSeenAt: ts("last_seen_at").notNull(),
    /** Estimated active seconds (see core activityCredit). Displayed as minutes. */
    activeSeconds: integer("active_seconds").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.userId, t.dayId] })],
);

// ---------------------------------------------------------------------------
// Onboarding v1 (docs/design/onboarding-and-metagame.md)
// ---------------------------------------------------------------------------

/** Per-user onboarding flags, one row created on first write. Everything else on the Starter checklist is derived from existing data. */
export const userOnboarding = pgTable("user_onboarding", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  /** First time the signed-in player opened the odds explainer. */
  oddsGuideReadAt: ts("odds_guide_read_at"),
  /** The player hid the Starter checklist card. */
  checklistDismissedAt: ts("checklist_dismissed_at"),
  /** First time the player opened a leaderboard page (Rookie quest "Check your season rank"). */
  leaderboardVisitedAt: ts("leaderboard_visited_at"),
  /** Highest level whose level-up sheet the player has seen. */
  levelSeen: integer("level_seen").notNull().default(1),
});

// ---------------------------------------------------------------------------
// Progression (ADR 0011, docs/game-design/progression.md)
// ---------------------------------------------------------------------------

/** XP ledger: append-only, like coins. Level and total are derived from the sum. `dedupeKey` makes each award idempotent. */
export const xpEntries = pgTable(
  "xp_entries",
  {
    id: text("id").primaryKey().$defaultFn(uuid),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    amount: integer("amount").notNull(),
    /** quest | daily_first | settled_bet | duel_win | tournament_finish | pool_finish | ... */
    reason: text("reason").notNull(),
    ref: text("ref"),
    /** New York day id the award counts toward (daily caps). */
    day: text("day"),
    dedupeKey: text("dedupe_key").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("xp_entries_user_dedupe_uq").on(t.userId, t.dedupeKey),
    index("xp_entries_user_day_idx").on(t.userId, t.reason, t.day),
    index("xp_entries_created_idx").on(t.createdAt),
    check("xp_entries_amount_pos", sql`${t.amount} > 0`),
  ],
);

/** Equipped cosmetics (ids from the core catalog). A missing row or null column means the default. */
export const userProfileCosmetics = pgTable("user_profile_cosmetics", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  avatar: text("avatar"),
  frame: text("frame"),
  title: text("title"),
  skin: text("skin"),
});

/** Cosmetics earned by an award (XP board finishes). `expiresAt` null = permanent; a repeat award extends it. */
export const userCosmeticGrants = pgTable(
  "user_cosmetic_grants",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    cosmeticId: text("cosmetic_id").notNull(),
    /** e.g. "xp_week:2026-12-14" */
    source: text("source").notNull(),
    grantedAt: ts("granted_at").notNull().defaultNow(),
    expiresAt: ts("expires_at"),
  },
  (t) => [primaryKey({ columns: [t.userId, t.kind, t.cosmeticId] })],
);

/** Favourite team per league (one per league). Display slots by level are applied when rendering. */
export const userFandom = pgTable(
  "user_fandom",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    league: text("league").$type<League>().notNull(),
    teamId: text("team_id").notNull(),
    pickedAt: ts("picked_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.league] })],
);

// ---------------------------------------------------------------------------
// Progression phase 2a: streaks, daily missions, main sport (progression.md sections 5, 6, 10)
// ---------------------------------------------------------------------------

/** Play streak state, one row per user. Streak XP goes through the XP ledger; this only holds the counters. */
export const userStreaks = pgTable("user_streaks", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  current: integer("current").notNull().default(0),
  longest: integer("longest").notNull().default(0),
  freezes: integer("freezes").notNull().default(0),
  /** Last New York day id with a recorded signed-in visit */
  lastDay: text("last_day"),
  /** New York day id on which the player's latest break began (ADR 0010); with break_until it bounds the days that pause the streak. */
  breakFromDay: text("break_from_day"),
  /** When the last full progress refresh ran (throttle, see claimProgressRefresh) */
  refreshedAt: ts("refreshed_at"),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

/** Per-user mission dealing state: when the last deal and reroll happened (New York day ids) and a counter that seeds draws. */
export const userMissionState = pgTable("user_mission_state", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  lastDealDay: text("last_deal_day"),
  lastRerollDay: text("last_reroll_day"),
  dealCount: integer("deal_count").notNull().default(0),
});

/** A daily mission held in a slot (0..2). `active` rows are the player's hand; done and rerolled rows are history. */
export const userMissions = pgTable(
  "user_missions",
  {
    id: text("id").primaryKey().$defaultFn(uuid),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    slot: integer("slot").notNull(),
    /** An id from core MISSION_TEMPLATES */
    templateId: text("template_id").notNull(),
    /** Sport missions: the league they ask for */
    league: text("league").$type<League>(),
    status: text("status").$type<"active" | "done" | "rerolled">().notNull().default("active"),
    dealtAt: ts("dealt_at").notNull(),
    dealtDay: text("dealt_day").notNull(),
    completedAt: ts("completed_at"),
    /** Set when this mission was rerolled: limits each slot to one reroll per New York day */
    rerolledAt: ts("rerolled_at"),
  },
  (t) => [
    index("user_missions_user_status_idx").on(t.userId, t.status),
    uniqueIndex("user_missions_active_slot_uq").on(t.userId, t.slot).where(sql`${t.status} = 'active'`),
  ],
);

/** Main sport history: one row per pick, in any season. The current main is the latest row; see core mainsport.ts. */
export const userMainSport = pgTable(
  "user_main_sport",
  {
    id: text("id").primaryKey().$defaultFn(uuid),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    seasonId: text("season_id").notNull(),
    league: text("league").$type<League>().notNull(),
    setAt: ts("set_at").notNull().defaultNow(),
  },
  (t) => [index("user_main_sport_user_idx").on(t.userId, t.setAt)],
);

// ---------------------------------------------------------------------------
// In-app notifications (docs/ARCHITECTURE.md)
// ---------------------------------------------------------------------------

/** One row per notification. `dedupeKey` makes every emit idempotent per (user, event). */
export const notifications = pgTable(
  "notifications",
  {
    id: text("id").primaryKey().$defaultFn(uuid),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
    href: text("href"),
    dedupeKey: text("dedupe_key").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
    readAt: ts("read_at"),
    /** When a web push for this notification was sent; counts toward the daily push cap. */
    pushedAt: ts("pushed_at"),
    /** True while a push is held back by quiet hours; the tick sends it (or drops it) later. */
    pushPending: boolean("push_pending").notNull().default(false),
  },
  (t) => [
    uniqueIndex("notifications_user_dedupe_uq").on(t.userId, t.dedupeKey),
    index("notifications_user_created_idx").on(t.userId, t.createdAt.desc()),
  ],
);

/** Per-category opt-outs. No row means everything is on. */
export const notificationPrefs = pgTable("notification_prefs", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  bets: boolean("bets").notNull().default(true),
  competitions: boolean("competitions").notNull().default(true),
  social: boolean("social").notNull().default(true),
  achievements: boolean("achievements").notNull().default(true),
  /** Push channel, per category. Only applies to players with a push subscription (opt-in); then default on. */
  pushBets: boolean("push_bets").notNull().default(true),
  pushCompetitions: boolean("push_competitions").notNull().default(true),
  pushSocial: boolean("push_social").notNull().default(true),
  pushAchievements: boolean("push_achievements").notNull().default(true),
});

/** One browser/device push subscription. A player with no rows has not opted in to push. */
export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: text("id").primaryKey().$defaultFn(uuid),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    userAgent: text("user_agent"),
    createdAt: ts("created_at").notNull().defaultNow(),
    lastSuccessAt: ts("last_success_at"),
    failureCount: integer("failure_count").notNull().default(0),
  },
  (t) => [uniqueIndex("push_subscriptions_endpoint_uq").on(t.endpoint), index("push_subscriptions_user_idx").on(t.userId)],
);

/**
 * Cross-instance coordination for background jobs (one row per job, e.g. 'tick'). The lease lets only
 * one server instance run a job at a time: taken with a conditional upsert, released at the end, and it
 * expires on its own if the holder dies (serverless instances can be frozen or killed mid-run).
 * Plain rows rather than session advisory locks, so it also works through a transaction-mode pooler.
 */
export const jobLeases = pgTable("job_leases", {
  name: text("name").primaryKey(),
  holder: text("holder"),
  /** Lease is free when null or in the past (database clock). */
  expiresAt: ts("expires_at"),
  /** Last odds sync by any instance (job clock, i.e. the `now` the tick ran with). */
  lastSyncAt: ts("last_sync_at"),
});

// ---------------------------------------------------------------------------
// Private beta gate (docs/STATUS.md "Private beta readiness"). Only consulted when BETA_GATE=on.
// ---------------------------------------------------------------------------

export const betaCodes = pgTable("beta_codes", {
  id: text("id").primaryKey().$defaultFn(uuid),
  /** Canonical uppercase, no separators (see normalizeBetaCode). */
  code: text("code").notNull().unique(),
  label: text("label"),
  /** Null = unlimited. */
  maxUses: integer("max_uses"),
  uses: integer("uses").notNull().default(0),
  expiresAt: ts("expires_at"),
  revokedAt: ts("revoked_at"),
  /** Admin's email at the time (not a FK; admins are named by ADMIN_USER_IDS). */
  createdBy: text("created_by"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const betaRedemptions = pgTable(
  "beta_redemptions",
  {
    id: text("id").primaryKey().$defaultFn(uuid),
    codeId: text("code_id")
      .notNull()
      .references(() => betaCodes.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    redeemedAt: ts("redeemed_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("beta_redemptions_user_uq").on(t.userId), index("beta_redemptions_code_idx").on(t.codeId)],
);

export const betaWaitlist = pgTable(
  "beta_waitlist",
  {
    id: text("id").primaryKey().$defaultFn(uuid),
    /** Lowercased; unique so repeat submissions dedupe. */
    email: text("email").notNull(),
    note: text("note"),
    createdAt: ts("created_at").notNull().defaultNow(),
    /** Set when an admin issued a code from the waitlist shortcut. */
    invitedCodeId: text("invited_code_id").references(() => betaCodes.id, { onDelete: "set null" }),
  },
  (t) => [uniqueIndex("beta_waitlist_email_uq").on(t.email)],
);
