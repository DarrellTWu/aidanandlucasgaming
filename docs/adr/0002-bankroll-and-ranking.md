# ADR 0002 — Bankroll model and ranking metric (MVP)

Resolves the first two open questions in PRINCIPLES.md for the MVP. Revised 2026-12-16 per owner direction: no bet caps; daily coin refresh.

## Time boundaries
- Days and seasons use **America/New_York** time (US sports nights would otherwise straddle a UTC day boundary).
- **Season = calendar month.** Leaderboards reset each season; everyone starts equal.

## Bankroll: daily top-up
- The first time a player is active on a given day, their balance is **topped up to 10,000 coins** (`DAILY_BANKROLL`) if it is below that. Balances above 10,000 are kept — winners ride their stack.
- Top-ups are automatic (no "claim" button, no streak mechanics) and recorded as `daily_topup` ledger entries.
- A new season starts a fresh wallet at 10,000.
- Coins come only from top-ups, payouts and refunds. Money can never buy coins, odds or rank.

## No caps
- **No maximum stake** (other than your balance) and **no maximum payout.** Long-shot parlays hitting is part of the thrill we are displacing from real-money betting.
- Minimum stake: 10 coins (avoids spam bets).

## Ranking: season profit
- **Score = net profit = balance + open stakes (at cost) − total coins granted this season** (initial 10,000 + all top-ups). A top-up keeps you playing but counts against your score, so busting is never a dead end and never free.
- **Eligibility:** at least 10 settled bets in the season to be ranked.
- **Calibration track (Phase 4, data collected now):** each leg stores the implied no-vig probability at placement, so a Brier/log-score "sharpness" board can come later without migrations.
