# ADR 0002 — Bankroll model and ranking metric (MVP)

Resolves the first two open questions in PRINCIPLES.md for the MVP. Expected to evolve.

## Bankroll: monthly seasons, fixed grant, visible rebuys

- Each calendar month is a **season**. Every player starts each season with **10,000 coins**. Nothing carries over; everyone starts equal → always winnable, no grinding, no inflation.
- Coins can only come from the season grant, bet payouts/refunds, and **rebuys**.
- **Rebuy:** if your balance plus open stakes is below 100 coins you may rebuy back to 10,000. Rebuys are free (never purchasable) and **unlimited**, so nobody is locked out — but each rebuy counts against you on the leaderboard (below). Being broke is never a dead end.
- Money can never buy coins, rebuys, odds boosts, or rank.

## Ranking: season profit, with eligibility and a calibration track

- **Primary leaderboard score = net profit** = `balance + open stakes(at cost) − 10,000 × (1 + rebuys)`. Simple, legible, mirrors "being right at a price".
- **Eligibility:** at least 10 settled bets in the season to appear on the ranked board (shown as "unranked" otherwise). Prevents one lucky parlay from topping the board.
- **Max stake per bet = 10% of the season starting bankroll (1,000 coins)** and per-parlay payout cap of 100,000 coins. Bounds variance so skill dominates over one lottery ticket.
- **Calibration track (Phase 4, data collected now):** every leg stores the implied no-vig probability at placement, so we can later compute Brier/log scores and a "sharpness" board without migrations.

## Why not ROI or pure Brier?

ROI rewards tiny volume; pure Brier ignores price (and the fun is in the price). Profit + eligibility + stake cap is the simplest defensible MVP; the calibration board adds the rationalist angle once we have data.
