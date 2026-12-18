# Design Principles

Decisions should be checked against these. The owner steers the balance between engagement and player wellbeing case by case (2026-12-18); when a tactic trades one against the other, lay out the trade-off rather than rejecting it up front.

## North star
The mission is to **maximize engagement** (users, time on platform, referrals into the circle), not subscriptions. Engagement displaces real-money gambling.

## Hard rules (the core ethic)
These three are binding and not up for case-by-case trade-offs (owner, 2026-12-18).
- No real-money wagering, ever. No cash-out of play money or of any in-game currency.
- No pay-to-win: money buys the subscription, never bankroll, odds, or ranking advantage. (Subscription is flat; no loot boxes, no "top-up" packs.) This applies to the free tier too: free players are never disadvantaged on odds, bankroll fairness, or leaderboard eligibility in a way that money can fix.
- Prizes are experiences and recognition, not cash or cash equivalents (also keeps the product clear of gambling regulation — verify with counsel before launch).

## Design commitments
- **It must be winnable.** Bankroll resets/seasons so a bad stretch never permanently locks someone out. Leaderboard seasons give everyone a fresh start.
- **Fun first.** The wild bets (parlays, props, same-game parlays) are the point; they must feel great, with realistic odds and slips.
- **Social.** Friends, groups, rivalries, and public track records are core, not an add-on.
- **Transparent economics:** free tier plus a simple subscription, clear pricing, easy cancel. The subscription must be compelling enough to sustain the business without being pay-to-win.
- **Brand:** the current name is a placeholder; a brand built to maximize engagement comes later.

## Open questions
- Bankroll model: periodic allowance vs. season reset vs. earn-based? How to prevent bankroll inflation/grinding? **Resolved for the MVP by ADR 0002** (monthly seasons, 10,000 start, fixed +1,000/day for everyone, profit subtracts coins granted; revised by owner to remove caps). Contest and pool play use separate isolated state (ADR 0005, ADR 0006).
- Ranking metric: ROI, profit, Brier/log score, or a blend? How to handle volume and parlay variance fairly? **Resolved for the MVP by ADR 0002** (season profit with a settled-bet minimum; calibration stored for later). Variance fairness is still an open tension (see `docs/game-design/README.md`); contests rank on final balance (ADR 0005) and pools on picks (ADR 0006).
- Odds source: licensed odds-data providers vs. an in-house market-maker vs. peer-to-peer pricing. **Partly resolved by ADR 0003** (provider interface with a simulated provider now; real provider and licence still awaiting the owner). Player props: ADR 0004.
- Prize logistics and legal structure (sweepstakes/contest law varies by state) — needs legal review.
- Free tier philosophy: what does it include, and what makes the subscription compelling without being pay-to-win (cosmetics, social features, analytics, early access, extra prize eligibility?)
- How do we measure engagement (DAU/MAU, session time, referrals) and what do we do with it? **Partly resolved by ADR 0010:** we measure time on site and bets with first-party, throttled pings into our own database (no third-party trackers) and show the numbers to the player first. Still open: aggregate product metrics (DAU/MAU, referrals) and what we do with them.
- Brand/name: research and testing for maximum engagement.
