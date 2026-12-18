# 04 - Domain logic (`packages/core`, `packages/odds`)

Scope: the pure domain package (`packages/core/src`: odds math, grading, slips, SGP/teaser/round robin/close/futures/live, seasons and timezone, boards and Sharpness, contests/Elo, pools, brackets, leagues, progression, streaks, missions, achievements, health, push) and the simulated odds provider (`packages/odds/src`). Method: read the code, cross-check against `docs/game-design/`, and prove numeric claims with throwaway scripts run with `tsx` (scripts live outside the repo; the snippets that matter are quoted inline). Severity scale as in [README](README.md).

---

### D-01 Live scores leak the final score; live totals/moneylines and in-play Close are beatable with a one-line estimator
- **Severity:** Critical
- **Status:** Confirmed (measured)
- **Evidence:** `packages/odds/src/simulated.ts:338-347` - the in-play score is the *final* score scaled by a cumulative path:
  ```ts
  const fin = finalScore(seed, f);
  ...
  home: Math.round(fin.homeScore * cumulativePath(seed, f, "home")[i]!),
  ```
  `cumulativePath` (`:321-330`) is a sum of 48/60 weights `0.25 + U(0,1)`, so `cum[i]` is tightly concentrated around `i/steps`. `liveHomeWinProb`/`liveOverProb` (`:386-405`) price the rest of the game as if it were still unknown: remaining total ~ N(expectedTotal x r, totalSd x sqrt(r)). In reality `finalTotal ~= liveTotal / elapsed` with a ~3% error.
  Scratch test (seed `alpha`, 300 days of fixtures, bet the live total in the direction of `(home+away)/elapsed` vs the posted live line, 100 coins at the posted price):

  | league | elapsed | bets | win % | ROI |
  |---|---|---|---|---|
  | NBA | 0.25 / 0.50 / 0.75 | 1197 | 68.9 / 67.8 / 66.8 | +31% / +29% / +27% |
  | NFL | 0.25 / 0.50 / 0.75 | 254 | 85.8 / 92.5 / 87.0 | +64% / +76% / +65% |

  Same flaw through Close bet: closing a pregame "over -110" whenever the estimator says it will lose, using `legFairProbability` (which reuses `liveModel`, `:646-684`) and `closeValue`, recovers on average **+15 to +66 coins per 100 staked** (more the earlier you close) versus holding it.
- **Why it matters:** Any attentive player (no code access needed; the live score and clock are on screen) has a large, repeatable edge on live markets and on Close. That corrupts every coin board, Sharpness, contests, and the season board that carries a real-world prize (`SEASON_PRIZE` in `tuning.ts`). It also teaches "find the edge in live betting", the opposite of the project's principles.
- **Suggested fix:** Generate the game forward instead of backward: simulate the scoring path as a random walk (per-step increments drawn from the remaining-game distribution) and define the final score as the path's end. Then the live model's conditional distribution is actually correct. If keeping final-first generation, at minimum price live markets from the true conditional (`final ~= live/elapsed`, small variance) - but that makes live markets pointless; the forward simulation is the right fix. Add a calibration test: for N fixtures, the live `P(over)` should be calibrated (Brier/ bucket test) against outcomes at several elapsed fractions.

### D-02 Every result is a public function of a documented seed (`ODDS_SEED=alpha`)
- **Severity:** Critical
- **Status:** Confirmed
- **Evidence:** `packages/odds/src/simulated.ts:24-25` ("Every output of this provider is a pure function of (seed, event id, now)"); `finalScore` `:273-293` seeds from `${seed}|score|${f.id}`; `apps/web/src/server/provider.ts:6` defaults the seed to `"alpha"`; `.env.example:23` `ODDS_SEED=alpha`; `docs/HANDOFF.md:49` lists `ODDS_SEED=alpha` as the deployed value.
- **Why it matters:** Anyone with the repository (or who guesses the default) can compute every future final score, player stat line, cancellation and futures winner: `new SimulatedOddsProvider({ seed: "alpha" }).getEvents([id], farFuture)`. Even with a private seed, a low-entropy word can be brute-forced offline: matchups (`fixturesForDay`, `:217-223`) and lines are public and are a pure function of the seed, so candidate seeds can be tested against the visible board. Combined with the season prize, this is a straightforward cheat.
- **Suggested fix:** Treat the seed as a secret: require a high-entropy `ODDS_SEED` in production (fail fast if it is missing, short, or equals a documented value), remove the value from HANDOFF, rotate the deployed seed. Better: derive the *outcome* RNG from a separate server secret (HMAC(secret, eventId)) that is never used for anything public, so matchups/lines cannot be used to confirm a guess. Long term, D-01's forward simulation can also draw outcomes from a secret committed at kickoff.

