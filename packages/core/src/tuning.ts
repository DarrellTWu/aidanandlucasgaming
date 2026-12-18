import type { League, PropType } from "./types";
// Centralized game tunables (numeric parameters). Changing a value here is a game-design change:
// update docs/game-design/tuning.md and CHANGELOG.md in the same change (see root CLAUDE.md).
// Economy and betting constants (SEASON_START_BANKROLL, DAILY_ALLOWANCE, MIN_STAKE, MAX_PARLAY_LEGS,
// LEADERBOARD_MIN_SETTLED_BETS, WEEKLY_MIN_SETTLED_BETS, BOOK_TIMEZONE) live in ./types.
// Not here on purpose: rate limits (web `POLICIES`) and simulated-odds internals (packages/odds).

// --- Boards ----------------------------------------------------------------------------------
/** League (NBA / NFL) boards use the same minimum as the season board, but it is its own knob. */
export const LEAGUE_MIN_SETTLED_BETS = 10;

/** Annual profit board: settled season bets needed in the calendar year to be ranked (ADR 0007). */
export const YEAR_MIN_SETTLED_BETS = 50;
/** Skill (Sharpness) board: graded legs needed to be ranked; the weekly board needs fewer (ADR 0007). */
export const SKILL_MIN_LEGS = 30;
export const SKILL_MIN_LEGS_WEEK = 15;
/** Skill: each leg's no-vig probability is clamped to this range so extreme long shots cannot dominate. */
export const SKILL_P_MIN = 0.05;
export const SKILL_P_MAX = 0.95;
/** Rows shown in a group page's compact leaderboard panel. */
export const GROUP_BOARD_PREVIEW_SIZE = 5;

// --- Contests: bankroll, Elo, tiers ----------------------------------------------------------
/** Identical bankroll every contest entrant starts with. */
export const CONTEST_BANKROLL = 1_000;
/** Starting duel rating. */
export const ELO_START = 1_200;
/** Elo K factor (+/-16 for equally rated players). */
export const ELO_K = 32;
/** Exclusive upper bounds of the lower tiers; a rating at or above `platinum` is Diamond. */
export const TIER_THRESHOLDS = { bronze: 1_150, silver: 1_250, gold: 1_350, platinum: 1_500 } as const;

// --- Contests: limits ------------------------------------------------------------------------
export const CONTEST_NAME_MAX = 60;
/** Unanswered duel challenges one player can have out at once. */
export const MAX_PENDING_DUELS_PER_USER = 10;
/** Open/live group tournaments one player can run at once. */
export const MAX_ACTIVE_GROUP_TOURNAMENTS_PER_USER = 5;

// --- Groups ----------------------------------------------------------------------------------
export const MAX_GROUPS_PER_USER = 50;
export const MAX_MEMBERS_PER_GROUP = 500;
export const GROUP_NAME_MAX = 40;

// --- Pools -----------------------------------------------------------------------------------
export const MAX_ACTIVE_POOLS_PER_USER = 5;
export const POOL_NAME_MAX = 60;
/** Prop pick'em entry size: fewest and most picks. */
export const PROP_ENTRY_MIN = 2;
export const PROP_ENTRY_MAX = 6;
/** Points for an entry with all picks correct, by number of picks that count (after pushes drop out). */
export const PROP_PAYOUT_POINTS: Readonly<Record<number, number>> = { 2: 3, 3: 5, 4: 10, 5: 20, 6: 40 };

// --- Activity feed ---------------------------------------------------------------------------
/** A settled win this big (profit, coins) or a parlay of at least this many legs is feed-worthy. */
export const NOTABLE_WIN_PROFIT = 1_000;
export const NOTABLE_PARLAY_LEGS = 3;
/** A settled single won at this price (American odds) or longer is feed-worthy. */
export const NOTABLE_SINGLE_ODDS = 500;
/** A settled loss this big (stake, coins) is feed-worthy. */
export const NOTABLE_LOSS_STAKE = 500;
/** Tournament finishes at or above this rank (and among at least FEED_MIN_TOURNEY_ENTRANTS) are recorded. */
export const FEED_TOURNAMENT_TOP = 3;
export const FEED_MIN_TOURNEY_ENTRANTS = 4;
/** Feed page size on /feed, items in the board's compact panel, shared open picks listed. */
export const FEED_PAGE_SIZE = 20;
export const FEED_PREVIEW_SIZE = 5;
export const SHARED_PICKS_LIMIT = 10;

