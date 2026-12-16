import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import type { PlayerStatLine, PropType } from "@alg/core";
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
  unique,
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
]);
export const eventStatusEnum = pgEnum("event_status", ["scheduled", "live", "final", "cancelled"]);
export const leagueEnum = pgEnum("league", ["NFL", "NBA"]);
export const marketTypeEnum = pgEnum("market_type", ["moneyline", "spread", "total", "player_prop"]);
export const marketStatusEnum = pgEnum("market_status", ["open", "suspended", "settled"]);
export const sideEnum = pgEnum("selection_side", ["home", "away", "over", "under"]);
export const betStatusEnum = pgEnum("bet_status", ["open", "won", "lost", "push", "void"]);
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
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    unique("wallets_user_season_uq").on(t.userId, t.seasonId),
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
    stake: bigint("stake", { mode: "number" }).notNull(),
    potentialPayout: bigint("potential_payout", { mode: "number" }).notNull(),
    status: betStatusEnum("status").notNull().default("open"),
    payout: bigint("payout", { mode: "number" }),
    placedAt: ts("placed_at").notNull().defaultNow(),
    settledAt: ts("settled_at"),
  },
  (t) => [
    index("bets_user_season_idx").on(t.userId, t.seasonId),
    index("bets_status_idx").on(t.status),
    index("bets_wallet_idx").on(t.walletId),
    check("bets_stake_pos", sql`${t.stake} > 0`),
  ],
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
