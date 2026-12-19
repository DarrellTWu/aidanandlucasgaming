# Betting

Source of truth: `packages/core/src/{types,slip,grading,odds,props,sgp,teaser,roundrobin,futures,live,close}.ts`, `apps/web/src/server/services.ts`, `packages/odds/src/simulated.ts`.

## Bet types

| Type | Market | Selections | Line | Notes |
|---|---|---|---|---|
| Moneyline | `moneyline` | home / away | none | Tie (NFL only) is a push for both sides |
| Spread | `spread` | home / away | Points applied to that side (home -3.5 means home favored) | Whole-number lines can push |
| Total | `total` | over / under | The game total, always x.5 in the simulated feed | Cannot push in the simulated feed |
| Player prop | `player_prop` | over / under | Stat line, always x.5 in the simulated feed | One market per (event, stat, player). Stats: NBA `points`; NFL `pass_yds`, `rush_yds` |
| Single | any one selection | | | 1 leg |
| Parlay | 2 to 10 selections | | | Payout multiplies the decimal odds of all legs. Each leg on a different event |
| Same-game parlay (SGP) | 2 to 6 selections on **one** game | | | Correlation-adjusted price, see "Advanced bet types" |
| Teaser | 2 to 6 spread/total legs, one league | | Moved 6 (NFL) / 4 (NBA) in the bettor's favour | Fixed payout table |
| Round robin | 3 to 8 selections, every k-leg parlay | | | One stake per parlay, settled independently |
| Future | "Most wins this month", per league | one pick | | Not combinable with anything |
| Live bet | Moneyline or total of a game in play | | | Re-priced server-side |

Odds are American and never in (-100, 100). Decimal conversion: positive `1 + a/100`, negative `1 + 100/|a|`.

## Slip rules

| Rule | Value / behaviour | Error code |
|---|---|---|
| Stake is a whole number | Integer coins | `stake_not_integer` |
| Minimum stake | 10 coins (`MIN_STAKE`) | `stake_too_low` (carries `min`) |
| Maximum stake | None. Must not exceed balance | `insufficient_balance` |
| At least one leg | | `no_legs` |
| Max legs | 10 (`MAX_PARLAY_LEGS`) | `too_many_legs` (carries `max`) |
| One selection per event | Normal slips only (SGPs lift this, below); also blocks prop + game line, or two props, on one event | `duplicate_event` |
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

Effects elsewhere: `push` counts toward leaderboard eligibility (settled = won/lost/push, and `closed`); `void` does not.

Grading by bet kind (`settleBetOfKind`): `standard` as above. `sgp`: all legs won pays the price locked at placement; any lost leg loses; a pushed/void leg (no loss) refunds the stake. `teaser`: see below. `future`: settled by its market, not by legs.

## Odds source

All odds go through the `OddsProvider` interface (ADR 0003). The only implementation today is the deterministic **simulated provider** with fictional teams (16 per league). A real provider (candidate: The Odds API) is pending owner approval; licensing for public display must be checked first.

Sync: the tick pulls events from 1 day ago to 7 days ahead, at most every 2 minutes (`SYNC_STALE_MS`). The board lists scheduled events starting now or later, 80 at most. Odds are overwritten in place on each sync: **no odds history is kept**.

### Simulated pricing

Everything is a pure function of (seed, event id, now). The seed (`ODDS_SEED`) is a secret: whoever holds it can compute every result in advance (ADR 0003), so production refuses a missing, public or short seed. Event and futures ids carry a 6-hex fingerprint of the seed (`sim-nba-<fp>-2026-12-16-0`, `fut-nba-wins-<fp>-2026-12`). Values from `packages/odds/src/simulated.ts`:

