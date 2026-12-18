# 07 - Pricing calibration (expected value of every bettable market)

Scope: every market a player can bet in the simulated book (pregame moneyline/spread/total, player props, standard parlays, same-game parlays, teasers, round robins, futures, live moneyline/total, and Close bet), measured against the simulated provider's own results. Builds on [04-domain-logic.md](04-domain-logic.md) (D-01..D-07) and [02-ledger-and-concurrency.md](02-ledger-and-concurrency.md) (L-01..L-04); those are not re-derived here, only confirmed or refuted by the numbers. Severity scale as in [README](README.md). Audited at `9fc6475`.

## Method

- **Feed:** `SimulatedOddsProvider` (`packages/odds/src/simulated.ts`) with seeds `alpha` (the deployed default, D-02), `calib-b` and `calib-c`; 7,300 days each (2027-01-01 onward, 20 years). That is **87,190 NBA** and **18,677 NFL** non-cancelled games, 720 futures months per league. Cancelled games (0.5%, `CANCEL_RATE`) are excluded: they void to a refund and would only pull every EV toward 0.
- **Prices:** taken through the public provider API exactly as the app sees them: `listEvents` 1 minute before the UTC day's first game (pregame), and again at T-6h/-24h/-72h for the drifting moneyline; `getSnapshots` at an elapsed fraction for live markets; `listFutures` at day 1 / day 10 / last open day of the month; `legFairProbability` for Close.
- **Payout and grading:** only the real `@alg/core` functions are used: `gradeLeg`, `settleBet`, `potentialPayout` (singles, parlays, live, round-robin children, as `bet-services.ts` does), `priceSgp` + `sgpPayout` + `settleBetOfKind({kind:"sgp"})`, `teaserLine` + `settleTeaser`, `combinations`, `futuresPayout`, `closeValue`. No pricing or grading logic is re-implemented. Stake is 100 coins (so integer rounding is realistic).
- **Bet construction:** singles: every selection of every game. Parlays/round robins: 6 random constructions per day from a rolling pool of the last 8 NBA + 6 NFL games (distinct events, mixed markets unless stated). Teasers: 6 per day per league from the last 12 games of that league. SGPs: fixed shapes per game plus random 2/3/4-leg combos (refused combos, `price_too_short`, are counted separately). Bets are drawn with a fixed-seed RNG.
- **Naive player:** live and Close rows assume no use of the D-01 leak: "naive (both sides)" stakes both sides equally; "leader/trailer" rows are shown only as reference for what a minimally attentive player gets.
- **Statistic:** EV = (total returned / total staked) - 1, i.e. player return per coin; hold = -EV. 95% CI is a cluster-robust ratio-estimator interval with **clusters = (seed, day)**, so correlated bets on the same day (props of one game, parlays sharing games) do not overstate precision. Flags: **+EV** when the whole CI is above 0; **punitive** when the whole CI is below -15%.
- **Scripts (scratch, not committed):** `/tmp/claude-0/s/855350282358/scratchpad/calib/` - `lib.mts` (game stream, cluster CI), `pregame.mts`, `sub.mts`, `inplay.mts`, `liverand.mts`, `futures.mts`; raw outputs `*.out` (reproduced in the appendix). Run with `packages/db/node_modules/.bin/tsx <script>` from the repo root (`tsx` is not on PATH; `pnpm --filter @alg/core exec tsx` does not work). Full run ~6 minutes.

## EV table (condensed; full tables in the appendix)

Reference point: a standard -110/-110 market holds 4.5%; the moneyline overround (`BOOK_OVERROUND = 1.045`) holds ~4.3%.

| Market | NBA EV (95% CI) | NFL EV (95% CI) | Flag | Notes |
|---|---|---|---|---|
| ML home | -3.8% (-4.5..-3.1) | **-0.4% (-1.8..+1.0)** | NFL near break-even | P-06 |
| ML away | -3.1% (-4.2..-2.0) | -8.1% (-10.0..-6.2) | | P-06 |
| ML favourite / underdog | -4.9% / -1.9% | -4.0% / -4.4% | | |
| ML underdog, \|spread\| 10-15 | **+5.3% (+1.3..+9.3)** | -2.1% (-10.8..+6.6) | **+EV (NBA)** | P-07 |
| ML favourite, \|spread\| >= 19 (D-07 zone) | +1.3% (-0.3..+2.9) | n/a (51 bets) | +EV? | D-07 weakly confirmed |
| NFL ML home underdog | | +1.3% (-1.8..+4.4) | +EV? | P-06 |
| ML by time of bet (T-72h / -24h / -6h / -1m) | fav -4.8/-4.8/-4.9/-4.9; dog -1.7/-2.0/-1.9/-1.9 | fav -3.9/-3.8/-4.0/-4.0; dog -4.7/-4.9/-4.4/-4.4 | | timing alone does nothing (L-04 needs selection) |
| Spread home / away | -4.8% / -4.9% | -3.7% / -6.1% | | |
| Total over / under | **-2.9% / -7.1%** | -5.0% / -5.0% | | P-08 |
| Prop over / under | points -4.2% / -5.4% | pass -6.2/-3.4%; rush -6.6/-3.0% | | |
| Parlay 2 / 3 / 4 / 6 legs (random) | -8.3% / -11.8% / -16.8% / **-24.8%** (mixed leagues) | | 6-leg punitive | P-10 (compounding, by design) |
| Parlay 2 / 3 legs, ML favourites | -8.3% / -11.5% | | | |
| Parlay 2 / 3 legs, props only | -8.7% / -12.9% | | | |
| Round robin 3x2 / 4x2 / 8x2 | -8.2% / -8.4% / -8.4% | | | = 2-leg parlay, as expected |
| Round robin 5x3 / 8x4 / 8x7 | -12.9% / **-17.4%** / **-27.1%** | | punitive | = k-leg parlay |
| SGP fav ML + over | -12.4% (-13.2..-11.6) | -13.2% (-15.0..-11.3) | | on target (~-13.5%) |
| SGP fav spread + over / dog spread + under | -13.3% / -17.2% | -14.1% / -14.5% | | |
| SGP fav ML + fav player over | -13.0% | -16.4% | | |
| SGP over + 2 same-team players over | **-18.8%** | **-30.0%** | punitive | P-04 |
| SGP under + 2 same-team players under | **-24.1%** | **-26.4%** | punitive | P-04 |
| SGP fav ML + opponent player over (negative corr.) | **-19.7%** | **-36.6%** | punitive | P-04 |
| SGP over + 5 props over | **-48.2%** | n/a (4 props/game) | punitive | D-05 confirmed |
| SGP random 2 / 3 / 4 legs | **-18.2% / -25.2% / -30.4%** | **-24.6% / -33.7% / -45.2%** | punitive | P-04; 8-32% of random combos refused |
| Teaser 2 / 3 / 6 legs, spreads only | -9.7% / -9.7% / -2.5% | **-16.6% / -22.4% / -40.9%** | NFL punitive | P-03 |
| Teaser 2 / 3 / 6 legs, totals only | **-19.6% / -25.6% / -35.7%** | -3.5% / -4.0% / -8.0% | NBA punitive; NFL thin | P-03, D-06 confirmed |
| Teaser 2 .. 6 legs, random spread/total | -14.5 / -17.2 / -16.2 / -18.1 / -20.3% | -10.2 / -13.8 / -17.1 / -21.4 / -24.7% | 3+ legs punitive | P-03 |
| Futures, favourite (day 1 / day 10 / last open day) | -14.4% / -12.4% / -12.9% | **-24.7% / -23.0% / -20.1%** | NFL punitive | P-05 |
| Futures, every team equally (day 1 / last open day) | **-65.2% / -79.7%** | **-43.4% / -75.9%** | punitive | P-05 |
| Futures, teams posted at +9900 (last open day) | **-96.8%** (9,519 bets) | **-98.9%** (9,027 bets) | punitive | P-05: eliminated teams still on sale |
| Futures book overround (sum of implied - 1) | 27.0% | 27.2% | | knob says 20% |
| Live total, naive both sides (any time) | -4.6% | -4.7% | | |
| Live total **over**, uniform-random time | **+16.3% (+15.8..+16.9)** | **+2.3% (+1.0..+3.6)** | **+EV** | P-01 |
| Live total under, uniform-random time | **-25.6%** | -11.7% | punitive (NBA) | P-01 |
| Live total over at 10% / 25% / 50% / 75% / 90% / 94% | +14.8 / -3.4 / -4.3 / -5.4 / +15.5 / +10.9% | -4.5 / -4.6 / -4.7 / ... | +EV off step boundaries | P-01 |
| Live ML naive both sides at 10% / 50% / 90% | -7.3% / **-20.9% / -37.7%** | -11.1% / **-30.0% / -45%+** | punitive | P-02 |
| Live ML naive, uniform-random time | **-20.4%** | **-27.7%** | punitive | P-02 |
| Live ML trailing team at 50% (reference) | **-48.8%** | **-96.8%** | punitive | P-02 |
| Live ML leading team at 50% (reference, not naive) | **+5.3%** | **+33.6%** | **+EV** | D-01 / L-01 / L-03 confirmed |
| Close a single, always, pregame (T-1m) | -7.4% .. -10.0% | -8.1% .. -10.0% | | cost of closing ~5 pts over hold, as designed |
| Close a single, always, in play (10%..99.5%) | ML/spread -7..-12%; **total over at 10% -26.0%, at 97% -19.3%** | -8..-15% | over punitive | P-01 |
| Close pregame total over / under at random time | **-19.3%** / -0.4% (hold: -2.9% / -7.1%) | -12.6% / -7.1% | | P-01 (under: closing beats holding) |
| Close ML underdog only when p < 0.2 ("salvage") | **+2.2 .. +3.5%** | **+3.4 .. +7.0%** | **+EV** | P-09 (D-01 + D-04) |
| Close ML favourite only when p > 0.8 ("lock in") | -8.7 .. -10.7% | -8.1 .. -11.3% | | |
| Close a 3-leg parlay, always, last game at 10%..99.5% | -16.0 .. -17.5% (hold -12.0%) | | | |
| Player props in play | Close never available (`not_priced`) | same | | P-09 |

## Findings

### P-01 Live score lags the clock by up to one scoring step: "always bet the live over" returns +16% (NBA)
- **Severity:** Critical
- **Status:** Confirmed (measured, 174,380 NBA and 37,354 NFL bets at uniform-random times)
- **Evidence:** `packages/odds/src/simulated.ts:342` - the live score is sampled at a whole step, `const i = Math.min(steps - 1, Math.floor(fraction * steps))` (48 steps NBA, 60 NFL, `:315`), but the live model (`liveModel`, `:377-383`) prices the remaining game from the continuous clock: remaining = `expectedTotal x (1 - elapsed)`. Between steps the score is stale by up to one step (NBA: up to 1/48 of the final, ~4.7 points), so the posted live total line `floor(liveTotalMean) + 0.5` (`:422`) sits below the true expectation almost all the time. Measured: live over at a uniform-random elapsed fraction **+16.3% (CI +15.8..+16.9)** NBA, **+2.3% (+1.0..+3.6)** NFL; live under -25.6% / -11.7%. At grid points that fall exactly on a step (25/50/75% NBA, 10/25/50/75/90% NFL) the bias vanishes (over -3.4..-5.4%), and grows toward the end of the game because the remaining uncertainty shrinks (NBA over at 90%: +15.5%; 94%: +10.9%). Close inherits it: closing a pregame over at a random time returns -19.3% (NBA), closing an under -0.4%, which **beats holding the under** (-7.1%).
- **Why it matters:** independent of D-01: it needs no estimator, no reading of the score, just a fixed rule ("bet the over in play"). Every live-total bet and every Close on a total is mispriced by the same lag, and the effect is largest at the end of games where L-03's clamp also lives. It also silently punishes anyone who bets live unders or closes overs.
- **Suggested fix:** derive the model's elapsed fraction from the same step the score uses (`elapsedForModel = i / steps`), or interpolate the score within the step (`cum[i] + (cum[i+1]-cum[i]) x frac`). The real fix is D-01's forward simulation, where score and remaining distribution come from one process. Calibration test: see "Recommended CI test" (live over at random times within +/-1.5 pts of the target hold).

