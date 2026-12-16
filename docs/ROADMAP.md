# Roadmap

## Phase 0 — Foundations (current)
- [x] Vision, principles, scope
- [x] Choose stack (ADR 0001: TypeScript, Next.js, Postgres, Better Auth)
- [ ] Choose odds data source and review licensing/costs (strategy in ADR 0003; simulated provider in use, real provider awaits the owner)
- [ ] Brand/name exploration (current name is a placeholder)
- [ ] Define free-tier vs. subscription philosophy (no pay-to-win)
- [ ] Legal review: contest/sweepstakes law, age gating, subscription terms

## Phase 1 — MVP: bet & climb
- [x] Accounts, auth, age gate
- [x] Play-money bankroll (monthly season, fixed daily allowance; ADR 0002)
- [x] Odds feed for 1–2 sports (NFL, NBA; simulated provider): moneyline, spread, total
- [x] Bet slip, settlement engine, bet history
- [x] Monthly season leaderboard

## Phase 2 — The exciting stuff
- [x] Parlays, [x] player props, [ ] same-game parlays, [ ] live betting
- [x] Weekly and sport-specific (league) leaderboards, [ ] all-time leaderboard
- [x] Friends & private groups, [x] shareable settled bets (open picks via opt-in sharing)

## Phase 2b — Competitions & social loops (see FEATURES.md)
- [x] Contests engine (ADR 0005): head-to-head duels with ratings/tiers, tournaments, group tournaments
- [x] Tail/fade, activity feed, reactions, follow top players
- [x] Achievements, season recap, duel tiers
- [x] Survivor, pick'em/confidence pools, prop pick'em (ADR 0006)
- [ ] Same-game parlays, live betting, futures, teasers/round robins, close-bet
- [ ] Knockout brackets, group leagues with weekly matchups + playoffs
- [ ] Notifications, squares, cosmetics

## Phase 3 — Business & prizes
- Free tier + flat subscription billing
- Prize program for leaderboard leaders (experiences, player meetups)
- Healthy-play tooling (limits, summaries, breaks) — **built early (ADR 0010)**; still to decide: coin/loss-based limits, notification opt-ins

## Phase 4 — Expansion
- More sports/leagues, calibration-based ranking, track-record profiles
- Broader prediction-market categories
