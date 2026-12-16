# ADR 0008 — Advanced bet types: SGP, teasers, round robins, futures, live betting, Close bet

Status: accepted (engine built 2026-12-16; UI follows). Extends ADR 0002 (bankroll/ranking), ADR 0004 (props) and the
domain contract in `packages/core/src/types.ts`. All coins are play money; none of these can be bought, and nothing
is called "cash out" (PRINCIPLES.md).

## Decisions

### Bet model
- `bets.kind`: `standard` (single/parlay), `sgp`, `teaser`, `future`. A text column typed in TypeScript (`BetKind`), not a Postgres enum, so a new kind is not a migration.
- `bets.status` gains `closed` (settled early by the player); `ledger_kind` gains `bet_close`. Migration `0006_advanced_bet_types`.
- A round robin is **not** a bet: it is a `bet_groups` row (N selections, k legs per parlay, stake per parlay) and `bets.group_id` on each child parlay. Children are ordinary `standard` bets with their own stake, ledger entries and settlement. Keeping the parent out of `bets` means leaderboards, open-stake sums and ledger integrity need no special case (no double counted stake).
- Futures are a `bets` row (`kind = future`, no legs) plus one `bet_futures` row naming the pick; markets live in `futures_markets` / `futures_selections`. They share no code path with event legs, so skill, tail and league-board queries never see them.
- `markets.live` (in-play flag) and `markets.player_team` (home/away for props, needed for SGP correlation).
- Grading is by kind (`settleBetOfKind`): standard unchanged; SGP pays its **locked** price when every leg wins, any loss loses, any push/void leg refunds the stake (the joint price no longer applies and re-pricing at settlement would need the leg metadata); teaser by tier table.