### D-03 Single-bet payouts use floating point and are sometimes 1 coin short of the exact round-down
- **Severity:** Low
- **Status:** Confirmed (measured)
- **Evidence:** `packages/core/src/slip.ts:12-19` computes every payout as `Math.floor(stake * product(americanToDecimal(...)))`; `settleBet` (`grading.ts:58`) and placement (`apps/web/src/server/bet-services.ts:389`, `services.ts:386`) use it for singles too. `odds.ts:44-47` already has the exact integer version, `americanPayout`, used only by teasers/futures/onboarding. Over stakes 1..2000 x prices -1000..+1000 the two disagree **6,524 times**, always 1 coin low, e.g. stake 98 @ -980: float 107, exact 108; stake 49 @ -980: 53 vs 54.
- **Why it matters:** CLAUDE.md says payouts round down; the intent is floor of the true value, not of a float that landed at `x.9999999`. Small, but it is a silent coin discrepancy between two "payout" functions of the same package, and the Bet-of-the-day/teaser paths compute differently from the main path.
- **Suggested fix:** For singles call `americanPayout`. For parlays, compute in rationals: each price is `n/d` with `n = 100 + a, d = 100` (plus) or `n = -a + 100, d = -a` (minus); multiply numerators and denominators as `BigInt` and `floor(stake * N / D)`. Add a property test asserting `potentialPayout(s, [leg]) === americanPayout(s, leg.odds)`.

### D-04 Close bet floors a dying leg at 1%: a dead 10-leg parlay closes for ~9.7x its stake
- **Severity:** High
- **Status:** Confirmed (measured)
- **Evidence:** `packages/core/src/close.ts:34` `fair *= dec * Math.min(CLOSE_PROB_MAX, Math.max(CLOSE_PROB_MIN, l.fairProb));` with `CLOSE_PROB_MIN = 0.01` (`tuning.ts`). Scratch: 9 won legs at +100 and a last open leg whose true probability is 1e-7, stake 1,000 -> `closeValue` returns `{ value: 9728, fairValue: 10240 }`; true value is ~0. A dead +100 single still closes for 3.8% of stake. Compounding it: the quote path (`apps/web/src/server/bet-services.ts:472-512`) never checks market status, and `legFairProbability` (`packages/odds/src/simulated.ts:646-684`) keeps pricing in the last 5% of the game where live markets are suspended (`LIVE_SUSPEND_ELAPSED`), with `r` floored at `LIVE_MIN_REMAINING = 0.01`. So Close is open exactly when outcomes are near certain.
- **Why it matters:** Creates coins that the bet's real value never supported; the more legs, the larger the salvage (1% of potential payout). Players chasing the season board would learn "build long parlays, close the dead ones at the buzzer". The game-design doc frames the clamp as "avoid zero/full values" (`tuning.md:227`), which is a display concern, not a pricing one.
- **Suggested fix:** Do not clamp upward: if `fairProb < CLOSE_PROB_MIN`, refuse (`value_too_low` / `not_priced`) instead of pricing at the floor. Keep the 0.99 cap (it only lowers value). Refuse a Close quote when any open leg's market is suspended (mirror `LIVE_SUSPEND_ELAPSED`). Add a test: `closeValue` <= `stake x product(won decimals) x product(open decimals x p)` for all p, i.e. never above the unclamped fair value.

### D-05 SGP correlation model overstates joint probability: realised house hold 25-55%
- **Severity:** Medium
- **Status:** Confirmed (measured)
- **Evidence:** `packages/core/src/sgp.ts:146-169` multiplies pairwise joint/independent ratios and caps at the least likely leg. Scratch backtest against the simulated feed itself (seed `alpha`, 2 years, every game, priced with `priceSgp`, settled with `gradeLeg`):

  | combo | league | modelled hit | realised hit | player ROI |
  |---|---|---|---|---|
  | total over + 5 props over | NBA | 5.10% | 3.58% | -49% |
  | total under + 5 props under | NBA | 5.10% | 3.17% | -56% |
  | over + home ML + 2 home props over | NFL | 20.0% | 13.9% | -45% |
  | home spread + 3 home props over | NFL | 26.7% | 20.7% | -35% |

  Causes: `SGP_PROP_SCORE_CORR` is derived from the simulator's elasticity but the feed clamps the ratio (`simulated.ts:603` `clamp(actual/exp, 0.5, 1.6)`), caps NBA teammates at the team score (`:608-615`), and the prop line is set from `p.expected` before the game-script adjustment; the pairwise-product extension to 3+ legs is also not exact for a Gaussian copula.
