# Betting

Source of truth: `packages/core/src/{types,slip,grading,odds,props}.ts`, `apps/web/src/server/services.ts`, `packages/odds/src/simulated.ts`.

## Bet types

| Type | Market | Selections | Line | Notes |
|---|---|---|---|---|
| Moneyline | `moneyline` | home / away | none | Tie (NFL only) is a push for both sides |
| Spread | `spread` | home / away | Points applied to that side (home -3.5 means home favored) | Whole-number lines can push |
| Total | `total` | over / under | The game total, always x.5 in the simulated feed | Cannot push in the simulated feed |
| Player prop | `player_prop` | over / under | Stat line, always x.5 in the simulated feed | One market per (event, stat, player). Stats: NBA `points`; NFL `pass_yds`, `rush_yds` |
| Single | any one selection | | | 1 leg |
| Parlay | 2 to 10 selections | | | Payout multiplies the decimal odds of all legs. Each leg on a different event |

Odds are American and never in (-100, 100). Decimal conversion: positive `1 + a/100`, negative `1 + 100/|a|`.

## Slip rules

| Rule | Value / behaviour | Error code |
|---|---|---|
| Stake is a whole number | Integer coins | `stake_not_integer` |
| Minimum stake | 10 coins (`MIN_STAKE`) | `stake_too_low` (carries `min`) |
| Maximum stake | None. Must not exceed balance | `insufficient_balance` |
| At least one leg | | `no_legs` |
| Max legs | 10 (`MAX_PARLAY_LEGS`) | `too_many_legs` (carries `max`) |
| One selection per event | No same-game parlays; also blocks prop + game line, or two props, on one event | `duplicate_event` |
| Event exists | | `event_not_found` |
| Event not started | Event must be `scheduled` and `startsAt` in the future | `event_started` |
| Selection exists | The server derives each leg's event from the stored selection; a client `eventId` that disagrees is rejected | `selection_not_found` |
| Market open | Status `open`. Markets are suspended while a game is live | `market_unavailable` |
| Line unchanged | Leg's line must equal the current stored line exactly | `line_changed` (carries current odds and line) |
| Odds unchanged | Leg's odds must equal the current stored odds exactly. No tolerance or "accept odds change" window | `odds_changed` (carries current odds and line) |

