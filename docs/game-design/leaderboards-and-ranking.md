# Leaderboards and ranking

Source of truth: `packages/core/src/leaderboard.ts`, `packages/core/src/season.ts`, `packages/db/src/repo/leaderboard.ts`, `apps/web/src/lib/data.ts` (`getLeaderboardHub`), `apps/web/src/lib/leaderboard-params.ts`,Everything lives on one page, `/leaderboard` (ADR 0007), chosen by three URL params. Every combination works; nothing is stored, boards are computed live from wallets and bets. **Profit** boards ignore contest bets (`wallets.contest_id is null`); the **Skill** board counts contest bets too (it measures judgment, not coins).

## The hub: metric x period x scope

| Param | Values | Default |
|---|---|---|
| `metric` (sub-tab) | `profit`, `skill`, `xp` | `profit` |
| `period` | `week` (Mon-Sun ET), `month` (the season), `year` (calendar year ET); `all` (all time) for `xp` only | `month` |
| `scope` | `all`, `NBA`, `NFL`, `following`, `group:<id>` | `all` |

Invalid values fall back to the default per field. Old links still work: `period=season` means `month`, `?league=NBA|NFL` means `scope=NBA|NFL` (an explicit `scope` wins). `following` is shown (and honoured) only when signed in and lists **you plus everyone you follow**; `group:<id>` is honoured only for groups you belong to (otherwise `all`). League scope is not a player filter but narrows which bets count; following/group scopes narrow the players. Group pages show a compact top 5 (`GROUP_BOARD_PREVIEW_SIZE`) of the month's profit board and link to `/leaderboard?scope=group:<id>`.

## XP board (progression.md section 11)

Metric `xp` ranks players by **XP earned in the window** (`getXpBoardRows` sums `xp_entries` by `created_at`; all time = whole ledger). `year` and `all` map to each other when the metric changes (XP has all time instead of year). Scopes: all, following, group; league scope is not offered (a league scope on an XP URL falls back to all). Everyone with XP > 0 is ranked, competition ranking (1,2,2,4) via `rankXp`; ties break by user id. The page says "XP boards reward activity; coin boards decide prizes". Rewards, granted by the tick at period close: weekly top 10 get the "Grinder of the Week" title for the next week, the monthly top 3 get the Marathon frame. XP never feeds the coin boards, odds or prizes.

## Profit boards at a glance

| Period | Scope | Score | Eligibility (settled bets) | Resets |
|---|---|---|---|---|
| **Month** | all / following / group | Net profit incl. open stakes at cost | 10 | 1st of month, 00:00 New York |
| **Month** | NBA or NFL | Realized profit on season bets whose legs are **all** in that league | 10 | Monthly |
| **Week** | any | Realized profit on bets of the current season that **settled** this Mon-Sun week (league: all legs in the league) | 5 | Monday 00:00 New York |
| **Year** | all / following / group | Sum over the year's months of each season wallet's profit | 50 | 1 January, 00:00 New York |
| **Year** | NBA or NFL | Realized profit on season bets settled in the year, all legs in the league | 50 | Yearly |

There is no all-time board today.

eague view** (season view only). There is no all-time board today.

## Formulas

### Season (and group)

```
profit = balance + openStakes - granted
```

- `balance`: wallet balance. `openStakes`: sum of stakes of bets still `open`, counted **at cost**. `granted`: start bankroll plus all allowance credited so far.
- Algebraically `profit = sum(payout - stake)` over settled bets, i.e. realized net winnings. Open bets contribute 0. The daily allowance cancels out (it raises balance and granted equally), so crediting delays do not change anyone's profit.
- A player appears on a season board only if they have a wallet that season (any activity).

### Year (profit)

```
yearProfit = sum over the year's months of (balance + openStakes - granted) of that month's season wallet
```

- Season wallets only (contest wallets never count). Closed months use their final wallet, the current month is live. A month with no wallet contributes 0 (not negative), so late joiners and skipped months are not penalized: the equal daily allowance cancels within each month.
- `settledBets` for eligibility counts won/lost/push season bets placed from those wallets. Ranked with `rankYearProfit` (`rankPeriodScores` with `YEAR_MIN_SETTLED_BETS`).
- With a league scope the year board falls back to realized profit (as the weekly/league boards) because open stakes cannot be attributed to a league.

### Weekly and league (period boards)

```
profit = sum(coalesce(payout, 0) - stake)  over bets with status in (won, lost, push)
```

- Realized only: open stakes are ignored. A lost bet contributes `-stake`; a push contributes 0.
- Weekly scope: `settled_at` in `[Monday 00:00 ET, next Monday 00:00 ET)`. A bet **placed** in an earlier week counts in the week it settles. Weeks are 7 calendar days (167 or 169 hours around DST).
- A week that crosses two months only counts bets of the **current month's season** (wallets are per season), so early-month weekly boards miss the previous month's bets that settled after midnight.
- League scope: every leg of the bet is in the chosen league. A mixed NBA + NFL parlay is on neither league board.
- Void bets are excluded from both profit and the eligibility count.

## Skill ("Sharpness"), ADR 0007

Rewards being right **relative to the price**, independent of stake size, bet volume or one lottery ticket.

