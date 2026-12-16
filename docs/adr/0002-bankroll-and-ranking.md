# ADR 0002 — Bankroll model and ranking metric (MVP)

Resolves the first two open questions in PRINCIPLES.md for the MVP. Revised 2026-12-16 per owner direction: no bet caps; daily coin refresh.

## Time boundaries
- Days and seasons use **America/New_York** time (US sports nights would otherwise straddle a UTC day boundary).
- **Season = calendar month.** Leaderboards reset each season; everyone starts equal.

## Bankroll: fixed daily allowance
- Every player starts a season with **10,000 coins** (`SEASON_START_BANKROLL`) and receives exactly **1,000 coins** (`DAILY_ALLOWANCE`) for each later calendar day of the season (New York time). The amount is the same for everyone, regardless of balance or activity.
- Missed days accrue: on first activity after a gap the player is credited every allowance owed. Someone who joins on the 10th is backfilled to the same total as everyone else, so on any given day all players have been granted the same number of coins (`seasonGrantedThrough(season, day)`).
- Credits are automatic (no "claim" button, no streak mechanics) and recorded as `daily_topup` ledger entries (the initial 10,000 is a `season_grant` entry). Balances are never capped or reset; winners keep their stack.
- A new season starts a fresh wallet.
- Coins come only from the allowance, payouts and refunds. Money can never buy coins, odds or rank.

## No caps
- **No maximum stake** (other than your balance) and **no maximum payout.** Long-shot parlays hitting is part of the thrill we are displacing from real-money betting.
- Minimum stake: 10 coins (avoids spam bets).

## Ranking: season profit
- **Score = net profit = balance + open stakes (at cost) − total coins granted this season** (start bankroll + all daily allowances). Because grants are equal for everyone on a given day, ranking by profit is equivalent to ranking by balance + open stakes; the allowance never counts as winnings, and busting is never a dead end.
- **Eligibility:** at least 10 settled bets in the season to be ranked.
- **Calibration track (Phase 4, data collected now):** each leg stores the implied no-vig probability at placement, so a Brier/log-score "sharpness" board can come later without migrations.

## Addendum (2026-12-16): weekly and per-league boards

The season board above stays the headline ranking. Two additional views are computed from the same season's data
(`getPeriodLeaderboardRows` in `packages/db`, ranking in `rankPeriodScores` in `packages/core`):

- **Weekly board ("This week")**: weeks run Monday 00:00 to the next Monday 00:00 America/New_York (`weekBounds`;
  weeks are 7 calendar days, so a DST week is 167 or 169 hours). A bet belongs to the week in which it **settled**
  (`settled_at` in `[start, end)`), so a week's score is final once the week ends. Weekly score =
  `sum(payout - stake)` over the player's bets of the current season that settled that week with status
  `won`, `lost` or `push` (a lost bet has payout 0; a push nets 0). **Eligibility: at least 5 such bets**
  (`WEEKLY_MIN_SETTLED_BETS`). Bets placed in an earlier week but settled this week count in this week. A week
  that straddles two months only counts bets from the current month's season (wallets are per season).
- **League board (NBA / NFL)**: profit over settled (`won`/`lost`/`push`) bets of the season whose legs are **all** in
  that league (a mixed NBA+NFL parlay is on neither league board). Same formula and the season minimum of 10
  settled bets. Weekly and league filters combine (weekly minimum of 5 applies).
- Unlike the season board, these views are **realized profit only**: open stakes are ignored, and the daily
  allowance cannot enter because it is never part of a bet. `void` bets (refunds) are excluded from both profit
  and the eligibility count, as on the season board.
- Ordering and ties are the same as the season board: eligible first, profit descending, settled bets descending,
  user id; competition ranking (1,2,2,4).
- Group boards are unchanged (season view only).

