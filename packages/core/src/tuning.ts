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