// --- Achievements ----------------------------------------------------------------------------
/** Three-Leg Club: parlay legs needed. */
export const THREE_LEG_CLUB_LEGS = 3;
/** Long Shot: a winning single at this price (American odds) or longer. */
export const LONG_SHOT_ODDS = 500;
/** Calibrated: settled singles needed, and how far the win rate may sit from the market's no-vig average. */
export const CALIBRATED_MIN_SINGLES = 20;
export const CALIBRATED_TOLERANCE = 0.05;
/** Giant Slayer: opponent's rating must be at least this far above yours. */
export const GIANT_RATING_GAP = 100;
/** Tastemaker: distinct people who tailed one of your bets. */
export const TASTEMAKER_TAILERS = 5;
/** Podium: top 3 in a tournament of at least this many players. */
export const PODIUM_MIN_ENTRANTS = 4;
/** Prop Star: all-prop parlay legs needed. */
export const PROP_STAR_LEGS = 3;
/** Five-Leg Club: legs in a winning parlay. */
export const FIVE_LEG_CLUB_LEGS = 5;
/** Moonshot: a winning single at this price (American odds) or longer. */
export const MOONSHOT_ODDS = 1000;
/** Big Score: profit (payout minus stake, coins) on one winning bet. */
export const BIG_SCORE_PROFIT = 5_000;
/** Hot Hand: consecutive winning bets (in settlement order, pushes and voids skipped). */
export const HOT_HAND_WINS = 5;
/** Duel Regular / Duel Master: duels won. */
export const DUEL_REGULAR_WINS = 5;
export const DUEL_MASTER_WINS = 25;
/** Talent Scout: friends brought in; Influencer: followers; Hype Squad: reactions given. */
export const TALENT_SCOUT_REFERRALS = 5;
export const INFLUENCER_FOLLOWERS = 10;
export const HYPE_SQUAD_REACTIONS = 10;
/** Level milestone achievements. */
export const LEVEL_MILESTONES: readonly number[] = [10, 25, 50];
/** Play-streak milestone achievements (unearnable until streak data exists; see progression.md section 5). */
export const STREAK_MILESTONES: readonly number[] = [7, 30];
/** Dog Pound: legs in a winning all-plus-money parlay. */
export const DOG_POUND_LEGS = 3;
/** Achievements pinnable to the profile showcase. */
export const SHOWCASE_MAX = 3;
/** XP paid when an achievement unlocks, by tier (once each). */
export const ACHIEVEMENT_XP: Readonly<Record<"bronze" | "silver" | "gold" | "platinum" | "diamond", number>> = {
  bronze: 50,
  silver: 100,
  gold: 250,
  platinum: 500,
  diamond: 1000,
};

// --- Advanced bet types (ADR 0008) -----------------------------------------------------------

/** Same-game parlay: leg limits (all legs on one game). */
export const MIN_SGP_LEGS = 2;
export const MAX_SGP_LEGS = 6;
/** Extra house margin on every SGP: final decimal price is multiplied by (1 - this). */
export const SGP_EXTRA_MARGIN = 0.05;
/** An SGP whose adjusted decimal price is below this is refused (`price_too_short`). */
export const SGP_MIN_DECIMAL = 1.05;
/**
 * Latent model behind SGP correlation, mirroring the simulated feed (packages/odds/src/simulated.ts):
 * final margin and final total are independent normals with these SDs. Keep in sync with the feed
 * (a test in packages/odds asserts it).
 */
export const SGP_MODEL: Readonly<Record<League, { marginSd: number; totalSd: number }>> = {
  NBA: { marginSd: 12, totalSd: 17 },
  NFL: { marginSd: 13.5, totalSd: 10 },
};
/**
 * Correlation between a player's final stat and his own team's final score, per stat. Derived from
 * the simulated model (stat sensitivity to team score vs. individual noise); see betting.md.
 */
export const SGP_PROP_SCORE_CORR: Readonly<Record<PropType, number>> = {
  points: 0.325,
  pass_yds: 0.73,
  rush_yds: 0.47,
};

/** Teasers: legs allowed, and points each line moves in the bettor's favour. */
export const MIN_TEASER_LEGS = 2;
export const MAX_TEASER_LEGS = 6;
export const TEASER_POINTS: Readonly<Record<League, number>> = { NFL: 6, NBA: 4 };
/**
 * Fixed teaser payout, American odds by number of legs that count (pushed legs drop out and the bet
 * pays the shorter tier). All legs of a teaser must be in one league.
 */
export const TEASER_PAYOUT_AMERICAN: Readonly<Record<League, Readonly<Record<number, number>>>> = {
  NFL: { 2: -120, 3: 150, 4: 240, 5: 360, 6: 520 },
  NBA: { 2: 130, 3: 260, 4: 500, 5: 850, 6: 1400 },
};