- Unit: the **leg** (a single is one leg, each parlay leg separately) with its stored no-vig probability `p` (`bet_legs.implied_prob_no_vig`) and result `won` (1) / `lost` (0). Push and void legs, and legs of open bets, are excluded.
- **Dedupe:** per (player, selection) only the **earliest placement** counts, so re-betting a pick (even later, at a different price or in a later period) cannot inflate the score. Dedupe happens before the period filter.
- **Clamp** `p` to [`SKILL_P_MIN`, `SKILL_P_MAX`] = [0.05, 0.95] so extreme long shots cannot dominate.
- **Score** `z = sum(o - p) / sqrt(sum p(1 - p))` over the period's graded, deduped legs (`o` = 1 if won). Shown as **Sharpness** (z to one decimal, e.g. +1.4) with "Hit rate X% vs market Y%" (X = legs won / legs, Y = mean clamped `p`) and the graded leg count. z needs more evidence before ranking someone high: 3-for-3 on even money scores +1.7, a 72-48 record over 120 even-money legs +2.2.
- **Period** = the bet's `settled_at` in the week / month / year window (same windows as profit boards). **Scope**: league = legs on that league's events (a mixed parlay's legs each count in their own league); following / group list every member of the set, with zero legs shown as unranked.
- **Eligibility** (graded legs): `SKILL_MIN_LEGS` = 30 (month, year), `SKILL_MIN_LEGS_WEEK` = 15.
- **Ordering:** eligible first; z descending, **compared at the displayed one-decimal precision** (so equal-looking Sharpness shares a rank); legs descending; user id. Competition ranking (1,2,2,4). Implemented by `sharpness` / `rankSkill` in `leaderboard.ts`; SQL aggregation (`getSkillRows`) returns n, wins, sum p, sum p(1-p) per player.
- Contest and season bets both count. Pool picks do not (no legs).
- The simulated feed has little exploitable edge, so scores cluster near 0 until real odds arrive. Expected.

## Season-prize UI (display only)

On the default view (Profit, Month, All) the hub shows the season-prize banner, a "Season ends in N days" line, a podium for the top three at every screen size (the desktop table starts at rank 4, so the top three are not repeated), dashed prize-line dividers after rank 10 and rank 100 (`SEASON_PRIZE_LINES`), and the viewer's row pinned at the bottom on mobile when they are below the top 10 or unranked (highlighted in place on desktop). The Board shows the same prize and a "Your standing" card from the same season board (`getSeasonStanding`): rank of ranked players, season profit, profit gap to the next line (`nextPrizeLine`), and days left. Unranked players see "Settle N more bets to get ranked." Other metric/period/scope views are unchanged. Nothing here changes ranking or pays anything.

## Eligibility and "unranked"

| Fact | Detail |
|---|---|
| Counted | `won`, `lost`, `push` settled bets. `void` and `open` do not count |
| Season / league / group minimum | `LEADERBOARD_MIN_SETTLED_BETS` = 10 |
| Year profit minimum | `YEAR_MIN_SETTLED_BETS` = 50 |
| Skill minimum | Graded legs, not bets: `SKILL_MIN_LEGS` = 30, `SKILL_MIN_LEGS_WEEK` = 15 |
| Weekly minimum | `WEEKLY_MIN_SETTLED_BETS` = 5 (applies whenever the week filter is on, with or without a league) |
| Below the minimum | Listed under "unranked" (rank `null`), not hidden |
| Bet size | Irrelevant. Ten 10-coin bets qualify |
| Volume above the minimum | No effect on score or rank (only a last-resort tiebreak, below) |

## Ordering and ties

Sort keys, in order: eligible first; profit descending; settled bets descending; user id ascending (deterministic only). Rank is **competition ranking** (1, 2, 2, 4): players share a rank when profit is equal, regardless of settled-bet count. The settled-bets key only orders players already sharing a rank; it does not break the tie. Ineligible rows get no rank.

Same logic (`rankStandings`, `rankPeriodScores`, `rankYearProfit`) is used for every profit board; the skill board uses `rankSkill` (see above).

## What is excluded

| Excluded | Why |
|---|---|
| Contest bets and contest wallets (profit boards only; Skill counts them) | Separate economy (ADR 0005) |
| Void bets | Refunds are not results |
| Open bets on period boards | Realized profit only |
| Pool picks | No coins involved (ADR 0006) |
| The daily allowance | Never part of a bet; cancels in `profit` |

The season profile shows the same season profit and rank, the all-time won/lost/push record (season bets only, void excluded), and the last 20 settled season bets.

## Calibration data collected for later

Stored so the Skill board (ADR 0007; z-score rather than Brier / log score) needs no migration:

| Data | Where |
|---|---|
| No-vig implied probability of the chosen side at placement | `bet_legs.implied_prob_no_vig` (computed from all selections of the market, `noVigProbabilities`) |
| Locked odds, line, side, market type, prop type, player | `bet_legs` |
| Result per leg (`won`/`lost`/`push`/`void`) | `bet_legs.result` |
| Stake, payout, placed and settled times | `bets` |
| Final scores and player stats | `events` |
| Duel results and rating before/after | `contest_entries.rating_before/after`, `final_rank`, `final_score` |

Not collected: odds history or closing lines (selections are overwritten on each sync), impressions, or pick timing relative to price moves.