### P-02 Naive live moneyline holds 20-45%; betting the trailing team loses 50-99%
- **Severity:** High
- **Status:** Confirmed (measured)
- **Evidence:** `simulated.ts:386-389` (`liveHomeWinProb` treats the remaining margin as N(expectedMargin x r, marginSd x sqrt(r))) together with D-01 (the live score is a scaled copy of the final). The model is far *underconfident*: the trailing side is priced at, say, 15-25% when its true chance is a few percent. A player who bets either side at random returns **-20.4%** (NBA) / **-27.7%** (NFL) at random times, worsening with elapsed (NBA -7.3% at 10%, -37.7% at 90%; NFL -45% by 90%). The trailing team ("comeback" bet) returns **-48.8%** NBA / **-96.8%** NFL at half time. The leader is the mirror image (+3..+60%), which is D-01/L-01/L-03.
- **Why it matters:** the live board is the most "casino-like" surface of the app, and for a player who is not exploiting it, it is the most punitive market in the book by far. `docs/PRINCIPLES.md` asks for realistic odds; a real book's in-play hold is ~5-8%, not 20-45%. It also skews every board: the season prize goes to whoever bets leaders, and naive live players fall to the bottom.
- **Suggested fix:** same root fix as D-01 (forward simulation so the conditional model is true). Until then, either take live moneylines off the board or price them from the empirical conditional (fit `P(win | lead, elapsed)` on the feed itself), and add the calibration test below (naive live ML within 4-8% hold at 10/50/90% elapsed).