- **Why it matters:** `docs/PRINCIPLES.md` asks for "realistic odds"; ordinary parlays here hold ~9% per leg pair, SGPs hold several times that. Players who like SGPs (a highlighted feature) bleed bankroll far faster than the UI's "Legs are related, so the price is adjusted" suggests, which distorts season boards toward people who avoid them.
- **Suggested fix:** Calibrate empirically: a test in `packages/odds` that backtests a fixed set of SGP shapes over N simulated games and asserts realised/modelled hit ratio in [0.9, 1.1]. Either fit `SGP_PROP_SCORE_CORR` to the feed (regress final stat on team score) or compute the joint by a small deterministic Monte Carlo over the feed's own generator (it is cheap and already pure). Record the target SGP hold in `tuning.md`.

### D-06 Teaser "best case below 1.0 EV" test checks the average leg, not the best case
- **Severity:** Low
- **Status:** Confirmed (measured); selective +EV is Plausible
- **Evidence:** `packages/core/src/advanced.test.ts:262-271` hard-codes `NFL: 0.726` = Phi(6/10), i.e. the total line sitting exactly on the expected total. The feed's total line is `Math.floor(expectedTotal) + 0.5` (`simulated.ts:488`), so the expectation can sit up to 0.5 above the line: best case Phi(6.5/10) = 0.742, giving EV 1.009 (2 legs), 1.021 (3), 1.031 (4). Measured over 1,000 days per seed, NFL total teasers realise EV 0.977-0.990 (seeds `alpha`, `b`), already past the `tuning.md:213` re-evaluation trigger ("Realized teaser ROI > -3%"). Team pace is a fixed per-team constant (`teamProfile`, `simulated.ts:201-214`), so a player can learn `expectedTotal` from past lines and select the over-teasers where it sits above the line.
- **Why it matters:** The doc claim and the test give false comfort; a teaser-only strategy is roughly break-even and selectively positive.
- **Suggested fix:** Make the test use the true best case (`Phi((pts + 0.5)/sd)`), and shorten the NFL table (for example 2 legs -130, 3 legs +140) or move totals by 5 points in NFL. Add a backtest-style test against the feed as for D-05.

### D-07 Pregame moneyline clamp at 90% makes extreme favourites positive EV
- **Severity:** Low
- **Status:** Confirmed (by calculation)
- **Evidence:** `simulated.ts:433` `clamp(normalCdf(f.expectedMargin / marginSd), PROB_MIN, PROB_MAX)` with `PROB_MAX = 0.9`; outcomes are drawn from the unclamped normal (`finalScore`, `:276`). NBA expected margins reach 22.5 (ratings clamped at +-2 sd plus home edge), true P(win) = Phi(22.5/12) = 0.97, posted about -1580 (decimal 1.063): EV = 0.97 x 1.063 = 1.031. Roughly 3% of NBA games have a favourite past the clamp.
- **Why it matters:** A learnable, risk-free-looking edge (and a natural parlay filler) that the doc's "sane price range" rationale (`tuning.md:65`) did not intend.
- **Suggested fix:** When the clamp binds, either do not offer the moneyline (spread only) or clamp the *outcome model* too (e.g. shrink `expectedMargin` so Phi stays within the clamp). Add a test that every posted price has EV < 1 under the model.

### D-08 League standings rank by raw wins while byes leave members with unequal games played
- **Severity:** Medium
- **Status:** Confirmed (by construction)
- **Evidence:** `packages/core/src/leagues.ts:81-118` (`roundRobinPairings`: odd roster gets a phantom, one bye per week) and `:132-170` (`leagueStandings`: "Byes count as nothing", sorted by `wins`, then fewest losses). A month offers at most 4-5 Mondays and `leagueShape` (`:60-63`) turns the last one into playoffs, so a 5-member league plays 3 regular weeks of a 5-week cycle: three members get a bye and play 2 matches, two members play 3. Seeding for the top-4 playoff (`playoffSemis`, `:176-183`) is then decided partly by who drew a bye.
- **Why it matters:** Structural unfairness in a competitive mode; a member with a bye can only tie the max wins of a member without one.
- **Suggested fix:** Rank by win percentage (wins + 0.5 x draws) / games played, or award a bye as a win (common in fantasy leagues), or score byes as a match against the week's median profit. Document the choice in `brackets-and-leagues.md`. Add a test with 5 members over 3 weeks.

