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
