# ADR 0005 — Contests engine (duels, tournaments)

**Context:** Owner wants every compelling competition format from sportsbooks/DFS (FEATURES.md). Duels and tournaments share one shape: a group of entrants, an identical isolated bankroll, a time window, a ranking.

## Decision

A **contest** is a time-boxed competition with its own bankroll per entrant.

- `contests`: id, kind (`duel` | `tournament`), name, createdBy (null = system), groupId (nullable: group-only), visibility (`public` | `group` | `invite`), leagues filter (nullable = all), bankroll (default 1,000), startsAt, endsAt, maxEntrants (duel = 2), status (`pending` → `open` → `live` → `final` | `cancelled`). Only duels use `pending` (until accepted); tournaments are created directly as `open` (start in the future) or `live` (already started), e.g. a flagship tournament planned after its first game kicked off.
- **Each entry is a wallet.** `wallets` gains nullable `contestId`; season wallets have `contestId = null`. Unique (userId, seasonId) where contestId is null; unique (userId, contestId) otherwise. Contest bets reference the contest wallet (`bets.contestId`), reuse the same ledger, placement and settlement code. **Season leaderboards exclude contest bets**, and contest coins never touch the season wallet — contests are free to enter and cost nothing.
- **Eligible bets:** legs only on events that start inside [startsAt, endsAt) (and match the leagues filter). Entry closes at startsAt (late entry allowed until the first eligible event starts, for tournaments).
- **Scoring:** final balance (open stakes at cost while live). Must place ≥1 bet to be ranked; non-bettors rank last ("did not play"). Ties share rank. A contest becomes `final` once its window has closed (`now >= endsAt`) and no entry has open bets. It deliberately does **not** wait for eligible events nobody bet on: waiting could stall a contest forever on a game that is never settled, and unbet games cannot change any score. (Implementation: `tickContests`; `nextContestStatus` also supports a `pendingEvents` input, which the tick does not use.) Declined and expired duels are both `cancelled` with `finalizedAt` set.
- **Duels:** created by a challenger, either to a named opponent (`invite`) or as an **open challenge** anyone can accept. `pending` until accepted; expires unaccepted at startsAt. Result: win/loss/draw (draw on equal balance or if neither bet). **Duel rating:** Elo (start 1200, K=32) stored in `duel_ratings` (rating, wins, losses, draws); tiers derived from rating: Bronze <1150, Silver <1250 (new players start here), Gold <1350, Platinum <1500, Diamond ≥1500. Open-challenge lists sort by rating proximity (matchmaking).
- **Tournaments:** system-scheduled flagship events (e.g. nightly "NBA Night", weekly "NFL Sunday Open") created by the tick job, plus user-created group tournaments. Prizes for flagship tournaments come later via the Phase 3 prize program; for now: placement badges + profile history.

## Consequences
- Knockout brackets and group "fantasy-style" leagues compose duels later (a bracket = scheduled duel rounds).
- Contest bets and season bets coexist; the bet slip must say which wallet a bet is for.