/** Round robins: selections allowed. `k` (legs per parlay) runs from 2 to N-1. */
export const RR_MIN_SELECTIONS = 3;
export const RR_MAX_SELECTIONS = 8;

/** Futures ("Most wins this month"): book overround, probability floor, and when betting closes. */
export const FUTURES_OVERROUND = 1.2;
export const FUTURES_MIN_PROB = 0.004;
export const FUTURES_CLOSE_DAYS_BEFORE_END = 7;

/** Live betting: the client's price quote may be at most this old when the bet arrives. */
export const LIVE_MAX_QUOTE_AGE_MS = 5_000;

/** Close bet: house margin taken off the fair value, and the probability clamp used for open legs. */
export const CLOSE_MARGIN = 0.05;
export const CLOSE_PROB_MIN = 0.01;
export const CLOSE_PROB_MAX = 0.99;

// --- Brackets and leagues (ADR 0009) -----------------------------------------------------------
/** Allowed bracket capacities. */
export const BRACKET_SIZES = [4, 8, 16] as const;
/** Fewest entrants a bracket can start with (below this it is cancelled). */
export const BRACKET_MIN_ENTRANTS = 3;
/** Open/live brackets one player can run at once. */
export const MAX_ACTIVE_BRACKETS_PER_USER = 3;
/** Fewest members a league can start with. */
export const LEAGUE_MIN_MEMBERS = 2;
export const LEAGUE_MAX_MEMBERS = 16;
/** Members needed for the last week to be a playoff week. */
export const LEAGUE_PLAYOFF_MIN_MEMBERS = 4;
/** Fewest Mondays (weeks) a league schedule needs. */
export const LEAGUE_MIN_WEEKS = 2;
/** Playoff week: semifinals run this many days from Monday, then the final runs the rest of the week. */
export const LEAGUE_SEMI_DAYS = 3;
/** Active (open/live) leagues one group can run at once. */
export const MAX_ACTIVE_LEAGUES_PER_GROUP = 1;
// --- Healthy play (ADR 0010; see docs/game-design/healthy-play.md) ---------------------------
/** Daily bet-count limit a player may set for themselves: allowed range (placements per New York day). */
export const DAILY_BET_LIMIT_MIN = 1;
export const DAILY_BET_LIMIT_MAX = 500;
/** Daily time reminder a player may set: allowed range in minutes, and the choices the settings form offers. */
export const REMINDER_MINUTES_MIN = 10;
export const REMINDER_MINUTES_MAX = 720;
export const REMINDER_MINUTES_CHOICES: readonly number[] = [30, 45, 60, 90, 120, 180, 240];
/** "Take a break" lengths, in hours. A break can be extended but never shortened or lifted early. */
export const BREAK_OPTIONS_HOURS = { "24h": 24, "7d": 168, "30d": 720 } as const;
/** The client pings at most this often while the page is visible; the server ignores pings closer together. */
export const ACTIVITY_PING_INTERVAL_SECONDS = 60;
/** A gap between accepted pings longer than this starts a new visit (the gap itself is not counted as time played). */
export const ACTIVITY_IDLE_GAP_SECONDS = 300;
/** Time credited for the first ping of a visit (after an idle gap or at the start of a day). */
export const ACTIVITY_VISIT_CREDIT_SECONDS = 60;
/** Reality check: net loss in one New York day, as a fraction of SEASON_START_BANKROLL, that shows the calm card once. */
export const REALITY_CHECK_LOSS_FRACTION = 0.5;

// --- Notifications ---------------------------------------------------------------------------
/** Most recent notifications shown on /notifications. */
export const NOTIFICATION_LIST_LIMIT = 50;
/** Notifications older than this are pruned by the tick (read or not). */
export const NOTIFICATION_RETENTION_DAYS = 60;

// --- Web push (docs/game-design/progression.md section 5, ARCHITECTURE "Web push") -------------
/** No pushes from this New York hour (inclusive) ... */
export const PUSH_QUIET_START_HOUR = 23;
/** ... until this New York hour (exclusive). Pushes created in quiet hours wait and go out when it ends. */
export const PUSH_QUIET_END_HOUR = 8;
/** Most pushes one player gets per New York day (all kinds). In-app notifications are not capped. */
export const PUSH_DAILY_CAP = 4;
/** Evening hour (New York) from which the tick may send the "streak at risk" push. */
export const STREAK_AT_RISK_HOUR = 20;
/** The streak must be at least this long to be worth a nudge. */
export const STREAK_AT_RISK_MIN_STREAK = 3;
/** A push waiting out quiet hours is dropped if still unsent after this long. */
export const PUSH_PENDING_MAX_AGE_HOURS = 12;
/** A subscription is dropped after this many consecutive send failures (404/410 drop it at once). */
export const PUSH_FAILURE_LIMIT = 5;
/** Give up on the push service after this long; the in-app notification is unaffected. */
export const PUSH_SEND_TIMEOUT_MS = 2500;