### D-09 Spread/total legs with a missing line are graded against 0 instead of voided
- **Severity:** Low
- **Status:** Confirmed
- **Evidence:** `packages/core/src/grading.ts:28-33` `const line = leg.line ?? 0;` for both spread and total. Player props with a null line are voided (`:15`), and SGP pricing has the same `?? 0` default (`sgp.ts:56`); the odds provider does the same (`simulated.ts:650`).
- **Why it matters:** A total leg with a lost line (bad data, a migration, a future provider) would grade every over as won. Inconsistent with the prop rule in the same function.
- **Suggested fix:** Treat a null line on spread/total as malformed: return `"void"` (and reject at placement). Make `line` a discriminated union per market type in `types.ts` so the compiler enforces it.

### D-10 Streak freezes are consumed even when they cannot save the streak
- **Severity:** Low
- **Status:** Confirmed
- **Evidence:** `packages/core/src/streaks.ts:60-75`: missed days spend freezes one by one; when they run out the streak breaks anyway, and the freezes already spent are gone (`freezes` stays decremented). A player with 2 freezes who misses 3 days loses both freezes and the streak. Also only one `BreakWindow` is honoured, so a gap that spans two separate self-chosen breaks counts the earlier one as missed days.
- **Why it matters:** Feels punitive and contradicts the copy ("a held freeze covers it"); it is the kind of loss-aversion mechanic the healthy-play docs try to avoid.
- **Suggested fix:** Count uncovered missed days first; spend freezes only if `freezes >= uncovered`. Accept a list of break windows.

### D-11 Futures prices ignore games in progress
- **Severity:** Low
- **Status:** Confirmed
- **Evidence:** `simulated.ts:733-739` treats a live game as still pending at its *pregame* probability, while the live score (D-01) already reveals the likely result. Futures stay open until 7 days before month end (`FUTURES_CLOSE_DAYS_BEFORE_END`).
- **Why it matters:** During the many hours of live games, futures for the affected teams are stale and bettable with information the book ignores.
- **Suggested fix:** Use the live win probability for live games (or suspend futures while a game that moves the top of the table is live).

### D-12 Season-board ties share rank 1; prize and champion XP have no tiebreak
- **Severity:** Low
- **Status:** Confirmed
- **Evidence:** `packages/core/src/leaderboard.ts:25-45`: the sort breaks ties by `settledBets` then `userId`, but the competition rank only compares `profit`, so equal profit means two rank-1 rows; `boardFinishXp` (`progression.ts:287-295`) pays `XP_SEASON_BOARD_CHAMPION` to both, and `SEASON_PRIZE` ("Season champion wins tickets") has no stated tiebreak. Contests break display order by `displayName` (`contests.ts:103`), other boards by `userId`: three different conventions.
- **Why it matters:** A real-world prize needs an unambiguous winner; coins are integers, so exact ties are plausible with few players (e.g. two players who never bet beyond the minimum).
- **Suggested fix:** Define a documented tiebreak for prize ranks (e.g. higher Sharpness, then earlier time of reaching the final profit) and apply it in rank assignment for rank 1 at least; unify tie conventions in one helper (`competitionRank(rows, key)`), which would also remove the five copies of the same rank loop.

### D-13 Duplicated primitives and small hygiene issues across core and odds
- **Severity:** Low
- **Status:** Confirmed
- **Evidence:**
  - `erf`/`normalCdf` implemented twice: `packages/core/src/normal.ts:5-15` and `packages/odds/src/simulated.ts:148-163` (odds already depends on core).
  - FNV-1a + mulberry32 three times: `packages/odds/src/prng.ts:14-47`, `packages/core/src/missions.ts:127-146` (`hashSeed`/`seededRandom`), `packages/core/src/brackets.ts:14-22` (`tiebreakHash`).
  - Probability to American twice with different rounding: `odds.ts:36-41` (`probabilityToAmerican`, nearest 1) and `simulated.ts:166-169` (`toAmerican`, nearest 5).
  - Team slug three times: `futures.ts:36-37`, `simulated.ts:73-74`, `progression.ts:249`.
  - Competition-rank loop copied five times (`leaderboard.ts` x4, `contests.ts:106-111`) plus `pools.ts:288` variant.
  - `"America/New_York"` hard-coded in `pools.ts:36,503,517` and `health.ts:58` instead of `BOOK_TIMEZONE`.
  - `index.ts:21-24` re-exports `./brackets` and `./leagues` twice.
  - Live/sim tunables (`LIVE_PRICE_BUCKET_MS`, `LIVE_SUSPEND_ELAPSED`, `BOOK_OVERROUND`, `PROB_MIN/MAX`, `CANCEL_RATE`) live in `simulated.ts`, already flagged "NOT CENTRALIZED" in `tuning.md:222-224`; `SGP_MODEL` duplicates `LEAGUE_CONFIG` SDs and needs a sync test instead of one source.