Contest-only refusals (carried as `code` on a failed placement, not as slip errors): `contest_not_found`, `not_entered`, `contest_not_started_accept` (duel not yet accepted), `contest_closed`, `ineligible_leg` (game outside the contest's window or leagues). Placement also checks the contest wallet balance.

Input hardening before the domain check (`apps/web/src/lib/schemas.ts`): ids match `[A-Za-z0-9_.:-]{1,128}`; stake integer 1 to 1,000,000,000; odds +/-100,000; line +/-1,000; 1 to 10 legs. A malformed slip returns a structured error from the closest code. Placement is rate-limited to a burst of 20 then 1 per second per user.

On success the server stores, per leg: selection, event, market type, side, odds, line, prop fields, and the **no-vig implied probability** at placement. It also stores the bet's `potentialPayout`.

## Payout

`payout = floor(stake x product of leg decimal odds)`, stake included, uncapped. Parlay vig compounds; at -110 per leg and fair 50/50 legs:

| Legs | Payout multiple | Fair multiple | Expected return per coin |
|---|---|---|---|
| 1 | 1.909x | 2x | 95.5% |
| 2 | 3.645x | 4x | 91.1% |
| 3 | 6.958x | 8x | 87.0% |
| 4 | 13.28x | 16x | 83.0% |
| 5 | 25.35x | 32x | 79.2% |
| 6 | 48.40x | 64x | 75.6% |
| 8 | 176.4x | 256x | 68.9% |
| 10 | 643.1x | 1,024x | 62.8% |

Parlay expected return = 0.9545^n (this is the simulated book's price structure, not a rule).

## Grading

`gradeLeg(leg, event)` returns `null` until the event is decided. Then `settleBet` combines legs.

| Case | Leg result |
|---|---|
| Event `cancelled` | `void` |
| Event not `final`, or scores missing | not graded yet (bet stays open) |
| Moneyline | Winner by score; **tie is a push** for either side |
| Spread | Compare `score + line` (home: `home + line - away`) to the other side; exactly 0 is a push |
| Total | Over: `home + away - line`; under: `line - (home + away)`; exactly 0 is a push |
| Player prop | Over: `stat - line`; under: `line - stat`; 0 is a push |
| Prop, event final but `playerStats` not yet delivered | Not graded yet (bet stays open) |
| Prop, stats delivered but the player/stat is missing (did not play) | `void` (refund) |
| Malformed prop leg (missing prop type, player or line) | `void` |

Settling the bet:

| Legs | Bet status | Payout |
|---|---|---|
| Any leg `lost` | `lost` | 0 |
| At least one `won`, rest `won`/`push`/`void` | `won` | `floor(stake x product of the won legs' decimals)`: pushed and void legs **drop out** of the parlay |
| No `won` legs, at least one `push` | `push` | stake returned |
| All legs `void` | `void` | stake returned |

A bet is settled only when **every** leg has a result. Settlement is idempotent (a bet settles once) and runs on the tick (cron `GET /api/cron/tick`, plus lazily on page loads).

Effects elsewhere: `push` counts toward leaderboard eligibility (settled = won/lost/push); `void` does not.

## Odds source

All odds go through the `OddsProvider` interface (ADR 0003). The only implementation today is the deterministic **simulated provider** with fictional teams (16 per league). A real provider (candidate: The Odds API) is pending owner approval; licensing for public display must be checked first.

Sync: the tick pulls events from 1 day ago to 7 days ahead, at most every 2 minutes (`SYNC_STALE_MS`). The board lists scheduled events starting now or later, 80 at most. Odds are overwritten in place on each sync: **no odds history is kept**.

### Simulated pricing

Everything is a pure function of (seed, event id, now). Values from `packages/odds/src/simulated.ts`:

| Aspect | Rule |
|---|---|
| Schedule (UTC) | NBA: 4 games every day at 00:00, 01:00, 02:00, 03:30 UTC (about 7, 8, 9, 10:30 PM New York in winter). NFL: Sunday 17:00 x2 and 20:25 x2 UTC; Monday and Friday 00:15 UTC (these fall on Sunday and Thursday night in New York) |
| Game length | NBA 2h30; NFL 3h15. Status: scheduled, live (markets suspended), final |
| Cancellation | 1 in 200 games (`CANCEL_RATE`); all bets on them void |
| NFL ties | 0.3% (`NFL_TIE_RATE`); NBA games are never tied (overtime) |
| Team strength | Random rating per team (NFL SD 4, NBA SD 5, clamped to +/-2 SD); home advantage NFL 2, NBA 2.5 points |
| Result model | Margin ~ Normal(expected margin, SD): NFL SD 13.5, NBA SD 12. Total ~ Normal(expected total, SD): NFL 44 base SD 10, NBA 224 base SD 17 |
| Moneyline | Fair home probability from the margin model, clamped to [0.10, 0.90]; times overround 1.045 (about 4.5% vig); away takes the rest of the overround; prices rounded to the nearest 5 |
| Moneyline drift | Home decimal price shifts by an integer -10..+10 cents, re-rolled every 6 hours (`ODDS_DRIFT_BUCKET_MS`), frozen from kickoff. The true win probability does not change, so drift creates small +/- EV windows |
| Spread | Home line = -(expected margin rounded to 0.5). Each side priced -110 (80%), -105 (10%) or -115 (10%) independently; mean overround 4.75% (2.4% to 7.0%) |
| Total | Line = floor(expected total) + 0.5; both sides -110 (4.76% vig) |
| Props | NBA: 3 players per team (`points`, typical means 26 / 19 / 14). NFL: QB (`pass_yds`, mean 255) and RB (`rush_yds`, mean 72). Line = floor(expected) + 0.5. Prices (-110/-110), (-115/-105) or (-105/-115) with equal probability (about 4.7% vig). Final stats follow the team's game score plus noise; NBA teammates' points never exceed the team score |
| Spread/total/prop prices and lines | Do not drift. A line or odds change shown to the player only comes from the moneyline drift or a new sync |

Measured on the simulated feed (2026-12-16 script, not committed): average overround moneyline 4.5%, spread 4.75%, total 4.76%, props 4.73%. Realized ROI of betting every selection: spread -4.4%, total -4.6%, props -4.5%.

## Not supported yet

| Feature | Status |
|---|---|
| Same-game parlays / bet builder | Not supported; blocked by `duplicate_event`. Needs correlation-aware pricing (FEATURES.md) |
| Live / in-play betting | Not supported; markets suspend at kickoff. Needs a live feed and a bet delay |
| Teasers, round robins, if-bets | Not supported |
| Futures | Not supported |
| Cash out / "Close bet" | Not supported (will be play-money only if built) |
| Odds boosts | Not supported (any boost must be free and the same for everyone) |
| Tail / fade a bet | Not supported |
| Other leagues, other prop stats (rebounds, receptions) | Not supported; a new stat is one `PropType` entry plus provider output (ADR 0004) |
| Real odds feed | Not supported; simulated only |
| Odds tolerance on the slip | Not supported; any change since the board loaded rejects the slip |