### P-03 One teaser table per league ignores market type: holds range from 3% to 41%
- **Severity:** Medium
- **Status:** Confirmed (measured, ~131k teasers per row)
- **Evidence:** `packages/core/src/tuning.ts:149` `TEASER_POINTS = { NFL: 6, NBA: 4 }` and `:154` one `TEASER_PAYOUT_AMERICAN` table per league, used for any mix of spreads and totals (`teaser.ts:23-27`). A teased leg wins with probability ~Phi(points / sd), and the sd differs by market: NFL margin 13.5 vs total 10; NBA margin 12 vs total 17 (`simulated.ts:89-107`, mirrored in `SGP_MODEL`). So per leg: NFL spread 0.67, NFL total 0.73; NBA spread 0.63, NBA total 0.59. Measured: NFL spreads 2/3/6 legs **-16.6 / -22.4 / -40.9%** vs NFL totals **-3.5 / -4.0 / -8.0%**; NBA totals **-19.6 / -25.6 / -35.7%** vs NBA spreads -9.7 / -9.7 / -2.5%. The table also grows its hold with leg count (NFL random: -10% at 2 legs to -25% at 6).
- **Why it matters:** confirms D-06 (NFL total teasers are ~break-even, and `tuning.md:213`'s re-evaluation trigger "Realized teaser ROI > -3%" is effectively hit by a totals-only strategy) and shows the opposite problem on the other three leg types: a player who teases NFL spreads (the classic teaser) pays 4-9x the straight-bet hold. The ADR rationale "calibrated so even the best-case leg type is below 1.0 EV" was checked only for one leg type.
- **Suggested fix:** make the points per (league, market) so a teased leg has the same win probability everywhere, e.g. p ~ 0.67: NFL spread 6, NFL total 4.5, NBA spread 5, NBA total 7 (Phi(7/17) = 0.66). Then derive the table rather than hand-type it: `decimal(n) = (1 - TEASER_HOLD[n]) / p^n` with a target hold of **8% at 2 legs rising to at most 15% at 6 legs**, rounded down to the nearest 5 American. With p = 0.67 that gives roughly +100 / +200 / +340 / +550 / +855 for 2..6 legs (holds 8.0 / 9.4 / 10.8 / 12.2 / 13.6%). Record the derivation in `docs/game-design/tuning.md` and the CHANGELOG as CLAUDE.md requires.

### P-04 SGP: 2-leg score combos are on target; prop-heavy, negatively correlated and random combos hold 18-48%
- **Severity:** Medium
- **Status:** Confirmed (measured); refines D-05
- **Evidence:** `packages/core/src/sgp.ts:146-166`. Target for an SGP is roughly the straight-parlay hold plus `SGP_EXTRA_MARGIN` (5%, `tuning.ts:124`): ~13.5% for 2 legs, ~17-21% for 3-4 legs. Measured: score-only 2-leg shapes hit it (fav ML + over -12.4% NBA / -13.2% NFL; fav spread + over -13.3 / -14.1%), so the margin/total part of the model is calibrated. Combos with props are not: over + 2 same-team players over **-18.8% NBA / -30.0% NFL**, under + 2 players under -24.1 / -26.4%, over + 5 props over -48.2%. Negatively correlated legs (fav ML + opponent player over) return **-19.7% / -36.6%** because the correlation factor is floored at 1 (`sgp.ts:161`) while the joint is genuinely lower than independent: correct as a policy, but it means the player pays the full extra margin on top of an unpriced negative correlation. Random combos (what a casual user builds): 2/3/4 legs **-18.2 / -25.2 / -30.4%** NBA and **-24.6 / -33.7 / -45.2%** NFL; 8-32% of random combos are refused as `price_too_short`.
- **Why it matters:** SGPs are a highlighted feature; casual users pay roughly 2x the hold the design intends, concentrated in exactly the prop-heavy combos people like. Confirms D-05 (causes listed there: the feed's ratio clamp and NBA teammate cap, prop line set before the game script).
- **Suggested fix:** as D-05 (fit `SGP_PROP_SCORE_CORR` to the feed or price SGPs by a small deterministic Monte Carlo over the feed generator). For negatively correlated pairs, either credit the negative correlation (no floor) or refuse the combo with a clear message rather than charging an invisible extra hold. **Target SGP hold: 12-16% for 2 legs, <= 22% for 3-4 legs, <= 28% for 5-6 legs.**

### P-05 Futures: real overround 27%, and eliminated teams stay on sale at +9900
- **Severity:** Medium
- **Status:** Confirmed (measured, 720 months per league, 3 seeds)
- **Evidence:** `simulated.ts:808` `toAmerican(clamp(Math.max(FUTURES_MIN_PROB, probs[i]) x FUTURES_OVERROUND, 0.01, 0.97))`. With 16 teams, most teams have a fair probability far below 1% by mid-month, and the outer `clamp(..., 0.01, ...)` posts them all at implied 1% (+9900). Example (seed `alpha`, NFL March 2027, last open day): `-195 -110 9900 x14`; NBA: `-3235 9900 x15`. Measured book overround **27.0% (NBA) / 27.2% (NFL)** versus the knob's 20%. Selections posted at +9900 on the last open day won **0 of 9,519 (NBA)** and essentially 0 of 9,027 (NFL): EV **-96.8% / -98.9%**. A player spreading coins over every team loses 43-80%; favourites hold 12-25%.
- **Why it matters:** offering selections that are already (or virtually) eliminated at a long "lottery" price is a dark pattern that `docs/PRINCIPLES.md` rules out, and the long-shot slice is exactly what a casual player clicks. The stated knob (`FUTURES_OVERROUND = 1.2`, `tuning.ts:164`) understates the true hold by a third.
- **Suggested fix:** do not list a selection whose fair probability is below `FUTURES_MIN_PROB` (show it as "eliminated"/"off the board") instead of flooring it; drop the 0.01 clamp; apply the overround to fair probabilities and normalise so the sum of implied is exactly the knob. **Target futures hold: 15% book-wide, no selection worse than 25%.** Also D-11 (live games ignored) still applies; not measured here.

### P-06 NFL ties after rounding are awarded to the home team: home moneyline is ~break-even
- **Severity:** Medium
- **Status:** Confirmed (measured)
- **Evidence:** `simulated.ts:288-292`: `else if (home === away) { home += 1; }` (after the 0.3% genuine-tie draw). Ties after rounding the normal margin are ~3% of NFL games and all become 1-point home wins: home wins by exactly 1 in **5.38%** of games vs away by exactly 1 in **2.60%** (18,677 games). Prices assume a symmetric normal margin (`moneylineSelections`, `:433`), so NFL home ML returns **-0.4% (CI -1.8..+1.0)** and home underdogs **+1.3% (-1.8..+4.4)**, while away ML returns -8.1%. Spreads show the same tilt (home -3.7%, away -6.1%).
- **Why it matters:** a structural, learnable lean ("always take the NFL home dog") that breaks the "house always has a margin" rule on a whole market side, and it double-dips with P-07 drift. NBA is unaffected (overtime adds to both sides, `:282-286`).
- **Suggested fix:** break a rounded tie with a fair coin from the score RNG (`home += 1` or `away += 1`), or price the moneyline from the same discrete distribution the generator produces. Add the home/away symmetry assertion to the CI test.

### P-07 Moneyline drift makes heavy-underdog moneylines +EV for a naive bettor (NBA +5.3%)
- **Severity:** Medium
- **Status:** Confirmed (measured); extends L-04
- **Evidence:** `simulated.ts:437-445`: the home decimal price drifts +/-10 cents and the away side absorbs it as `qAway = BOOK_OVERROUND - qHome`. For a heavy home favourite (decimal ~1.15) a 10-cent move swings `qHome` by ~0.07 in probability, so `qAway` swings by the same absolute amount around a small base: when the drift goes against the favourite the underdog is priced far above its chance (e.g. fair 15%, posted +975). The payoff is convex in `qAway`, so on average across drift buckets the dog is overpriced. Measured, betting at whatever time (no selection on drift): NBA underdog ML in games with \|spread\| 10-15 **+5.3% (CI +1.3..+9.3)**, 17,543 bets. Time of bet alone has no effect on the average (fav/dog EV identical at T-72h/-24h/-6h/-1m), so L-04's edge needs selection, but this one does not.
- **Why it matters:** a simple, discoverable rule ("back big NBA underdogs") is profitable without timing or code knowledge, in a game with a real-world prize.
- **Suggested fix:** as L-04: drift the *split* of the overround in probability space with both sides bounded below by their fair probability (`q >= p`), or drop drift entirely (it adds no realism in a simulated feed). Add a per-bin assertion to the CI test (every \|spread\| bin, both sides, EV < 0).

### P-08 NBA overtime inflates totals without moving the line: over -2.9% vs under -7.1%
- **Severity:** Low
- **Status:** Confirmed (measured)
- **Evidence:** `simulated.ts:281-286` adds 2-9 points to *each* side whenever the rounded NBA score ties (~3% of games), while the total line is `floor(expectedTotal) + 0.5` (`:488`) from the untouched normal. Measured over hit 51.1%: over **-2.9%**, under **-7.1%** (87,190 games each, CIs do not overlap).
- **Why it matters:** small, but it makes the under a sucker side and adds to P-01 for anyone who prefers overs.
- **Suggested fix:** add the expected overtime contribution (~P(tie) x 11 points) to the total line, or model overtime as part of the total draw. CI test: over/under EVs within 1.5 pts of each other.

### P-09 Close bet: fair-ish when used blindly, +EV when used to "salvage" losing underdogs; props can never be closed in play
- **Severity:** Medium
- **Status:** Confirmed (measured)
- **Evidence:** `packages/core/src/close.ts:34`, `apps/web/src/server/bet-services.ts:472-512`, `simulated.ts:646-697`. Closing a single always (at any point) costs about 4-6 points over holding (NBA ML favourite: hold -4.9%, close -8.5..-10.3%; pregame close -7.4..-10.0%), which matches `CLOSE_MARGIN = 0.05` on top of the original vig: as designed. But the natural "salvage" behaviour, closing an underdog only once the model says it is below 20%, returns **+2.2..+3.5% (NBA)** and **+3.4..+7.0% (NFL)**: the underconfident live model (D-01/P-02) overvalues trailing legs, and D-04's 1% floor props up the rest. Closing totals is distorted by P-01 (over at 10% -26.0%, at 97% -19.3%). Player-prop legs return `not_priced` in play (`simulated.ts:663`), so a single prop or any parlay with a prop leg can never be closed after kickoff, which the UI should say up front. Closing a 3-leg parlay blindly costs 4-5 points over holding (-16.0..-17.5% vs -12.0%).
- **Why it matters:** confirms D-04/L-02 with a naive (not adversarial) strategy: "close bets that are going badly" is the most common use of cash-out-style features, and here it is a coin source.
- **Suggested fix:** D-01 and D-04 fixes; plus price Close from the same corrected live model used for live markets; refuse Close while a leg's live market is suspended. **Target: closing at any time costs 4-6% of stake relative to holding, for every policy that does not use future information** (assert in CI for always / salvage / lock-in policies).

### P-10 Long parlays and large round robins hold 17-27% by plain compounding, with no disclosure
- **Severity:** Low
- **Status:** Confirmed (measured); by design
- **Evidence:** random parlays: 2 legs -8.3%, 3 legs -11.8%, 4 legs -16.8%, 6 legs **-24.8%**; round robins equal the matching k-leg parlay (3x2 -8.2%, 5x3 -12.9%, 8x4 **-17.4%**, 8x7 **-27.1%**). This is `1 - 0.955^n`, the industry norm, and consistent with the straight hold.
- **Why it matters:** not a pricing bug, but for a product whose purpose is a healthy alternative to real betting, the cost of long parlays is the one lesson most worth showing. No screen shows the expected cost.
- **Suggested fix:** optional: show "Expected return about X coins per 100" on the slip for parlays/round robins/SGP/teasers (all computable from the no-vig probabilities already stored as `impliedProbNoVig`). Target hold: keep 4.5% per leg; band in CI: n-leg EV within +/-3 pts of `0.955^n - 1`.

### P-11 Settlement matches the quote for teasers, round robins and SGPs (verified), with one knob-change caveat
- **Severity:** Low
- **Status:** Confirmed (code reading)
- **Evidence:**
  - **Teasers are stored and graded at the teased line.** `bet-services.ts:265-270` stores each leg with `line: teaserLine(l, league)` (spread +points for the bet side, over -points, under +points: `teaser.ts:9-13`); the settler grades the stored `leg.line` with `gradeLeg` (`services.ts:131-145`) and pays via `settleBetOfKind` -> `settleTeaser` with the event's league (`services.ts:155-160`, `grading.ts:84-87`). Teasers are excluded from Sharpness (`packages/db/src/repo/leaderboard.ts:207`, `b.kind <> 'teaser'`), which matters because `impliedProbNoVig` is stored at the untouched line. Teasers are not closable (`bet-services.ts:477`).
  - **Round robins:** each child is a `standard` bet whose `potentialPayout` is `potentialPayout(stakePerBet, comboLegs)` (`bet-services.ts:308-311`) and is settled by `settleBet` -> `potentialPayout(stake, won)` on the same stored leg odds (`grading.ts:44-60`): identical math (including D-03's float rounding, consistently). Children are independently closable, as documented.
  - **SGPs:** the placement price is re-derived from stored markets with the same `buildSgp` the quote uses (`bet-services.ts:105-136`), odds/lines are checked unchanged, `potentialPayout = sgpPayout(stake, price)` is stored (`:171`), and settlement pays that locked value (`grading.ts:80-83`). Any pushed/void leg refunds the whole stake (documented in `grading.ts:71-75`).
  - **Caveat:** `settleTeaser` ignores the stored `potentialPayout` and pays `teaserPayout(stake, league, won)` from the *current* `TEASER_PAYOUT_AMERICAN` at settlement (`teaser.ts:28-46`). If the table is retuned (as P-03 recommends) while teasers are open, all-win teasers pay the new table, not the quoted one. `tuning.md:213` notes this only for pushes.
- **Suggested fix:** pay `min(stored potentialPayout, ...)` for all-win teasers, or store the per-tier table (or its version) on the bet and re-tier from that; at minimum, settle open teasers before shipping a table change.

### P-12 No calibration test guards any market
- **Severity:** High (it is how P-01..P-08 shipped)
- **Status:** Confirmed
- **Evidence:** `packages/odds/src/simulated.test.ts` and `packages/core/src/advanced.test.ts` test shapes, determinism and a few closed-form cases (D-14); none settles bets against the feed's own results.
- **Suggested fix: the recommended CI test.** Add `packages/odds/src/calibration.test.ts` (the feed is pure and fast: the whole 20-year x 3-seed sweep above runs in ~6 minutes; one seed x 3 years runs in < 10 s), driven by a table of `{ market, build(game), target, band }`:

  ```ts
  // For each row: place bets through the public provider API, grade/settle with @alg/core, assert
  // target - band <= EV <= target + band and EV < 0 (and the CI's upper bound < 0 for the "never +EV" rows).
  const TARGETS = [
    { market: "pregame ML/spread/total/prop, each side, each league", target: -0.045, band: 0.02 },
    { market: "ML underdog and favourite per |spread| bin",            target: -0.045, band: 0.03 },
    { market: "NFL ML home vs away",                                   symmetricWithin: 0.015 },
    { market: "total over vs under",                                   symmetricWithin: 0.015 },
    { market: "n-leg parlay (n = 2..6)",                               target: (n) => 0.955 ** n - 1, band: 0.03 },
    { market: "SGP fixed shapes (score, prop, negative-corr, random)", target: (n) => 0.955 ** n * 0.95 - 1, band: 0.04 },
    { market: "teaser n legs, each market type, each league",          target: (n) => -(0.08 + 0.014 * (n - 2)), band: 0.03 },
    { market: "futures every selection / favourite / long shots",      target: -0.15, band: 0.05, maxPerSelectionHold: 0.25 },
    { market: "live ML & total, naive both sides, random elapsed",     target: -0.05, band: 0.02 },
    { market: "live ML & total, each side, at 10/50/90% and random",   neverPositive: true },
    { market: "Close single, always / salvage p<0.2 / lock p>0.8",     relativeToHold: -0.05, band: 0.02 },
  ];
  ```
  Use the cluster-by-day CI from `lib.mts` (copy it into a test helper) and a fixed seed other than the production one. Keep the fast version in `pnpm test`, and run the long sweep nightly in CI. Bands are deliberately loose enough to pass a fixed feed and tight enough to catch every finding in this file.

## Recommended target hold per market (summary)

| Market | Current (measured) | Recommended target | Main change |
|---|---|---|---|
| Pregame ML / spread / total / props | 0.4-8.1% by side | 4.5% every side and bin (band 2.5-6.5%) | P-06, P-07, P-08 |
| Standard parlay / round robin (n legs) | 8-27% | `1 - 0.955^n` (unchanged) + disclosure | P-10 |
| SGP | 12-48% | 12-16% (2 legs), <= 22% (3-4), <= 28% (5-6) | P-04, D-05 |
| Teaser | 3.5-41% | 8% at 2 legs rising to <= 15% at 6, same for every market type | P-03, D-06 |
| Futures | 27% book, 97-99% on long shots | 15% book, <= 25% any selection, eliminated teams off the board | P-05 |
| Live ML / total | ML 20-45% naive; over -16% (player +EV) | 5-8% naive, both sides | P-01, P-02, D-01 |
| Close bet | 4-6 pts over hold (blind), player +EV on salvage | 4-6 pts over hold for every non-clairvoyant policy | P-09, D-04 |

## Earlier findings: confirmed or refuted

| Finding | Verdict from these numbers |
|---|---|
| D-01 / L-01 live leak | **Confirmed and extended.** Leader ML +3..+60%; naive players are hit hard too (P-02). |
| D-04 / L-02 Close floor | **Confirmed via a naive policy** (salvage closes +2..+7%, P-09). Not re-measured on long parlays. |
| D-05 SGP punitive | **Confirmed for prop/3+-leg/random combos; refuted for 2-leg score combos** (-12..-14%, on target). |
| D-06 teasers near break-even | **Confirmed for NFL totals** (-3.5% / -4.0% / -8.0%); every other teaser type is the opposite (punitive), P-03. |
| D-07 extreme favourites +EV | **Weakly confirmed:** NBA favourites with \|spread\| >= 19 +1.3% (CI -0.3..+2.9), smaller than D-07's +3.1% best case. The clamp-zone average (no-vig p >= 0.85) is -6.6%. |
| L-03 live clamp | Consistent: leader ML at 90-94% +3.2% (NBA). Not re-measured at the clamp specifically. |
| L-04 drift | **Refined:** time of bet alone does nothing (identical EV at T-72h..T-1m); the edge needs selection on drift. But drift also makes heavy underdogs +EV with no selection (P-07). |
| D-11 futures ignore live games | Not measured. |

## Not covered
- Adversarial strategies beyond the reference rows (bet the leader, salvage); D-02 seed prediction makes every market +100% and is out of scope.
- Contest-wallet and per-day limits; live quote freshness (5 s) is ignored (prices are taken at the exact instant).
- Correlation between a player's bets (bankroll paths, board variance); only per-coin expectation is measured.

## Appendix: full measured tables

Raw output of the scripts listed in Method (stake 100; "hit" = share of bets returning more than the stake; for Close rows it is the share of closes/holds above stake and is not meaningful).

Pregame, parlays, round robins, teasers, SGPs (seeds alpha, calib-b, calib-c; 7,300 days each)

#### Pregame singles (bet at T-1m)
| market | bets | hit | EV/coin | 95% CI | flag |
|---|---|---|---|---|---|
| NBA ML home | 87190 | 57.1% | -3.8% | -4.5% .. -3.1% |  |
| NBA ML underdog | 87190 | 30.6% | -1.9% | -3.2% .. -0.7% |  |
| NBA ML away | 87190 | 42.9% | -3.1% | -4.2% .. -2.0% |  |
| NBA ML favourite | 87190 | 69.4% | -4.9% | -5.3% .. -4.5% |  |
| NBA spread home | 87190 | 49.2% | -4.8% | -5.4% .. -4.2% |  |
| NBA spread away | 87190 | 49.2% | -4.9% | -5.5% .. -4.3% |  |
| NBA total over | 87190 | 51.1% | -2.9% | -3.5% .. -2.3% |  |
| NBA total under | 87190 | 48.9% | -7.1% | -7.7% .. -6.5% |  |
| NBA prop points over | 523140 | 50.3% | -4.2% | -4.5% .. -4.0% |  |
| NBA prop points under | 523140 | 49.7% | -5.4% | -5.7% .. -5.1% |  |
| NFL ML home | 18677 | 57.3% | -0.4% | -1.8% .. 1.0% |  |
| NFL ML favourite | 18677 | 65.1% | -4.0% | -5.1% .. -3.0% |  |
| NFL ML away | 18677 | 42.4% | -8.1% | -10.0% .. -6.2% |  |
| NFL ML underdog | 18677 | 34.7% | -4.4% | -6.5% .. -2.3% |  |
| NFL spread home | 18677 | 49.9% | -3.7% | -5.0% .. -2.3% |  |
| NFL spread away | 18677 | 48.6% | -6.1% | -7.4% .. -4.7% |  |
| NFL total over | 18677 | 50.0% | -5.0% | -6.3% .. -3.6% |  |
| NFL total under | 18677 | 50.0% | -5.0% | -6.4% .. -3.7% |  |
| NFL prop pass_yds over | 37354 | 49.3% | -6.2% | -7.2% .. -5.3% |  |
| NFL prop pass_yds under | 37354 | 50.7% | -3.4% | -4.4% .. -2.5% |  |
| NFL prop rush_yds over | 37354 | 49.1% | -6.6% | -7.6% .. -5.7% |  |
| NFL prop rush_yds under | 37354 | 50.9% | -3.0% | -4.0% .. -2.1% |  |
| NBA ML favourite, no-vig p >= 0.85 (clamp zone) | 10867 | 87.7% | -6.6% | -7.3% .. -5.9% |  |
| NFL ML favourite, no-vig p >= 0.85 (clamp zone) | 677 | 84.0% | -9.1% | -12.1% .. -6.2% |  |
#### Moneyline by time of bet
| market | bets | hit | EV/coin | 95% CI | flag |
|---|---|---|---|---|---|
| NBA ML dog bet T-1m | 87190 | 30.6% | -1.9% | -3.2% .. -0.7% |  |
| NBA ML fav bet T-1m | 87190 | 69.4% | -4.9% | -5.3% .. -4.5% |  |
| NBA ML dog bet T-6h | 87190 | 30.6% | -1.9% | -3.2% .. -0.7% |  |
| NBA ML fav bet T-6h | 87190 | 69.4% | -4.9% | -5.3% .. -4.5% |  |
| NBA ML dog bet T-24h | 87190 | 30.5% | -2.0% | -3.2% .. -0.8% |  |
| NBA ML fav bet T-24h | 87190 | 69.5% | -4.8% | -5.3% .. -4.4% |  |
| NBA ML dog bet T-72h | 87190 | 30.5% | -1.7% | -2.9% .. -0.5% |  |
| NBA ML fav bet T-72h | 87190 | 69.5% | -4.8% | -5.2% .. -4.4% |  |
| NFL ML fav bet T-1m | 18677 | 65.1% | -4.0% | -5.1% .. -3.0% |  |
| NFL ML dog bet T-1m | 18677 | 34.7% | -4.4% | -6.5% .. -2.3% |  |
| NFL ML fav bet T-6h | 18677 | 65.1% | -4.0% | -5.1% .. -3.0% |  |
| NFL ML dog bet T-6h | 18677 | 34.7% | -4.4% | -6.5% .. -2.3% |  |
| NFL ML fav bet T-24h | 18677 | 65.2% | -3.8% | -4.9% .. -2.8% |  |
| NFL ML dog bet T-24h | 18677 | 34.5% | -4.9% | -7.0% .. -2.8% |  |
| NFL ML fav bet T-72h | 18677 | 65.1% | -3.9% | -5.0% .. -2.9% |  |
| NFL ML dog bet T-72h | 18677 | 34.6% | -4.7% | -6.8% .. -2.5% |  |
#### Parlays
| market | bets | hit | EV/coin | 95% CI | flag |
|---|---|---|---|---|---|
| 2-leg parlay, random markets (mixed leagues) | 131400 | 25.2% | -8.3% | -9.2% .. -7.4% |  |
| 3-leg parlay, random markets (mixed leagues) | 131400 | 12.7% | -11.8% | -13.1% .. -10.5% |  |
| 4-leg parlay, random markets (mixed leagues) | 131400 | 6.3% | -16.8% | -18.8% .. -14.9% | punitive? (CI spans -15%) |
| 2-leg parlay, ML favourites | 131400 | 46.4% | -8.3% | -9.0% .. -7.6% |  |
| 2-leg parlay, ML underdogs | 115792 | 9.4% | -6.5% | -9.1% .. -3.9% |  |
| 2-leg parlay, props only | 131400 | 25.1% | -8.7% | -9.5% .. -7.8% |  |
| 3-leg parlay, ML favourites | 131400 | 31.6% | -11.5% | -12.5% .. -10.5% |  |
| 3-leg parlay, ML underdogs | 108533 | 3.0% | -10.1% | -15.1% .. -5.1% |  |
| 3-leg parlay, props only | 131400 | 12.5% | -12.9% | -14.1% .. -11.6% |  |
| 6-leg parlay, random markets (mixed leagues) | 131394 | 1.6% | -24.8% | -28.4% .. -21.1% | **punitive (< -15%)** |
#### Round robins (EV per coin of total stake)
| market | bets | hit | EV/coin | 95% CI | flag |
|---|---|---|---|---|---|
| round robin 3 sel by 2s (3 parlays) | 131400 | 45.6% | -8.2% | -8.9% .. -7.5% |  |
| round robin 4 sel by 2s (6 parlays) | 131400 | 32.2% | -8.4% | -9.0% .. -7.9% |  |
| round robin 5 sel by 3s (10 parlays) | 131400 | 20.2% | -12.9% | -13.7% .. -12.1% |  |
| round robin 8 sel by 2s (28 parlays) | 131394 | 37.5% | -8.4% | -8.8% .. -8.0% |  |
| round robin 8 sel by 4s (70 parlays) | 131394 | 18.2% | -17.4% | -18.3% .. -16.5% | **punitive (< -15%)** |
| round robin 8 sel by 7s (8 parlays) | 131394 | 3.6% | -27.1% | -30.7% .. -23.4% | **punitive (< -15%)** |
#### Teasers
| market | bets | hit | EV/coin | 95% CI | flag |
|---|---|---|---|---|---|
| NBA teaser 2-leg, random | 131400 | 36.8% | -14.5% | -15.1% .. -13.8% |  |
| NBA teaser 2-leg, spreads | 131400 | 38.4% | -9.7% | -10.3% .. -9.0% |  |
| NBA teaser 2-leg, totals | 131400 | 35.0% | -19.6% | -20.2% .. -19.0% | **punitive (< -15%)** |
| NBA teaser 3-leg, random | 131400 | 23.3% | -17.2% | -18.0% .. -16.3% | **punitive (< -15%)** |
| NBA teaser 3-leg, spreads | 131400 | 25.7% | -9.7% | -10.6% .. -8.8% |  |
| NBA teaser 3-leg, totals | 131400 | 20.7% | -25.6% | -26.5% .. -24.8% | **punitive (< -15%)** |
| NBA teaser 4-leg, random | 131400 | 14.3% | -16.2% | -17.3% .. -15.0% | **punitive (< -15%)** |
| NBA teaser 5-leg, random | 131394 | 8.8% | -18.1% | -19.6% .. -16.6% | **punitive (< -15%)** |
| NBA teaser 6-leg, random | 131394 | 5.5% | -20.3% | -22.1% .. -18.4% | **punitive (< -15%)** |
| NBA teaser 6-leg, spreads | 131394 | 6.9% | -2.5% | -4.6% .. -0.4% |  |
| NBA teaser 6-leg, totals | 131394 | 4.3% | -35.7% | -37.4% .. -34.0% | **punitive (< -15%)** |
| NFL teaser 2-leg, random | 131388 | 48.5% | -10.2% | -10.7% .. -9.7% |  |
| NFL teaser 2-leg, spreads | 131388 | 44.6% | -16.6% | -17.1% .. -16.0% | **punitive (< -15%)** |
| NFL teaser 2-leg, totals | 131388 | 52.7% | -3.5% | -4.0% .. -2.9% |  |
| NFL teaser 3-leg, random | 131388 | 34.7% | -13.8% | -14.4% .. -13.1% |  |
| NFL teaser 3-leg, spreads | 131388 | 31.5% | -22.4% | -23.1% .. -21.7% | **punitive (< -15%)** |
| NFL teaser 3-leg, totals | 131388 | 38.4% | -4.0% | -4.7% .. -3.3% |  |
| NFL teaser 4-leg, random | 131388 | 24.7% | -17.1% | -17.9% .. -16.2% | **punitive (< -15%)** |
| NFL teaser 5-leg, random | 131388 | 17.3% | -21.4% | -22.4% .. -20.4% | **punitive (< -15%)** |
| NFL teaser 6-leg, random | 131382 | 12.3% | -24.7% | -25.9% .. -23.5% | **punitive (< -15%)** |
| NFL teaser 6-leg, spreads | 131382 | 9.8% | -40.9% | -42.0% .. -39.8% | **punitive (< -15%)** |
| NFL teaser 6-leg, totals | 131382 | 14.8% | -8.0% | -9.4% .. -6.7% |  |
#### Same-game parlays
| market | bets | hit | EV/coin | 95% CI | flag |
|---|---|---|---|---|---|
| NBA SGP fav ML + over | 87190 | 35.2% | -12.4% | -13.2% .. -11.6% |  |
| NBA SGP dog ML + under | 87190 | 14.6% | -14.9% | -16.5% .. -13.2% |  |
| NBA SGP fav spread + over | 87190 | 24.8% | -13.3% | -14.3% .. -12.3% |  |
| NBA SGP dog spread + under | 87190 | 23.7% | -17.2% | -18.2% .. -16.2% | **punitive (< -15%)** |
| NBA SGP fav ML + fav player over | 87190 | 37.5% | -13.0% | -13.7% .. -12.2% |  |
| NBA SGP fav ML + dog player under | 87190 | 37.1% | -13.9% | -14.7% .. -13.2% |  |
| NBA SGP over + 1 player over each team | 87190 | 17.4% | -17.9% | -19.1% .. -16.7% | **punitive (< -15%)** |
| NBA SGP over + 2 home players over | 87190 | 18.0% | -18.8% | -19.9% .. -17.6% | **punitive (< -15%)** |
| NBA SGP under + 2 home players under | 87190 | 16.8% | -24.1% | -25.2% .. -22.9% | **punitive (< -15%)** |
| NBA SGP fav ML + dog player over (neg. corr.) | 87190 | 32.4% | -19.7% | -20.5% .. -18.9% | **punitive (< -15%)** |
| NBA SGP over + 5 props over | 87190 | 3.7% | -48.2% | -50.0% .. -46.4% | **punitive (< -15%)** |
| NBA SGP random 2-leg | 80488 | 24.8% | -18.2% | -19.2% .. -17.1% | **punitive (< -15%)** |
| NBA SGP random 3-leg | 73550 | 12.3% | -25.2% | -26.8% .. -23.6% | **punitive (< -15%)** |
| NBA SGP random 4-leg | 66139 | 6.1% | -30.4% | -32.7% .. -28.1% | **punitive (< -15%)** |
| NFL SGP fav ML + over | 18677 | 32.5% | -13.2% | -15.0% .. -11.3% |  |
| NFL SGP dog ML + under | 18677 | 17.3% | -14.1% | -17.1% .. -11.2% |  |
| NFL SGP fav spread + over | 18677 | 24.6% | -14.1% | -16.2% .. -12.0% |  |
| NFL SGP dog spread + under | 18677 | 24.5% | -14.5% | -16.7% .. -12.4% |  |
| NFL SGP fav ML + fav player over | 18677 | 39.8% | -16.4% | -17.9% .. -14.9% | punitive? (CI spans -15%) |
| NFL SGP fav ML + dog player under | 18677 | 41.1% | -13.6% | -15.1% .. -12.1% |  |
| NFL SGP over + 1 player over each team | 18677 | 18.0% | -19.9% | -22.4% .. -17.5% | **punitive (< -15%)** |
| NFL SGP over + 2 home players over | 18677 | 19.7% | -30.0% | -32.1% .. -28.0% | **punitive (< -15%)** |
| NFL SGP under + 2 home players under | 18677 | 20.7% | -26.4% | -28.4% .. -24.3% | **punitive (< -15%)** |
| NFL SGP fav ML + dog player over (neg. corr.) | 18677 | 24.0% | -36.6% | -38.3% .. -35.0% | **punitive (< -15%)** |
| NFL SGP random 3-leg | 14595 | 12.2% | -33.7% | -36.9% .. -30.5% | **punitive (< -15%)** |
| NFL SGP random 4-leg | 12320 | 5.7% | -45.2% | -49.3% .. -41.0% | **punitive (< -15%)** |
| NFL SGP random 2-leg | 16579 | 24.5% | -24.6% | -26.6% .. -22.5% | **punitive (< -15%)** |
SGP refusals (price_too_short etc): ["NBA SGP random 2-leg: 6702/87190","NBA SGP random 3-leg: 13640/87190","NBA SGP random 4-leg: 21051/87190","NFL SGP random 2-leg: 2098/18677","NFL SGP random 3-leg: 4082/18677","NFL SGP random 4-leg: 6357/18677"]

#### ML subgroups
| market | bets | hit | EV/coin | 95% CI | flag |
|---|---|---|---|---|---|
| NBA ML dog, \|spread\| <10 | 65472 | 35.8% | -3.5% | -4.5% .. -2.4% |  |
| NBA ML fav, \|spread\| <10 | 65472 | 64.2% | -4.7% | -5.3% .. -4.2% |  |
| NFL ML fav, \|spread\| <10 | 16052 | 62.4% | -3.8% | -5.0% .. -2.6% |  |
| NFL ML home fav | 11588 | 68.2% | -1.4% | -2.7% .. -0.2% |  |
| NFL ML dog, \|spread\| <10 | 16052 | 37.3% | -5.5% | -7.5% .. -3.5% |  |
| NFL ML away dog | 11588 | 31.6% | -8.3% | -11.2% .. -5.5% |  |
| NBA ML dog, \|spread\| 10-15 | 17543 | 16.0% | +5.3% | 1.3% .. 9.3% | **+EV (exploitable)** |
| NBA ML fav, \|spread\| 10-15 | 17543 | 84.0% | -4.9% | -5.5% .. -4.3% |  |
| NFL ML fav, \|spread\| 10-17 | 2574 | 82.0% | -3.6% | -5.4% .. -1.9% |  |
| NFL ML dog, \|spread\| 10-17 | 2574 | 17.8% | -2.1% | -10.8% .. 6.6% |  |
| NFL ML home dog | 7089 | 39.5% | +1.3% | -1.8% .. 4.4% | +EV? (CI spans 0) |
| NFL ML away fav | 7089 | 60.2% | -7.6% | -9.4% .. -5.8% |  |
| NBA ML fav, \|spread\| 15.5-18.5 | 3306 | 91.2% | -2.9% | -4.0% .. -1.9% |  |
| NBA ML dog, \|spread\| 15.5-18.5 | 3306 | 8.8% | -6.2% | -17.4% .. 5.0% |  |
| NFL ML fav, \|spread\| >=17.5 | 51 | 84.3% | -10.3% | -21.1% .. 0.5% |  |
| NFL ML dog, \|spread\| >=17.5 | 51 | 15.7% | +125.5% | -28.8% .. 279.8% | +EV? (CI spans 0) |
| NBA ML fav, \|spread\| >=19 | 869 | 94.9% | +1.3% | -0.3% .. 2.9% | +EV? (CI spans 0) |
| NBA ML dog, \|spread\| >=19 | 869 | 5.1% | -41.1% | -59.5% .. -22.7% | **punitive (< -15%)** |
NFL games 18677: home by exactly 1: 1004 (5.38%), away by exactly 1: 485 (2.60%), ties 52

months 720
#### Futures (most wins this month)
| market | bets | hit | EV/coin | 95% CI | flag |
|---|---|---|---|---|---|
| NFL futures, every team, bet day 1 | 11520 | 6.3% | -43.4% | -51.1% .. -35.8% | **punitive (< -15%)** |
| NFL futures, favourite, bet day 1 | 720 | 42.2% | -24.7% | -31.7% .. -17.6% | **punitive (< -15%)** |
| NFL futures, teams posted at +9900 (prob clamp), bet day 1 | 5907 | 0.2% | -79.7% | -91.1% .. -68.3% | **punitive (< -15%)** |
| NFL futures, 5 longest shots, bet day 1 | 3600 | 0.2% | -82.0% | -95.6% .. -68.5% | **punitive (< -15%)** |
| NFL futures book overround (sum implied - 1, as 'EV' column) | 2880 | 100.0% | +27.2% | 27.1% .. 27.4% | **+EV (exploitable)** |
| NBA futures, every team, bet day 1 | 11520 | 6.3% | -65.2% | -71.3% .. -59.0% | **punitive (< -15%)** |
| NBA futures, favourite, bet day 1 | 720 | 59.7% | -14.4% | -20.2% .. -8.5% |  |
| NBA futures, teams posted at +9900 (prob clamp), bet day 1 | 7548 | 0.1% | -89.4% | -96.7% .. -82.1% | **punitive (< -15%)** |
| NBA futures, 5 longest shots, bet day 1 | 3600 | 0.1% | -88.9% | -99.8% .. -78.0% | **punitive (< -15%)** |
| NBA futures book overround (sum implied - 1, as 'EV' column) | 2880 | 100.0% | +27.0% | 26.6% .. 27.3% | **+EV (exploitable)** |
| NFL futures, every team, bet day 10 | 11520 | 6.3% | -55.4% | -62.2% .. -48.7% | **punitive (< -15%)** |
| NFL futures, favourite, bet day 10 | 720 | 50.6% | -23.0% | -29.1% .. -16.8% | **punitive (< -15%)** |
| NFL futures, teams posted at +9900 (prob clamp), bet day 10 | 7103 | 0.1% | -85.9% | -94.6% .. -77.3% | **punitive (< -15%)** |
| NFL futures, 5 longest shots, bet day 10 | 3600 | 0.2% | -83.3% | -96.6% .. -70.0% | **punitive (< -15%)** |
| NBA futures, every team, bet day 10 | 11520 | 6.3% | -72.0% | -77.4% .. -66.6% | **punitive (< -15%)** |
| NBA futures, favourite, bet day 10 | 720 | 66.1% | -12.4% | -17.6% .. -7.3% |  |
| NBA futures, teams posted at +9900 (prob clamp), bet day 10 | 8236 | 0.1% | -92.7% | -98.5% .. -86.9% | **punitive (< -15%)** |
| NBA futures, 5 longest shots, bet day 10 | 3600 | 0.1% | -91.7% | -101.1% .. -82.2% | **punitive (< -15%)** |
| NFL futures, every team, bet last open day | 11520 | 6.3% | -75.9% | -79.9% .. -71.8% | **punitive (< -15%)** |
| NFL futures, favourite, bet last open day | 720 | 64.7% | -20.1% | -24.9% .. -15.3% | **punitive (< -15%)** |
| NFL futures, teams posted at +9900 (prob clamp), bet last open day | 9027 | 0.0% | -98.9% | -101.1% .. -96.7% | **punitive (< -15%)** |
| NFL futures, 5 longest shots, bet last open day | 3600 | 0.0% | -97.2% | -102.7% .. -91.8% | **punitive (< -15%)** |
| NBA futures, every team, bet last open day | 11520 | 6.3% | -79.7% | -84.3% .. -75.1% | **punitive (< -15%)** |
| NBA futures, favourite, bet last open day | 720 | 75.8% | -12.9% | -16.8% .. -9.0% |  |
| NBA futures, favourite priced <= -1000, bet last open day | 418 | 92.3% | -4.7% | -7.3% .. -2.0% |  |
| NBA futures, teams posted at +9900 (prob clamp), bet last open day | 9519 | 0.0% | -96.8% | -100.4% .. -93.3% | **punitive (< -15%)** |
| NBA futures, 5 longest shots, bet last open day | 3600 | 0.1% | -94.4% | -102.1% .. -86.8% | **punitive (< -15%)** |
| NFL futures, favourite priced <= -1000, bet last open day | 298 | 88.9% | -7.9% | -11.6% .. -4.2% |  |
| NBA futures, favourite priced <= -1000, bet day 1 | 160 | 91.9% | -4.6% | -9.0% .. -0.1% |  |
| NFL futures, favourite priced <= -1000, bet day 10 | 112 | 76.8% | -20.4% | -28.5% .. -12.2% | punitive? (CI spans -15%) |
| NBA futures, favourite priced <= -1000, bet day 10 | 231 | 89.6% | -7.1% | -11.2% .. -3.0% |  |
| NFL futures, favourite priced <= -1000, bet day 1 | 38 | 81.6% | -14.9% | -28.0% .. -1.9% |  |

#### Live (in-play) markets
| market | bets | hit | EV/coin | 95% CI | flag |
|---|---|---|---|---|---|
| NBA live ML at 10%, home | 87190 | 57.1% | -6.0% | -6.7% .. -5.3% |  |
| NBA live ML at 10%, naive (both sides) | 174380 | 50.0% | -7.3% | -7.7% .. -6.8% |  |
| NBA live ML at 10%, trailer (not naive; ref.) | 74537 | 33.3% | -20.4% | -21.5% .. -19.3% | **punitive (< -15%)** |
| NBA live ML at 10%, away | 87190 | 42.9% | -8.5% | -9.5% .. -7.5% |  |
| NBA live ML at 10%, leader (not naive; ref.) | 74537 | 66.7% | +4.8% | 4.1% .. 5.5% | **+EV (exploitable)** |
| NBA live total at 10%, over | 87190 | 60.2% | +14.8% | 14.2% .. 15.4% | **+EV (exploitable)** |
| NBA live total at 10%, naive (both sides) | 174380 | 50.0% | -4.7% | -4.7% .. -4.7% |  |
| NBA live total at 10%, under | 87190 | 39.8% | -24.1% | -24.8% .. -23.5% | **punitive (< -15%)** |
| NBA live ML at 25%, home | 87190 | 57.1% | -10.3% | -11.1% .. -9.6% |  |
| NBA live ML at 25%, naive (both sides) | 174380 | 50.0% | -12.6% | -13.1% .. -12.2% |  |
| NBA live ML at 25%, trailer (not naive; ref.) | 80565 | 23.9% | -33.3% | -34.5% .. -32.2% | **punitive (< -15%)** |
| NBA live ML at 25%, away | 87190 | 42.9% | -14.9% | -15.9% .. -13.9% |  |
| NBA live ML at 25%, leader (not naive; ref.) | 80565 | 76.1% | +6.5% | 5.9% .. 7.0% | **+EV (exploitable)** |
| NBA live total at 25%, over | 87190 | 50.7% | -3.4% | -4.0% .. -2.7% |  |
| NBA live total at 25%, naive (both sides) | 174380 | 50.0% | -4.7% | -4.7% .. -4.7% |  |
| NBA live total at 25%, under | 87190 | 49.3% | -6.0% | -6.6% .. -5.3% |  |
| NBA live ML at 50%, home | 87190 | 57.1% | -16.6% | -17.3% .. -15.8% | **punitive (< -15%)** |
| NBA live ML at 50%, naive (both sides) | 174380 | 50.0% | -20.9% | -21.3% .. -20.4% | **punitive (< -15%)** |
| NBA live ML at 50%, trailer (not naive; ref.) | 83146 | 15.6% | -48.8% | -50.0% .. -47.7% | **punitive (< -15%)** |
| NBA live ML at 50%, away | 87190 | 42.9% | -25.1% | -26.1% .. -24.2% | **punitive (< -15%)** |
| NBA live ML at 50%, leader (not naive; ref.) | 83146 | 84.4% | +5.3% | 4.9% .. 5.7% | **+EV (exploitable)** |
| NBA live total at 50%, over | 87190 | 50.2% | -4.3% | -4.9% .. -3.6% |  |
| NBA live total at 50%, naive (both sides) | 174380 | 50.0% | -4.6% | -4.6% .. -4.6% |  |
| NBA live total at 50%, under | 87190 | 49.8% | -5.0% | -5.6% .. -4.4% |  |
| NBA live ML at 75%, home | 87190 | 57.1% | -24.6% | -25.3% .. -23.9% | **punitive (< -15%)** |
| NBA live ML at 75%, naive (both sides) | 174380 | 50.0% | -30.7% | -31.1% .. -30.3% | **punitive (< -15%)** |
| NBA live ML at 75%, trailer (not naive; ref.) | 84283 | 9.0% | -67.3% | -68.3% .. -66.3% | **punitive (< -15%)** |
| NBA live ML at 75%, away | 87190 | 42.9% | -36.7% | -37.5% .. -36.0% | **punitive (< -15%)** |
| NBA live ML at 75%, leader (not naive; ref.) | 84283 | 91.0% | +4.0% | 3.7% .. 4.2% | **+EV (exploitable)** |
| NBA live total at 75%, over | 87190 | 49.6% | -5.4% | -6.0% .. -4.8% |  |
| NBA live total at 75%, naive (both sides) | 174380 | 50.0% | -4.6% | -4.6% .. -4.6% |  |
| NBA live total at 75%, under | 87190 | 50.4% | -3.8% | -4.4% .. -3.1% |  |
| NBA live ML at 90%, home | 87190 | 57.1% | -30.7% | -31.3% .. -30.0% | **punitive (< -15%)** |
| NBA live ML at 90%, naive (both sides) | 174380 | 50.0% | -37.7% | -38.1% .. -37.4% | **punitive (< -15%)** |
| NBA live ML at 90%, trailer (not naive; ref.) | 84653 | 4.8% | -80.7% | -81.5% .. -79.8% | **punitive (< -15%)** |
| NBA live ML at 90%, away | 87190 | 42.9% | -44.8% | -45.5% .. -44.2% | **punitive (< -15%)** |
| NBA live ML at 90%, leader (not naive; ref.) | 84653 | 95.2% | +3.2% | 3.0% .. 3.4% | **+EV (exploitable)** |
| NBA live total at 90%, over | 87190 | 60.6% | +15.5% | 14.9% .. 16.1% | **+EV (exploitable)** |
| NBA live total at 90%, naive (both sides) | 174380 | 50.0% | -4.7% | -4.7% .. -4.6% |  |
| NBA live total at 90%, under | 87190 | 39.4% | -24.8% | -25.4% .. -24.2% | **punitive (< -15%)** |
| NBA live ML at 94%, home | 87190 | 57.1% | -33.5% | -34.1% .. -33.0% | **punitive (< -15%)** |
| NBA live ML at 94%, naive (both sides) | 174380 | 50.0% | -40.7% | -41.0% .. -40.4% | **punitive (< -15%)** |
| NBA live ML at 94%, trailer (not naive; ref.) | 84830 | 3.2% | -86.5% | -87.2% .. -85.9% | **punitive (< -15%)** |
| NBA live ML at 94%, away | 87190 | 42.9% | -47.8% | -48.4% .. -47.3% | **punitive (< -15%)** |
| NBA live ML at 94%, leader (not naive; ref.) | 84830 | 96.8% | +3.2% | 3.0% .. 3.3% | **+EV (exploitable)** |
| NBA live total at 94%, over | 87190 | 58.0% | +10.9% | 10.3% .. 11.5% | **+EV (exploitable)** |
| NBA live total at 94%, naive (both sides) | 174380 | 50.0% | -4.6% | -4.7% .. -4.6% |  |
| NBA live total at 94%, under | 87190 | 42.0% | -20.2% | -20.8% .. -19.6% | **punitive (< -15%)** |
| NFL live ML at 10%, home | 18677 | 57.3% | -5.7% | -7.1% .. -4.4% |  |
| NFL live ML at 10%, naive (both sides) | 37354 | 49.9% | -11.1% | -11.6% .. -10.6% |  |
| NFL live ML at 10%, leader (not naive; ref.) | 14002 | 96.0% | +60.6% | 59.5% .. 61.8% | **+EV (exploitable)** |
| NFL live ML at 10%, away | 18677 | 42.4% | -16.4% | -18.0% .. -14.9% | punitive? (CI spans -15%) |
| NFL live ML at 10%, trailer (not naive; ref.) | 14002 | 3.9% | -91.3% | -92.1% .. -90.5% | **punitive (< -15%)** |
| NFL live total at 10%, over | 18677 | 50.0% | -4.5% | -5.9% .. -3.1% |  |
| NFL live total at 10%, naive (both sides) | 37354 | 50.0% | -4.6% | -4.6% .. -4.5% |  |
| NFL live total at 10%, under | 18677 | 50.0% | -4.7% | -6.1% .. -3.3% |  |
| NFL live ML at 25%, home | 18677 | 57.3% | -13.0% | -14.2% .. -11.8% |  |
| NFL live ML at 25%, naive (both sides) | 37354 | 49.9% | -19.1% | -19.5% .. -18.7% | **punitive (< -15%)** |
| NFL live ML at 25%, leader (not naive; ref.) | 16728 | 97.2% | +50.8% | 49.9% .. 51.6% | **+EV (exploitable)** |
| NFL live ML at 25%, away | 18677 | 42.4% | -25.2% | -26.6% .. -23.8% | **punitive (< -15%)** |
| NFL live ML at 25%, trailer (not naive; ref.) | 16728 | 2.6% | -94.1% | -94.7% .. -93.5% | **punitive (< -15%)** |
| NFL live total at 25%, over | 18677 | 49.9% | -4.6% | -6.0% .. -3.2% |  |
| NFL live total at 25%, naive (both sides) | 37354 | 50.0% | -4.6% | -4.6% .. -4.6% |  |
| NFL live total at 25%, under | 18677 | 50.1% | -4.6% | -6.0% .. -3.2% |  |
| NFL live ML at 50%, home | 18677 | 57.3% | -22.8% | -23.8% .. -21.7% | **punitive (< -15%)** |
| NFL live ML at 50%, naive (both sides) | 37354 | 49.9% | -30.0% | -30.3% .. -29.7% | **punitive (< -15%)** |
| NFL live ML at 50%, leader (not naive; ref.) | 17689 | 98.5% | +33.6% | 33.0% .. 34.2% | **+EV (exploitable)** |
| NFL live ML at 50%, away | 18677 | 42.4% | -37.2% | -38.3% .. -36.0% | **punitive (< -15%)** |
| NFL live ML at 50%, trailer (not naive; ref.) | 17689 | 1.3% | -96.8% | -97.2% .. -96.4% | **punitive (< -15%)** |
| NFL live total at 50%, over | 18677 | 49.9% | -4.7% | -6.1% .. -3.4% |  |
| NFL live total at 50%, naive (both sides) | 37354 | 50.0% | -4.6% | -4.7% .. -4.6% |  |
| NFL live total at 50%, under | 18677 | 50.1% | -4.5% | -5.9% .. -3.2% |  |
| NFL live ML at 75%, home | 18677 | 57.3% | -30.5% | -31.4% .. -29.6% | **punitive (< -15%)** |
| NFL live ML at 75%, naive (both sides) | 37354 | 49.9% | -38.5% | -38.7% .. -38.3% | **punitive (< -15%)** |
| NFL live ML at 75%, leader (not naive; ref.) | 18088 | 99.4% | +19.5% | 19.1% .. 19.9% | **+EV (exploitable)** |
| NFL live ML at 75%, away | 18677 | 42.4% | -46.5% | -47.5% .. -45.6% | **punitive (< -15%)** |
| NFL live ML at 75%, trailer (not naive; ref.) | 18088 | 0.4% | -98.9% | -99.1% .. -98.6% | **punitive (< -15%)** |
| NFL live total at 75%, over | 18677 | 49.9% | -5.0% | -6.4% .. -3.6% |  |
| NFL live total at 75%, naive (both sides) | 37354 | 50.0% | -4.8% | -4.8% .. -4.7% |  |
| NFL live total at 75%, under | 18677 | 50.1% | -4.5% | -5.9% .. -3.2% |  |
| NFL live ML at 90%, home | 18677 | 57.3% | -34.9% | -35.8% .. -34.1% | **punitive (< -15%)** |
| NFL live ML at 90%, naive (both sides) | 37354 | 49.9% | -43.2% | -43.4% .. -43.1% | **punitive (< -15%)** |
| NFL live ML at 90%, leader (not naive; ref.) | 18276 | 99.9% | +11.6% | 11.4% .. 11.9% | **+EV (exploitable)** |
| NFL live ML at 90%, away | 18677 | 42.4% | -51.5% | -52.3% .. -50.7% | **punitive (< -15%)** |
| NFL live ML at 90%, trailer (not naive; ref.) | 18276 | 0.0% | -99.8% | -99.9% .. -99.7% | **punitive (< -15%)** |
| NFL live total at 90%, over | 18677 | 46.9% | -9.7% | -11.1% .. -8.3% |  |
| NFL live total at 90%, naive (both sides) | 37354 | 50.0% | -5.0% | -5.1% .. -5.0% |  |
| NFL live total at 90%, under | 18677 | 53.1% | -0.3% | -1.7% .. 1.0% |  |
| NFL live ML at 94%, home | 18677 | 57.3% | -36.3% | -37.2% .. -35.5% | **punitive (< -15%)** |
| NFL live ML at 94%, naive (both sides) | 37354 | 49.9% | -44.6% | -44.7% .. -44.5% | **punitive (< -15%)** |
| NFL live ML at 94%, leader (not naive; ref.) | 18350 | 99.9% | +9.2% | 9.0% .. 9.4% | **+EV (exploitable)** |
| NFL live ML at 94%, away | 18677 | 42.4% | -52.8% | -53.6% .. -52.0% | **punitive (< -15%)** |
| NFL live ML at 94%, trailer (not naive; ref.) | 18350 | 0.0% | -99.9% | -99.9% .. -99.8% | **punitive (< -15%)** |
| NFL live total at 94%, over | 18677 | 69.6% | +25.7% | 24.5% .. 26.9% | **+EV (exploitable)** |
| NFL live total at 94%, naive (both sides) | 37354 | 50.0% | -6.6% | -6.6% .. -6.5% |  |
| NFL live total at 94%, under | 18677 | 30.4% | -38.8% | -40.1% .. -37.5% | **punitive (< -15%)** |
#### Close bet on a pregame single (policy return per coin staked; hold when Close is unavailable)
| market | bets | hit | EV/coin | 95% CI | flag |
|---|---|---|---|---|---|
| NBA ML fav: hold | 87190 | 69.4% | -4.9% | -5.3% .. -4.5% |  |
| NBA ML fav: always close at pregame (T-1m) | 87190 | 2.4% | -9.6% | -9.6% .. -9.6% |  |
| NBA ML fav: always close at 10% | 87190 | 18.0% | -9.3% | -9.4% .. -9.3% |  |
| NBA ML fav: always close at 25% | 87190 | 33.3% | -8.6% | -8.8% .. -8.5% |  |
| NBA ML fav: close at 25% only if p<0.2 (salvage) | 87190 | 69.4% | -4.8% | -5.2% .. -4.3% |  |
| NBA ML fav: close at 25% only if p>0.8 (lock in) | 87190 | 55.7% | -8.7% | -9.1% .. -8.3% |  |
| NBA ML fav: always close at 50% | 87190 | 44.5% | -8.5% | -8.8% .. -8.3% |  |
| NBA ML fav: close at 50% only if p<0.2 (salvage) | 87190 | 69.3% | -4.2% | -4.6% .. -3.7% |  |
| NBA ML fav: close at 50% only if p>0.8 (lock in) | 87190 | 59.9% | -10.1% | -10.5% .. -9.6% |  |
| NBA ML fav: always close at 75% | 87190 | 52.4% | -9.1% | -9.4% .. -8.8% |  |
| NBA ML fav: close at 75% only if p<0.2 (salvage) | 87190 | 69.1% | -3.9% | -4.3% .. -3.4% |  |
| NBA ML fav: close at 75% only if p>0.8 (lock in) | 87190 | 62.1% | -10.6% | -11.0% .. -10.2% |  |
| NBA ML fav: always close at 90% | 87190 | 57.0% | -9.8% | -10.1% .. -9.4% |  |
| NBA ML fav: close at 90% only if p<0.2 (salvage) | 87190 | 69.2% | -4.0% | -4.4% .. -3.5% |  |
| NBA ML fav: close at 90% only if p>0.8 (lock in) | 87190 | 63.1% | -10.7% | -11.1% .. -10.3% |  |
| NBA ML fav: always close at 97% | 87190 | 60.3% | -10.2% | -10.6% .. -9.9% |  |
| NBA ML fav: always close at 99.5% | 87190 | 61.8% | -10.3% | -10.7% .. -9.9% |  |
| NBA ML dog: hold | 87190 | 30.6% | -1.9% | -3.2% .. -0.7% |  |
| NBA ML dog: always close at pregame (T-1m) | 87190 | 11.4% | -7.4% | -7.6% .. -7.3% |  |
| NBA ML dog: always close at 10% | 87190 | 32.9% | -8.3% | -8.5% .. -8.1% |  |
| NBA ML dog: always close at 25% | 87190 | 35.5% | -10.9% | -11.2% .. -10.5% |  |
| NBA ML dog: close at 25% only if p<0.2 (salvage) | 87190 | 31.0% | +2.2% | 1.2% .. 3.2% | **+EV (exploitable)** |
| NBA ML dog: close at 25% only if p>0.8 (lock in) | 87190 | 30.6% | -2.2% | -3.4% .. -0.9% |  |
| NBA ML dog: always close at 50% | 87190 | 36.1% | -11.6% | -12.1% .. -11.0% |  |
| NBA ML dog: close at 50% only if p<0.2 (salvage) | 87190 | 30.3% | +3.5% | 2.4% .. 4.6% | **+EV (exploitable)** |
| NBA ML dog: close at 50% only if p>0.8 (lock in) | 87190 | 30.7% | -3.9% | -5.1% .. -2.7% |  |
| NBA ML dog: always close at 75% | 87190 | 34.9% | -9.6% | -10.4% .. -8.8% |  |
| NBA ML dog: close at 75% only if p<0.2 (salvage) | 87190 | 30.3% | +3.1% | 1.9% .. 4.2% | **+EV (exploitable)** |
| NBA ML dog: close at 75% only if p>0.8 (lock in) | 87190 | 30.9% | -6.2% | -7.4% .. -5.0% |  |
| NBA ML dog: always close at 90% | 87190 | 33.7% | -7.0% | -7.9% .. -6.0% |  |
| NBA ML dog: close at 90% only if p<0.2 (salvage) | 87190 | 30.4% | +2.3% | 1.1% .. 3.5% | **+EV (exploitable)** |
| NBA ML dog: close at 90% only if p>0.8 (lock in) | 87190 | 30.8% | -7.5% | -8.7% .. -6.4% |  |
| NBA ML dog: always close at 97% | 87190 | 32.4% | -5.4% | -6.5% .. -4.4% |  |
| NBA ML dog: always close at 99.5% | 87190 | 31.7% | -5.0% | -6.1% .. -3.9% |  |
| NBA spread home: hold | 87190 | 49.2% | -4.8% | -5.4% .. -4.2% |  |
| NBA spread home: always close at pregame (T-1m) | 87190 | 0.0% | -10.0% | -10.0% .. -10.0% |  |
| NBA spread home: always close at 10% | 87190 | 26.9% | -10.1% | -10.2% .. -10.0% |  |
| NBA spread home: always close at 25% | 87190 | 38.2% | -9.8% | -10.0% .. -9.6% |  |
| NBA spread home: close at 25% only if p<0.2 (salvage) | 87190 | 49.0% | -4.1% | -4.7% .. -3.5% |  |
| NBA spread home: close at 25% only if p>0.8 (lock in) | 87190 | 49.4% | -5.8% | -6.4% .. -5.2% |  |
| NBA spread home: always close at 50% | 87190 | 43.4% | -9.9% | -10.2% .. -9.6% |  |
| NBA spread home: close at 50% only if p<0.2 (salvage) | 87190 | 48.6% | -2.8% | -3.4% .. -2.2% |  |
| NBA spread home: close at 50% only if p>0.8 (lock in) | 87190 | 49.9% | -8.5% | -9.1% .. -7.9% |  |
| NBA spread home: always close at 75% | 87190 | 46.4% | -9.9% | -10.3% .. -9.5% |  |
| NBA spread home: close at 75% only if p<0.2 (salvage) | 87190 | 48.5% | -2.9% | -3.5% .. -2.3% |  |
| NBA spread home: close at 75% only if p>0.8 (lock in) | 87190 | 50.0% | -9.8% | -10.4% .. -9.2% |  |
| NBA spread home: always close at 90% | 87190 | 47.9% | -10.1% | -10.6% .. -9.6% |  |
| NBA spread home: close at 90% only if p<0.2 (salvage) | 87190 | 48.7% | -3.5% | -4.1% .. -2.8% |  |
| NBA spread home: close at 90% only if p>0.8 (lock in) | 87190 | 49.9% | -10.0% | -10.6% .. -9.5% |  |
| NBA spread home: always close at 97% | 87190 | 48.9% | -10.0% | -10.6% .. -9.5% |  |
| NBA spread home: always close at 99.5% | 87190 | 49.1% | -10.1% | -10.6% .. -9.5% |  |
| NBA total over: hold | 87190 | 51.1% | -2.9% | -3.5% .. -2.3% |  |
| NBA total over: always close at pregame (T-1m) | 87190 | 0.0% | -10.0% | -10.0% .. -10.0% |  |
| NBA total over: always close at 10% | 87190 | 2.3% | -26.0% | -26.1% .. -25.9% | **punitive (< -15%)** |
| NBA total over: always close at 25% | 87190 | 35.8% | -9.3% | -9.5% .. -9.1% |  |
| NBA total over: close at 25% only if p<0.2 (salvage) | 87190 | 51.1% | -2.6% | -3.2% .. -1.9% |  |
| NBA total over: close at 25% only if p>0.8 (lock in) | 87190 | 51.1% | -3.7% | -4.3% .. -3.1% |  |
| NBA total over: always close at 50% | 87190 | 43.2% | -9.0% | -9.3% .. -8.7% |  |
| NBA total over: close at 50% only if p<0.2 (salvage) | 87190 | 51.0% | -0.1% | -0.7% .. 0.5% |  |
| NBA total over: close at 50% only if p>0.8 (lock in) | 87190 | 51.2% | -7.3% | -7.9% .. -6.7% |  |
| NBA total over: always close at 75% | 87190 | 47.1% | -8.6% | -9.0% .. -8.2% |  |
| NBA total over: close at 75% only if p<0.2 (salvage) | 87190 | 50.9% | +0.3% | -0.3% .. 0.9% | +EV? (CI spans 0) |
| NBA total over: close at 75% only if p>0.8 (lock in) | 87190 | 51.2% | -9.1% | -9.7% .. -8.5% |  |
| NBA total over: always close at 90% | 87190 | 46.6% | -12.3% | -12.8% .. -11.8% |  |
| NBA total over: close at 90% only if p<0.2 (salvage) | 87190 | 50.8% | -0.9% | -1.5% .. -0.3% |  |
| NBA total over: close at 90% only if p>0.8 (lock in) | 87190 | 51.1% | -9.0% | -9.6% .. -8.4% |  |
| NBA total over: always close at 97% | 87190 | 43.1% | -19.3% | -19.8% .. -18.7% | **punitive (< -15%)** |
| NBA total over: always close at 99.5% | 87190 | 44.7% | -18.3% | -18.8% .. -17.7% | **punitive (< -15%)** |
| NBA prop over: hold | 87190 | 50.0% | -4.8% | -5.4% .. -4.2% |  |
| NBA prop over: always close at pregame (T-1m) | 87190 | 0.0% | -10.0% | -10.0% .. -10.0% |  |
| NBA prop over: always close at 10% | 87190 | 50.0% | -4.8% | -5.4% .. -4.2% |  |
| NBA prop over: always close at 25% | 87190 | 50.0% | -4.8% | -5.4% .. -4.2% |  |
| NBA prop over: always close at 50% | 87190 | 50.0% | -4.8% | -5.4% .. -4.2% |  |
| NBA prop over: always close at 75% | 87190 | 50.0% | -4.8% | -5.4% .. -4.2% |  |
| NBA prop over: always close at 90% | 87190 | 50.0% | -4.8% | -5.4% .. -4.2% |  |
| NBA prop over: always close at 97% | 87190 | 50.0% | -4.8% | -5.4% .. -4.2% |  |
| NBA prop over: always close at 99.5% | 87190 | 50.0% | -4.8% | -5.4% .. -4.2% |  |
| NFL ML fav: hold | 18677 | 65.1% | -4.0% | -5.1% .. -3.0% |  |
| NFL ML fav: always close at pregame (T-1m) | 18677 | 2.6% | -9.7% | -9.8% .. -9.6% |  |
| NFL ML fav: always close at 10% | 18677 | 8.2% | -9.0% | -9.1% .. -8.9% |  |
| NFL ML fav: always close at 25% | 18677 | 29.2% | -8.0% | -8.2% .. -7.8% |  |
| NFL ML fav: close at 25% only if p<0.2 (salvage) | 18677 | 65.1% | -4.0% | -5.1% .. -3.0% |  |
| NFL ML fav: close at 25% only if p>0.8 (lock in) | 18677 | 56.7% | -8.1% | -9.1% .. -7.1% |  |
| NFL ML fav: always close at 50% | 18677 | 45.3% | -7.1% | -7.6% .. -6.7% |  |
| NFL ML fav: close at 50% only if p<0.2 (salvage) | 18677 | 65.1% | -3.2% | -4.2% .. -2.1% |  |
| NFL ML fav: close at 50% only if p>0.8 (lock in) | 18677 | 59.9% | -11.3% | -12.3% .. -10.3% |  |
| NFL ML fav: always close at 75% | 18677 | 53.2% | -7.9% | -8.5% .. -7.2% |  |
| NFL ML fav: close at 75% only if p<0.2 (salvage) | 18677 | 65.1% | -2.3% | -3.3% .. -1.3% |  |
| NFL ML fav: close at 75% only if p>0.8 (lock in) | 18677 | 62.2% | -11.2% | -12.2% .. -10.3% |  |
| NFL ML fav: always close at 90% | 18677 | 57.7% | -8.9% | -9.8% .. -8.1% |  |
| NFL ML fav: close at 90% only if p<0.2 (salvage) | 18677 | 65.1% | -2.4% | -3.4% .. -1.4% |  |
| NFL ML fav: close at 90% only if p>0.8 (lock in) | 18677 | 62.9% | -10.6% | -11.6% .. -9.6% |  |
| NFL ML fav: always close at 97% | 18677 | 60.7% | -9.5% | -10.4% .. -8.6% |  |
| NFL ML fav: always close at 99.5% | 18677 | 62.5% | -9.5% | -10.5% .. -8.6% |  |
| NFL ML dog: hold | 18677 | 34.7% | -4.4% | -6.5% .. -2.3% |  |
| NFL ML dog: always close at pregame (T-1m) | 18677 | 12.4% | -8.1% | -8.3% .. -7.8% |  |
| NFL ML dog: always close at 10% | 18677 | 19.1% | -10.0% | -10.3% .. -9.8% |  |
| NFL ML dog: always close at 25% | 18677 | 30.1% | -12.7% | -13.1% .. -12.2% |  |
| NFL ML dog: close at 25% only if p<0.2 (salvage) | 18677 | 35.6% | +4.6% | 2.7% .. 6.6% | **+EV (exploitable)** |
| NFL ML dog: close at 25% only if p>0.8 (lock in) | 18677 | 34.7% | -4.4% | -6.6% .. -2.3% |  |
| NFL ML dog: always close at 50% | 18677 | 35.5% | -14.8% | -15.7% .. -14.0% |  |
| NFL ML dog: close at 50% only if p<0.2 (salvage) | 18677 | 35.2% | +7.0% | 4.9% .. 9.0% | **+EV (exploitable)** |
| NFL ML dog: close at 50% only if p>0.8 (lock in) | 18677 | 34.7% | -6.1% | -8.2% .. -4.0% |  |
| NFL ML dog: always close at 75% | 18677 | 37.1% | -12.9% | -14.2% .. -11.6% |  |
| NFL ML dog: close at 75% only if p<0.2 (salvage) | 18677 | 35.0% | +3.4% | 1.3% .. 5.4% | **+EV (exploitable)** |
| NFL ML dog: close at 75% only if p>0.8 (lock in) | 18677 | 34.7% | -9.3% | -11.3% .. -7.2% |  |
| NFL ML dog: always close at 90% | 18677 | 36.6% | -10.0% | -11.6% .. -8.3% |  |
| NFL ML dog: close at 90% only if p<0.2 (salvage) | 18677 | 34.8% | +0.7% | -1.4% .. 2.8% | +EV? (CI spans 0) |
| NFL ML dog: close at 90% only if p>0.8 (lock in) | 18677 | 34.7% | -10.7% | -12.7% .. -8.7% |  |
| NFL ML dog: always close at 97% | 18677 | 35.9% | -8.6% | -10.4% .. -6.8% |  |
| NFL ML dog: always close at 99.5% | 18677 | 35.3% | -8.3% | -10.2% .. -6.4% |  |
| NFL spread home: hold | 18677 | 49.9% | -3.7% | -5.0% .. -2.3% |  |
| NFL spread home: always close at pregame (T-1m) | 18677 | 0.0% | -10.0% | -10.0% .. -10.0% |  |
| NFL spread home: always close at 10% | 18677 | 11.3% | -9.7% | -9.9% .. -9.6% |  |
| NFL spread home: always close at 25% | 18677 | 31.3% | -9.6% | -9.9% .. -9.3% |  |
| NFL spread home: close at 25% only if p<0.2 (salvage) | 18677 | 49.9% | -3.6% | -4.9% .. -2.3% |  |
| NFL spread home: close at 25% only if p>0.8 (lock in) | 18677 | 49.9% | -3.7% | -5.1% .. -2.4% |  |
| NFL spread home: always close at 50% | 18677 | 42.4% | -9.3% | -9.9% .. -8.7% |  |
| NFL spread home: close at 50% only if p<0.2 (salvage) | 18677 | 49.9% | -1.1% | -2.4% .. 0.2% |  |
| NFL spread home: close at 50% only if p>0.8 (lock in) | 18677 | 49.9% | -7.5% | -8.8% .. -6.2% |  |
| NFL spread home: always close at 75% | 18677 | 46.6% | -9.0% | -9.9% .. -8.1% |  |
| NFL spread home: close at 75% only if p<0.2 (salvage) | 18677 | 49.9% | -0.1% | -1.4% .. 1.2% |  |
| NFL spread home: close at 75% only if p>0.8 (lock in) | 18677 | 49.9% | -10.1% | -11.4% .. -8.8% |  |
| NFL spread home: always close at 90% | 18677 | 48.6% | -8.8% | -9.9% .. -7.8% |  |
| NFL spread home: close at 90% only if p<0.2 (salvage) | 18677 | 49.9% | -1.1% | -2.4% .. 0.2% |  |
| NFL spread home: close at 90% only if p>0.8 (lock in) | 18677 | 49.9% | -10.2% | -11.4% .. -8.9% |  |
| NFL spread home: always close at 97% | 18677 | 49.5% | -8.9% | -10.0% .. -7.7% |  |
| NFL spread home: always close at 99.5% | 18677 | 49.7% | -9.0% | -10.2% .. -7.8% |  |
| NFL total over: hold | 18677 | 50.0% | -5.0% | -6.3% .. -3.6% |  |
| NFL total over: always close at pregame (T-1m) | 18677 | 0.0% | -10.0% | -10.0% .. -10.0% |  |
| NFL total over: always close at 10% | 18677 | 13.3% | -9.9% | -10.0% .. -9.7% |  |
| NFL total over: always close at 25% | 18677 | 31.4% | -9.7% | -10.0% .. -9.4% |  |
| NFL total over: close at 25% only if p<0.2 (salvage) | 18677 | 50.0% | -4.9% | -6.3% .. -3.5% |  |
| NFL total over: close at 25% only if p>0.8 (lock in) | 18677 | 50.0% | -5.2% | -6.5% .. -3.8% |  |
| NFL total over: always close at 50% | 18677 | 42.1% | -9.7% | -10.3% .. -9.1% |  |
| NFL total over: close at 50% only if p<0.2 (salvage) | 18677 | 50.0% | -2.3% | -3.7% .. -1.0% |  |
| NFL total over: close at 50% only if p>0.8 (lock in) | 18677 | 50.0% | -8.9% | -10.2% .. -7.5% |  |
| NFL total over: always close at 75% | 18677 | 46.2% | -9.7% | -10.6% .. -8.8% |  |
| NFL total over: close at 75% only if p<0.2 (salvage) | 18677 | 50.0% | -1.4% | -2.8% .. -0.1% |  |
| NFL total over: close at 75% only if p>0.8 (lock in) | 18677 | 50.0% | -11.4% | -12.7% .. -10.1% |  |
| NFL total over: always close at 90% | 18677 | 48.2% | -9.7% | -10.8% .. -8.6% |  |
| NFL total over: close at 90% only if p<0.2 (salvage) | 18677 | 50.0% | -2.2% | -3.5% .. -0.9% |  |
| NFL total over: close at 90% only if p>0.8 (lock in) | 18677 | 50.0% | -11.6% | -12.9% .. -10.3% |  |
| NFL total over: always close at 97% | 18677 | 47.7% | -11.3% | -12.5% .. -10.1% |  |
| NFL total over: always close at 99.5% | 18677 | 48.0% | -10.2% | -11.5% .. -9.0% |  |
| NFL prop over: hold | 18677 | 49.0% | -6.8% | -8.1% .. -5.4% |  |
| NFL prop over: always close at pregame (T-1m) | 18677 | 0.0% | -10.0% | -10.0% .. -10.0% |  |
| NFL prop over: always close at 10% | 18677 | 49.0% | -6.8% | -8.1% .. -5.4% |  |
| NFL prop over: always close at 25% | 18677 | 49.0% | -6.8% | -8.1% .. -5.4% |  |
| NFL prop over: always close at 50% | 18677 | 49.0% | -6.8% | -8.1% .. -5.4% |  |
| NFL prop over: always close at 75% | 18677 | 49.0% | -6.8% | -8.1% .. -5.4% |  |
| NFL prop over: always close at 90% | 18677 | 49.0% | -6.8% | -8.1% .. -5.4% |  |
| NFL prop over: always close at 97% | 18677 | 49.0% | -6.8% | -8.1% .. -5.4% |  |
| NFL prop over: always close at 99.5% | 18677 | 49.0% | -6.8% | -8.1% .. -5.4% |  |
#### Close bet on a 3-leg NBA parlay
| market | bets | hit | EV/coin | 95% CI | flag |
|---|---|---|---|---|---|
| NBA 3-leg parlay (staggered starts), hold | 21894 | 12.4% | -12.0% | -16.5% .. -7.5% |  |
| NBA 3-leg parlay, always close when last game at pregame (T-1m) | 21894 | 0.0% | -17.8% | -17.8% .. -17.7% | **punitive (< -15%)** |
| NBA 3-leg parlay, always close when last game at 10% | 21894 | 32.5% | -17.3% | -18.7% .. -15.8% | **punitive (< -15%)** |
| NBA 3-leg parlay, always close when last game at 25% | 21894 | 29.8% | -16.6% | -18.8% .. -14.3% | punitive? (CI spans -15%) |
| NBA 3-leg parlay, always close when last game at 50% | 21894 | 23.5% | -17.4% | -19.9% .. -15.0% | punitive? (CI spans -15%) |
| NBA 3-leg parlay, always close when last game at 75% | 21894 | 17.6% | -17.5% | -20.7% .. -14.3% | punitive? (CI spans -15%) |
| NBA 3-leg parlay, always close when last game at 90% | 21894 | 15.5% | -16.7% | -20.3% .. -13.1% | punitive? (CI spans -15%) |
| NBA 3-leg parlay, always close when last game at 97% | 21894 | 14.0% | -16.5% | -20.2% .. -12.8% | punitive? (CI spans -15%) |
| NBA 3-leg parlay, always close when last game at 99.5% | 21894 | 13.3% | -16.0% | -20.1% .. -11.8% | punitive? (CI spans -15%) |

#### Live / Close at uniform-random elapsed fraction in [2%, 94%]
| market | bets | hit | EV/coin | 95% CI | flag |
|---|---|---|---|---|---|
| NBA live ML at uniform-random time, home | 174380 | 57.1% | -16.4% | -17.0% .. -15.7% | **punitive (< -15%)** |
| NBA live ML at uniform-random time, naive (both sides) | 348760 | 50.0% | -20.4% | -20.8% .. -20.0% | **punitive (< -15%)** |
| NBA live ML at uniform-random time, away | 174380 | 42.9% | -24.4% | -25.3% .. -23.6% | **punitive (< -15%)** |
| NBA live total at uniform-random time, over | 174380 | 61.0% | +16.3% | 15.8% .. 16.9% | **+EV (exploitable)** |
| NBA live total at uniform-random time, naive (both sides) | 348760 | 50.0% | -4.6% | -4.6% .. -4.6% |  |
| NBA live total at uniform-random time, under | 174380 | 39.0% | -25.6% | -26.2% .. -25.1% | **punitive (< -15%)** |
| NBA pregame total over, always close at uniform-random time | 174380 | 30.0% | -19.3% | -19.6% .. -19.0% | **punitive (< -15%)** |
| NBA pregame total under, always close at uniform-random time | 174380 | 51.6% | -0.4% | -0.7% .. -0.1% |  |
| NFL live ML at uniform-random time, home | 37354 | 57.3% | -20.8% | -21.9% .. -19.7% | **punitive (< -15%)** |
| NFL live ML at uniform-random time, naive (both sides) | 74708 | 49.9% | -27.7% | -28.1% .. -27.4% | **punitive (< -15%)** |
| NFL live ML at uniform-random time, away | 37354 | 42.4% | -34.6% | -35.9% .. -33.4% | **punitive (< -15%)** |
| NFL live total at uniform-random time, over | 37354 | 53.6% | +2.3% | 1.0% .. 3.6% | **+EV (exploitable)** |
| NFL live total at uniform-random time, naive (both sides) | 74708 | 50.0% | -4.7% | -4.7% .. -4.7% |  |
| NFL live total at uniform-random time, under | 37354 | 46.4% | -11.7% | -13.0% .. -10.4% |  |
| NFL pregame total over, always close at uniform-random time | 37354 | 33.2% | -12.6% | -13.2% .. -12.0% |  |
| NFL pregame total under, always close at uniform-random time | 37354 | 40.2% | -7.1% | -7.7% .. -6.5% |  |
