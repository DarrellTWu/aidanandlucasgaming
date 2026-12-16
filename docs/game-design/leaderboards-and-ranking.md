# Leaderboards and ranking

Source of truth: `packages/core/src/leaderboard.ts`, `packages/core/src/season.ts`, `packages/db/src/repo/leaderboard.ts`, `apps/web/src/lib/data.ts` (`getLeaderboard`), ADR 0002 (and its weekly/league addendum).

All boards ignore **contest bets** (`wallets.contest_id is null` in every query). Season, weekly, league and group boards are computed live from wallets and bets; nothing is stored.

## Boards at a glance

| Board | Scope | Score | Eligibility (settled bets) | Resets |
|---|---|---|---|---|
| **Season** (default) | All season bets | Net profit incl. open stakes at cost | 10 | 1st of month, 00:00 New York |
| **Weekly** ("This week") | Bets of the current season that **settled** this Mon-Sun week | Realized profit | 5 | Monday 00:00 New York |
| **League** (NBA or NFL) | Season bets whose legs are **all** in that league | Realized profit | 10 (the season minimum) | Monthly |
| **Weekly + league** | Both filters | Realized profit | 5 | Weekly |
| **Group** | The season board restricted to the group's members | Same as season | 10 | Monthly |

Group boards have **no weekly or league view** (season view only). There is no all-time board today.

## Formulas

### Season (and group)

```
profit = balance + openStakes - granted
```

- `balance`: wallet balance. `openStakes`: sum of stakes of bets still `open`, counted **at cost**. `granted`: start bankroll plus all allowance credited so far.
- Algebraically `profit = sum(payout - stake)` over settled bets, i.e. realized net winnings. Open bets contribute 0. The daily allowance cancels out (it raises balance and granted equally), so crediting delays do not change anyone's profit.
- A player appears on a season board only if they have a wallet that season (any activity).

### Weekly and league (period boards)

```
profit = sum(coalesce(payout, 0) - stake)  over bets with status in (won, lost, push)
```

- Realized only: open stakes are ignored. A lost bet contributes `-stake`; a push contributes 0.
- Weekly scope: `settled_at` in `[Monday 00:00 ET, next Monday 00:00 ET)`. A bet **placed** in an earlier week counts in the week it settles. Weeks are 7 calendar days (167 or 169 hours around DST).
- A week that crosses two months only counts bets of the **current month's season** (wallets are per season), so early-month weekly boards miss the previous month's bets that settled after midnight.
- League scope: every leg of the bet is in the chosen league. A mixed NBA + NFL parlay is on neither league board.
- Void bets are excluded from both profit and the eligibility count.

## Eligibility and "unranked"

| Fact | Detail |
|---|---|
| Counted | `won`, `lost`, `push` settled bets. `void` and `open` do not count |
| Season / league / group minimum | `LEADERBOARD_MIN_SETTLED_BETS` = 10 |
| Weekly minimum | `WEEKLY_MIN_SETTLED_BETS` = 5 (applies whenever the week filter is on, with or without a league) |
| Below the minimum | Listed under "unranked" (rank `null`), not hidden |
| Bet size | Irrelevant. Ten 10-coin bets qualify |
| Volume above the minimum | No effect on score or rank (only a last-resort tiebreak, below) |

## Ordering and ties

Sort keys, in order: eligible first; profit descending; settled bets descending; user id ascending (deterministic only). Rank is **competition ranking** (1, 2, 2, 4): players share a rank when profit is equal, regardless of settled-bet count. The settled-bets key only orders players already sharing a rank; it does not break the tie. Ineligible rows get no rank.

Same logic (`rankStandings`, `rankPeriodScores`) is used for all four boards.

## What is excluded

| Excluded | Why |
|---|---|
| Contest bets and contest wallets | Separate economy (ADR 0005) |
| Void bets | Refunds are not results |
| Open bets on period boards | Realized profit only |
| Pool picks | No coins involved (ADR 0006, in progress) |
| The daily allowance | Never part of a bet; cancels in `profit` |

The season profile shows the same season profit and rank, the all-time won/lost/push record (season bets only, void excluded), and the last 20 settled season bets.

## Calibration data collected for later

Stored today so a Brier / log-score "sharpness" board (Phase 4, ADR 0002) needs no migration:

| Data | Where |
|---|---|
| No-vig implied probability of the chosen side at placement | `bet_legs.implied_prob_no_vig` (computed from all selections of the market, `noVigProbabilities`) |
| Locked odds, line, side, market type, prop type, player | `bet_legs` |
| Result per leg (`won`/`lost`/`push`/`void`) | `bet_legs.result` |
| Stake, payout, placed and settled times | `bets` |
| Final scores and player stats | `events` |
| Duel results and rating before/after | `contest_entries.rating_before/after`, `final_rank`, `final_score` |

Not collected: odds history or closing lines (selections are overwritten on each sync), impressions, or pick timing relative to price moves.