### 1. Same-game parlays
- Slip mode `sgp`: 2 to 6 legs, **all on one game** (`MAX_SGP_LEGS = 6`). Normal parlays keep `duplicate_event`.
- **Pricing is closed form, deterministic and cheap** (no Monte Carlo at request time). Each leg is a threshold on a latent standard normal built from the simulated model, where final margin and final total are independent normals (the provider's model, mirrored in `SGP_MODEL`; a test pins the two together):
  - moneyline/spread: loads on margin (+1 home, -1 away); total: loads on total (+1 over, -1 under);
  - player prop: loads on his team's score with correlation `SGP_PROP_SCORE_CORR[stat]` (derived from the provider: stat sensitivity to team score versus individual noise), split into margin and total by their SDs; away team flips the margin sign; under flips everything.
  - pair correlation = dot product of loadings. Joint probability of a pair comes from the tetrachoric series (`bivariateJointProbability`, exact Frechet bounds at |rho| >= 0.995). The joint of all legs is the independent product times the product of pairwise joint/independent ratios, capped at the least likely leg.
  - price = product of leg decimals / max(1, joint/independent) x (1 - `SGP_EXTRA_MARGIN` 5%). **Negative correlation is never rewarded** (factor floored at 1): a conservative house choice, noted as a knob. Prices under `SGP_MIN_DECIMAL` (1.05) are refused (`price_too_short`).
  - Consequences in the current model: ML/spread vs total are independent (rho 0); a team's ML vs its star's points over about +0.19 (NBA) / +0.58 (NFL QB); total over vs star over about +0.27 (NBA) / +0.44 (NFL QB). The table of base values is `SGP_MODEL`, `SGP_PROP_SCORE_CORR` in `tuning.ts`; derivation in `docs/game-design/betting.md`.
- **Forbidden combinations** (`sgpPairIssue`): both sides of one market or the same selection twice; moneyline + spread on the **same** side (one implies the other: cover => win for a favourite, win => cover for an underdog, so it is the harder leg priced twice: `redundant_legs`); moneyline on X + spread on the other side Y when Y lays points or is pick'em (Y covering means Y wins: `contradictory_legs`). ML on X + the other side getting points is a legal "middle" (negatively correlated, priced as a plain parlay). Unknown player team: refused.
- SGP bets are not tailable and not closable (the joint price has no per-leg fair value).

### 2. Teasers
- 2 to 6 legs, spreads and totals only, distinct games, **one league** per teaser. Lines move in the bettor's favour: NFL 6 points, NBA 4 (`TEASER_POINTS`): spread +points on the picked side, over total -points, under +points.
- Payout is a fixed table by number of legs that count (`TEASER_PAYOUT_AMERICAN`, per league). Tables are calibrated so that even the easiest leg type (NFL total at +6, about 72.6% to cover) has expected return below 1 at every tier; the NBA table is richer because 4 points is worth less on its distributions.
- Settlement: any loss loses; pushed/void legs drop out and the bet pays the tier for the remaining winners; one winner left or all pushes refunds the stake; all void is `void`.
- The client sends legs at their **current** line/odds (stale boards fail as usual); the server stores the teased line on the leg, so grading uses `gradeLeg` unchanged.

### 3. Round robins
- 3 to 8 selections (distinct games), "by k" for k = 2..N-1, one stake per parlay; total debit = stake x C(N,k) (max 70 parlays). Placed atomically: one balance check, one transaction, or nothing. Each child settles independently (some legs lose, some parlays still win).
- Group summary: `getBetGroup` / `listBetGroupsForUser` (total stake, total payout, open count, settled when no child is open).

### 4. Futures
- One market per league per book month: "Most wins this month" with all 16 teams. Winner = most wins over games that **start** in the month (book timezone), cancelled games excluded, ties broken by point differential, then team name. It settles once the month is over and every game is final or cancelled, directly from the simulated results (no separate result feed).
- Price: per-team win totals (current wins + Poisson-binomial of remaining games), probability of finishing top with ties split, normalised, times `FUTURES_OVERROUND` 1.20, floored at `FUTURES_MIN_PROB`. Recomputed as games finish, so prices move through the month. Betting closes `FUTURES_CLOSE_DAYS_BEFORE_END` (7) days before month end and stored prices freeze then.
- Season wallet only (contest wallets are tied to event windows); never in a parlay (not selections of events); not closable; not tailable; not on league boards.

### 5. Live betting
- Provider exposes `event.live` (score, `elapsed`, period, clock) for live events. The score path is deterministic from the final score: each side's final score is distributed over the game's steps by seeded weights, so the live score is monotone and ends exactly on the final.
- Live **moneyline** and **total** are priced from current score and remaining time (normal approximation: remaining margin ~ N(expected margin x r, sd x sqrt(r)), total likewise), vig 4.5%, prices bucketed to 5 s so a quote is reproducible. Markets carry `live: true`, suspend in the last 5% of the game, and spreads/props stay suspended in play.
- **Bet delay as re-derivation:** the client sends the price it saw and `quotedAt`. The server rejects a quote older than `LIVE_MAX_QUOTE_AGE_MS` (5 s) or from the future (`quote_stale`), re-derives the price at `now` from the provider, and accepts only if odds and line are identical (else `odds_changed`/`line_changed` with the current values). The stored board is refreshed from the provider first, so the check never trusts a stale row. Live bets are singles (moneyline or total) and settle normally; `bets.is_live` marks them. Contest wallets work (same eligibility rules).

### 6. Close bet
- Open `standard` single or parlay (including round robin children and contest bets until the contest ends): `value = floor(stake x product(won legs' decimal) x product(open legs: decimal x fair prob) x (1 - CLOSE_MARGIN))`, `CLOSE_MARGIN` 5%, fair probability clamped to [0.01, 0.99]; pushed/void legs drop out. Fair probability: pregame, the posted market's no-vig price when the held line is still on the board, else the model; in play, the live model at the held line; props in play are unpriced (closing refused).
- One-click: the server re-derives the value at `now`; an optional `expectedValue` guards against a moved price (`value_changed` returns the new value). Idempotent and concurrency-safe: the bet row update is conditional on `status = 'open'`, so a second/parallel close pays nothing.
- Ledger `bet_close` (+payout); bet `closed` with `payout`. Leaderboards: `closed` counts as settled for profit and eligibility; **skill excludes** closed bets (skill uses only `won/lost/push` bets with graded legs), teaser legs, and futures.
- Language: "Close bet" everywhere; never "cash out".

## Alternatives considered
- Monte Carlo for SGP pricing: forbidden at request time; the closed form is cheap enough to run per quote.
- Re-pricing an SGP when a leg pushes: needs per-leg team metadata and a second pricing pass at settlement; refunding is simpler and rare (the simulated feed uses half-point lines; voids come from cancellations and player DNP).
- Storing the round robin as a parent `bets` row: double counts stakes in every aggregate.
- Futures as event-less markets inside `markets`: `bet_legs` requires an event and a selection; a separate path keeps every event query unchanged.

## Consequences / gaps
- UI built (slip modes, Live now, Futures, Close bet, round robin cards; see `docs/game-design/betting.md` "UI"). Engine API: `apps/web/src/server/bet-services.ts`, actions `apps/web/src/app/bet-actions-v2.ts`, schemas in `apps/web/src/lib/schemas.ts`.
- Feed items are recorded for notable wins of SGP, teaser, round robin and futures bets; closed bets never produce feed items or "win" achievements.
- Live bets need a recent provider snapshot; with a real provider this becomes a rate/cost concern (ADR 0003).
- No teaser/SGP/round robin odds boosts, no if-bets, no live parlays.