// --- Season prize (competition foregrounding, progression.md section 8) ----------------------
/** Placeholder season prize copy shown on the Board, Leaderboards, sign-up and join pages. UI only: no game rule. */
export const SEASON_PRIZE = {
  headline: "Season champion wins tickets to a game",
  fine: "Placeholder prize. Official rules to come.",
} as const;
/** Season-board ranks the UI draws prize lines under, tightest last (#1 is the champion). */
export const SEASON_PRIZE_LINES = [100, 10, 1] as const;

// --- Progression (ADR 0011; see docs/game-design/progression.md) -------------------------------
/** XP from level L to L+1 is XP_LEVEL_STEP x (L + 1). */
export const XP_LEVEL_STEP = 50;
/** First bet, pool pick or competition entry of a New York day. */
export const XP_FIRST_ACTION_DAILY = 25;
/** Each settled bet (won, lost or push), up to the daily cap. */
export const XP_SETTLED_BET = 5;
export const XP_SETTLED_BET_DAILY_CAP = 10;
export const XP_DUEL_WIN = 50;
/** Tournament or pool finish: top fraction of the field, and the winner. */
export const XP_FINISH_TOP_FRACTION = 0.1;
export const XP_FINISH_TOP = 200;
export const XP_FINISH_WINNER = 500;
/** Fewest entrants for a tournament or pool finish to pay XP (stops two-player farming). */
export const XP_FINISH_MIN_ENTRANTS = 4;
/** Weekly coin board: top N finishers earn XP when the week closes. */
export const XP_WEEK_BOARD_TOP = 10;
export const XP_WEEK_BOARD = 300;
/** Season coin board finishes (champion, top 10, top 100), paid once when the season closes. */
export const XP_SEASON_BOARD_CHAMPION = 5_000;
export const XP_SEASON_BOARD_TOP10 = 2_500;
export const XP_SEASON_BOARD_TOP100 = 1_000;
/** XP boards: weekly top N get the "Grinder of the Week" title for the next week; monthly top M get the Marathon frame. */
export const XP_BOARD_WEEK_TITLE_TOP = 10;
export const XP_BOARD_MONTH_FRAME_TOP = 3;
/** An "active" player for achievement rarity: at least this many bets placed this season. */
export const RARITY_ACTIVE_MIN_BETS = 1;
/** A signed-in render skips the full progress refresh if one ran for that player within this many ms (explicit actions always refresh). */
export const PROGRESS_REFRESH_THROTTLE_MS = 60_000;
/** Fandom badges shown next to a name: slots by level (picks themselves are free at any level, one per league). */
export const FANDOM_SLOT_LEVELS: readonly number[] = [2, 5];

// --- Progression phase 2a: streaks, daily missions, main sport (progression.md sections 5, 6, 10) ---
/** Play streak bonus per streak day: XP_STREAK_PER_DAY x streak length, capped. */
export const XP_STREAK_PER_DAY = 10;
export const XP_STREAK_CAP = 70;
/** One freeze is earned every N consecutive streak days; at most this many are held. A freeze is used automatically on a missed day. */
export const STREAK_FREEZE_EVERY = 7;
export const STREAK_FREEZE_MAX = 2;
/** Settled-bet XP gets this extra when the bet won. */
export const XP_SETTLED_BET_WON_BONUS = 5;
/** Daily missions: slots held at once, XP per completion, free rerolls per slot per New York day. */
export const MISSION_SLOTS = 3;
export const XP_MISSION = 100;
/** XP to the referrer when a player they brought in (share link or group invite) completes the Rookie quests. Recognition-level reward: XP only, never coins. */
export const XP_REFERRAL = 100;
export const MISSION_REROLLS_PER_SLOT_PER_DAY = 1;
/** Sport-specific missions: chance their sport is the player's main (else a random league), and their extra draw weight when a main is set. */
export const MISSION_MAIN_LEAGUE_PROB = 0.7;
export const MISSION_SPORT_WEIGHT = 2;
/** "Hit an underdog" mission: smallest winning price (American odds). */
export const MISSION_UNDERDOG_MIN_AMERICAN = 150;
/** Main sport: XP multiplier on bet XP when every leg is in it, switches allowed per season, and the season day by which it must be set to be prize-eligible. */
export const MAIN_SPORT_XP_MULTIPLIER = 2;
export const MAIN_SPORT_SWITCHES_PER_SEASON = 1;
export const MAIN_SPORT_ELIGIBLE_BY_DAY = 7;