| Aspect | Rule |
|---|---|
| Schedule (UTC) | NBA: 4 games every day at 00:00, 01:00, 02:00, 03:30 UTC (about 7, 8, 9, 10:30 PM New York in winter). NFL: Sunday 17:00 x2 and 20:25 x2 UTC; Monday and Friday 00:15 UTC (these fall on Sunday and Thursday night in New York) |
| Game length | NBA 2h30; NFL 3h15. Status: scheduled, live (moneyline and total re-priced in play; other markets suspended), final. A stored final or cancelled event is never rewritten by a later provider snapshot |
| Cancellation | 1 in 200 games (`CANCEL_RATE`); all bets on them void |
| Overtime and ties | A game tied after regulation goes to overtime: the winner (a coin flip) adds 2 points (NBA) or 3 (NFL) (`OT_POINTS`). NFL: 10% of regulation ties stay tied (`NFL_OT_TIE_RATE`), about 0.35% of games; NBA games never end tied |
| Team strength | Random rating per team (NFL SD 4, NBA SD 5, clamped to +/-2 SD); home advantage NFL 2, NBA 2.5 points |
| Result model | Games are played forward in scoring steps (NBA 48, one per game minute; NFL 16, four per quarter; `LIVE_STEPS`). Each step draws from a per-fixture table solved so that, over a full game, margin and total have exactly the expected value and SD the markets assume: margin NFL SD 13.5, NBA SD 12; total NFL 44 base SD 10, NBA 224 base SD 17. NBA step: each side scores 0, 2 or 3 of its own, and sometimes both add 2 (shared pace). NFL step ("drive"): at most one side scores a field goal (3) or touchdown (7), occasionally both kick a field goal. The final score is where the path ends, plus overtime. Because NFL points come in 3s and 7s, NFL totals are slightly right-skewed (pregame over about 1.5 points worse than under, within the measurement noise) |
| Moneyline | Fair home probability from the margin model, clamped to [0.10, 0.90]; times overround 1.045 (about 4.5% vig); away takes the rest of the overround; prices rounded to the nearest 5 |
| Moneyline drift | Home decimal price shifts by an integer -10..+10 cents, re-rolled every 6 hours (`ODDS_DRIFT_BUCKET_MS`), frozen from kickoff. The true win probability does not change, so drift creates small +/- EV windows |
| Spread | Home line = -(expected margin rounded to 0.5). Each side priced -110 (80%), -105 (10%) or -115 (10%) independently; mean overround 4.75% (2.4% to 7.0%) |
| Total | Line = floor(expected total) + 0.5; both sides -110 (4.76% vig) |
| Props | NBA: 3 players per team (`points`, typical means 26 / 19 / 14). NFL: QB (`pass_yds`, mean 255) and RB (`rush_yds`, mean 72). Line = floor(expected) + 0.5. Prices (-110/-110), (-115/-105) or (-105/-115) with equal probability (about 4.7% vig). Final stats follow the team's game score plus noise; NBA teammates' points never exceed the team score |
| Spread/total/prop prices and lines | Do not drift. A line or odds change shown to the player only comes from the moneyline drift or a new sync |

Measured on the simulated feed (2026-12-16 script, not committed): average overround moneyline 4.5%, spread 4.75%, total 4.76%, props 4.73%. Realized ROI of betting every selection: spread -4.4%, total -4.6%, props -4.5%.

## Advanced bet types (ADR 0008)

Source: `packages/core/src/{sgp,teaser,roundrobin,futures,live,close,normal}.ts`, `apps/web/src/server/{bet-services,futures-services}.ts`, `packages/odds/src/simulated.ts`. Knobs are in [tuning.md](tuning.md) section 12.

### Same-game parlays
All legs on one game, 2 to 6 (`MAX_SGP_LEGS`). Price = product of leg decimals / max(1, correlation factor) x (1 - 5% `SGP_EXTRA_MARGIN`), payout floored, locked at placement. Refused if the adjusted decimal is under 1.05 (`price_too_short`).