- **Why it matters:** Each copy can drift (the SGP/feed mismatch in D-05 is exactly that kind of drift); timezone literals defeat the single `BOOK_TIMEZONE` knob.
- **Suggested fix:** Export `normalCdf`, `rngFor`/`hashString`, `slugify`, `competitionRank` from core and import them in odds/web; have `simulated.ts` read `SGP_MODEL` SDs from core (or vice versa); use `BOOK_TIMEZONE` everywhere; delete the duplicate exports.

### D-14 Tests are example-based and miss the properties that matter most
- **Severity:** Medium
- **Status:** Confirmed
- **Evidence:** No property-based testing in `packages/core` or `packages/odds` (no fast-check or equivalent). Gaps that produced the findings above: no calibration test of live prices against outcomes (D-01); no test that Close never exceeds unclamped fair value (D-04; `advanced.test.ts:325` only checks against the potential payout); SGP checked against a Monte Carlo of its *own* latent model (`advanced.test.ts:163`), not against the feed (D-05); teaser calibration uses the mean case (D-06); no test that `potentialPayout` equals `americanPayout` for singles (D-03); no test with null spread/total lines (D-09); no uneven-bye league test (D-08). The season/timezone tests are good (DST, month and year edges), and grading covers pushes/voids.
- **Why it matters:** The code is mostly correct on the cases someone thought of; the costly bugs are in model calibration and invariants, which example tests rarely catch.
- **Suggested fix:** Add `fast-check` (dev dependency) for invariants: payout monotone in stake and odds and never above exact value; `settleBet` payout >= stake when no leg lost; `closeValue <= fair`; `seasonIdFor(seasonBounds(id).start) === id` for random ids; `levelForXp(xpForLevel(L)) === L`. Add a seeded backtest suite in `packages/odds` (live calibration, SGP and teaser hold, favourite EV) with tolerances, run in CI.

---

## What's done well
- `packages/core` is genuinely pure: no `Date.now()`, `Math.random()`, I/O or dependencies in non-test code; every clock-dependent function takes `now`, and the one RNG (`drawMission`) takes a seed. Types are tight (`satisfies`, discriminated `SlipError`/`CloseQuote` unions, `noUncheckedIndexedAccess`-style `!` only on proven indexes; almost no casts).
- Timezone handling is careful: `season.ts` derives New York boundaries by iterating the offset, uses calendar-day arithmetic for weeks/days, and the tests cover DST transitions and month/year rollovers. Futures close and bracket/league windows reuse these helpers.
- Odds conversion guards the (-100, 100) hole in both directions; `americanPayout` is exact integer math; grading handles moneyline ties, integer-line pushes, cancelled events (void) and missing prop stats (void) cleanly; teaser/SGP/standard settlement rules are explicit and tested.
- The simulated feed is deterministic per (seed, id, now) with key-derived RNG streams (call order never matters), fictional names only, and an explicit test that core's `SGP_MODEL` matches the feed's SDs.
- SGP never rewards negative correlation (factor floored at 1), forbids logically implied/contradictory combos, and uses a closed-form tetrachoric series rather than request-time Monte Carlo.
- Tunables are centralised in `tuning.ts` with doc comments, and `docs/game-design/tuning.md` matches the values spot-checked (Elo K, level curve, close margin/clamp, teaser table, SGP correlations, futures overround, moneyline overround and clamp); non-centralised sim knobs are honestly flagged there.
- Elo is zero-sum with a single rounded delta; bracket seeding/byes (`seedOrder`, `planBracket`) and the circle-method pairings are textbook-correct.

## Not covered
- Whether the web layer stores and settles teaser legs at the teased line, and round-robin/futures settlement paths (owned by the ledger area, `02-ledger-and-concurrency.md`).
- Statistical audit of Sharpness as a skill metric (z grows with sqrt(n), so volume is rewarded; live legs inflated by D-01 count toward it via `getSkillRows`, `packages/db/src/repo/leaderboard.ts:191-231`). Noted, not quantified.
- Pools/survivor and brackets were read for logic errors (none found beyond D-12's tie conventions); notifications, social and onboarding helpers were skimmed only.
- Whether the "streak at risk" push and volume missions square with healthy-play goals (product question; PRINCIPLES makes engagement the north star).