Correlation model (closed form): margin `U` and total `V` are independent standard normals (the simulated feed's model). Latent loadings per leg:

| Leg | Loads on (margin U, total V) |
|---|---|
| Moneyline / spread, home (away) | (+1, 0) ((-1, 0)) |
| Total over (under) | (0, +1) (0, -1) |
| Player prop over, team t | `c` x (+/- marginSd, totalSd) / hypot(marginSd, totalSd); sign on U is + for the home team, - for away; under flips both |

`c` = `SGP_PROP_SCORE_CORR`: points 0.325, pass_yds 0.73, rush_yds 0.47 (correlation of the stat with his team's score). `marginSd, totalSd` = `SGP_MODEL`: NBA 12 / 17, NFL 13.5 / 10. Correlation of two legs = dot product. Resulting base correlations:

| Pair | NBA | NFL |
|---|---|---|
| Moneyline / spread vs total | 0 | 0 |
| Team ML (or spread) vs own star over | +0.19 (points) | +0.58 (QB yards), +0.38 (RB yards) |
| Team ML vs opposing star over | -0.19 | -0.58 / -0.38 |
| Total over vs star over | +0.27 | +0.44 (QB), +0.28 (RB) |
| Two teammates over | +0.11 | +0.34 (QB + RB: 0.73 x 0.47) |

Joint probability of a pair uses the tetrachoric series on the legs' no-vig probabilities; the joint of many legs is the independent product times the product of pairwise ratios, capped at the least likely leg. Negative correlation is **not** rewarded (floor at 1), so middles price as plain parlays.

Forbidden: both sides of a market; same selection twice (`duplicate_selection`); ML + spread same side (`redundant_legs`); ML on X + spread on Y when Y lays points or is pick'em (`contradictory_legs`); legs from several games (`sgp_multiple_events`); props whose team is unknown. Error codes are in `SlipError`.

### Teasers
Lines move: spread +points for the picked side, over total -points, under +points. Points: NFL 6, NBA 4. All legs one league, distinct games, spreads/totals only. Payout by legs that count (stake included, floored):

| Legs | NFL | NBA |
|---|---|---|
| 2 | -120 | +130 |
| 3 | +150 | +260 |
| 4 | +240 | +500 |
| 5 | +360 | +850 |
| 6 | +520 | +1400 |

Settle: any loss loses. Pushed/void legs drop out and the bet pays the tier for the winners left; with fewer than two winners left the stake is refunded (`push`, or `void` if every leg was void). Legs are graded at their teased lines.

### Round robins
N selections (3 to 8, distinct games) by k (2 to N-1): C(N,k) parlays, `stakePerBet` each (min 10), total debit stake x C(N,k), atomic. Children are `standard` parlays tied by `bets.group_id`; each settles on its own.

### Futures: "Most wins this month"
One market per league and book month (current and next shown). Winner: most wins in games starting that month (cancelled games excluded); ties by point differential, then team name. Settles after the month's last game finishes. Price = P(finishing top) with ties split and normalised, x `FUTURES_OVERROUND` (1.20, about 17% vig), probability floor 0.4%, rounded to 5; moves as games finish. Betting closes 7 days before month end. Season wallet only; no parlays, no Close bet.

### Live betting
Live state: `elapsed`, score, period/clock. The score is the regulation path after the scoring steps completed so far; it is generated forward and never derived from the final score. Live moneyline and total are priced from the exact distribution of the remaining steps of the same process (convolution of the step table), starting from the displayed score and the same step count, so prices change only when a step completes (4.5% vig). The live total line is the half-point nearest an even over/under. Overtime is included (moneyline, spread for Close; the total with a small independence approximation). Suspended in the last 5% of the game; spreads and props stay shut. Calibration is checked in CI (`packages/odds/src/calibration.test.ts`): always over, always under, either side at random, and betting with or against the projection `score / elapsed` all return the 4.3% hold within 2.5 points (NBA) or 5 points (NFL). Placement: client sends price and `quotedAt`; rejected if the quote is over 5 s old (`quote_stale`) or the re-derived price/line differ (`odds_changed` / `line_changed`, with the current values). Live bets are singles and settle normally.

### Close bet
Open `standard` single/parlay (also round robin children, contest bets until the contest ends): `floor(stake x product(won legs' decimal) x product(open legs' decimal x fair prob) x 0.95)`. Fair prob: posted no-vig price pregame, live model in play (clamped 1% to 99%); props in play are unpriced. Unavailable if a leg lost, a leg is unpriced, all legs are decided, or the value is under 1 coin. Ledger `bet_close`; status `closed`. SGPs, teasers, futures cannot be closed. Counts for profit and eligibility; excluded from skill.

### UI (how the advanced types appear)
- **Slip modes.** A segmented control in the slip: Parlay (single with one pick, parlay with 2+; one pick per game), Same game, Teaser, Round robin. The board stays one pick per game, except in Same game mode, where several picks from one game stack. Switching to Same game keeps only the game you picked from last; switching back keeps your latest pick per game. The slip says plainly how many picks were removed. A pick from another game while in Same game mode starts a new same-game slip (also stated). Modes are always selectable; the slip explains what is missing (for example "Add 1 more pick from this game").
- **Same game.** Live price from the server quote: "Legs multiplied" versus "Same-game price" with the line "Legs are related, so the price is adjusted." Contradictory and redundant combinations show the server's message inline and block placing.
- **Teaser.** Spreads and totals only (anything else is flagged), same league, 2-6 picks. Each leg shows original line to teased line; the price is the fixed table value for the number of legs.
- **Round robin.** 3-8 picks; the player toggles sizes ("By 2s", "By 3s", ...). Shows `parlays x stake per parlay = total` and the most it can return. Each chosen size is placed as its own group (one engine call per size), so choosing several sizes makes several groups; the total of all sizes is checked against the balance first.
- **Live now.** Top of the Board when games are in play: score, period, clock, live moneyline and total, a calm static "Live" pill (no flashing, no countdown). Polled every `LIVE_POLL_MS` (10 s) while the tab is visible. Betting re-quotes right before sending; if the price or line moved, or the server answers `odds_changed` / `quote_stale`, the new price is shown and the player confirms again. Live bets are not added to the slip.
- **Futures.** `/futures` (Board > Futures tab): each market lists teams with prices, shows the date betting closes and when it settles, and takes single bets only. A moved price asks for confirmation.
- **My Bets.** Cards are titled by kind (Single, Parlay, Same-game parlay, Teaser, Futures, Live single). Open singles and parlays (including round robin parlays) have a calm "Close bet" button: it fetches the current value on demand, then asks "Close now for N coins? Value may change." If the value moved, the new value is shown to confirm. Closed bets show "Closed · +N" or "Closed - -N" (net of stake) in a neutral blue badge (not the won/lost colors). Round robins appear as one parent card (parlays x stake, returned so far) that expands into its parlays.
- **Closed is not a win.** Feed items are only written for settled won/lost bets, never for closed ones. Achievements and the season recap read only won/lost/push/void bets with legs (the query excludes `closed`; futures have no legs and are not counted), so closing a bet never earns a "win" badge. Feed items for SGP, teaser, round robin and futures wins use the same notable rules as other bets (profit >= 1,000, 3+ legs, single at +500; a futures bet counts as a single at its price) and read "won N on a same-game parlay / teaser / round robin parlay / futures bet".

## Not supported yet

| Feature | Status |
|---|---|
| If-bets | Not supported |
| Odds boosts | Not supported (any boost must be free and the same for everyone) |
| Tail / fade a bet | Not supported |
| Other leagues, other prop stats (rebounds, receptions) | Not supported; a new stat is one `PropType` entry plus provider output (ADR 0004) |
| Real odds feed | Not supported; simulated only |
| Odds tolerance on the slip | Not supported; any change since the board loaded rejects the slip |
