# Audit 02: Coins, ledger, settlement and concurrency

Scope: wallet/ledger invariants, bet placement and settlement, Close bet, live betting, round robins/teasers/SGPs,
futures, contests/pools/brackets/leagues finalization, XP ledger, tick lease, daily top-up. Audited at commit
`028aab6` (2026-12-18). Read-only audit. Proofs of concept were scratch Vitest files importing `packages/odds/src/simulated.ts` and
`packages/core/src/*.ts` directly (not committed); each finding describes how to reproduce.

Severity: **Critical** = coins created/lost or exploitable by a normal user; **High** = invariant can break under
realistic conditions; **Medium** = correctness/fairness bug with bounded impact; **Low** = hygiene/defence in depth.

---

## L-01 Live score path is a scaled copy of the final score, so live totals/moneylines are predictable (+35% ROI)

- **Severity:** Critical (exploitable by any player, mints coins on the leaderboard)
- **Status:** Confirmed (scratch PoC)
- **Evidence:** `packages/odds/src/simulated.ts:331-340` (`liveScoreAt`):
  ```ts
  const fin = finalScore(seed, f);
  ...
  home: Math.round(fin.homeScore * cumulativePath(seed, f, "home")[i]!),
  away: Math.round(fin.awayScore * cumulativePath(seed, f, "away")[i]!),
  ```
  `cumulativePath` (`:313-323`) is a smooth cumulative share built from weights `0.25 + U(0,1)`, so the score at
  fraction `x` is roughly `x * final`. Meanwhile live prices (`liveModel`/`liveHomeWinProb`/`liveOverProb`,
  `:377-410`) assume the remaining play is fresh noise: `margin = h - a + expectedMargin * r`,
  `sd = marginSd * sqrt(r)`. The price therefore ignores the information the displayed score carries.
- **Proof:** a scratch Vitest script (98 simulated final games, seed "audit") that, at 25% or 50% of game time,
  projects `final ~= current / elapsed` and bets 100 coins on the implied side at the offered live price:
  - Totals: **+38.3% ROI** at 25% elapsed, **+34.7%** at 50% elapsed (98 bets each).
  - Moneyline: hit rate 78% / 88%, **+12% ROI**.
  The same mispricing feeds Close bet (`quoteCloseBet` uses `legFairProbability` -> `modelLegProbability`
  live branch), so a player can also close "doomed" bets above their true value.
- **Why it matters:** live bets are placed through `placeLiveBetForUser` (`apps/web/src/server/bet-services.ts:358`)
  with no edge protection. A player who notices the pattern beats the book systematically; leaderboards,
  contests and achievements become meaningless. This is "betting after the result is effectively known".
- **Suggested fix:** make the live path and the live pricer the same model. E.g. draw per-minute scoring
  increments forward in time (final = sum of increments, so the final score is not known up front) and price live
  markets from the distribution of the *remaining* increments that the generator actually uses. Add a regression
  test asserting that a naive pace-extrapolation strategy has negative ROI over many seeded games.

## L-02 Close bet floors every open leg's probability at 1%, paying up to ~10x fair value on nearly-dead bets

- **Severity:** Critical (free option; coins created on demand by any player)
- **Status:** Confirmed (scratch PoC against `closeValue`)
- **Evidence:** `packages/core/src/close.ts:34`
  ```ts
  fair *= dec * Math.min(CLOSE_PROB_MAX, Math.max(CLOSE_PROB_MIN, l.fairProb));
  ```
  with `CLOSE_PROB_MIN = 0.01` (`packages/core/src/tuning.ts:173`). The floor is applied to the *payout* side,
  so a leg whose true probability is 0.0001 is bought back as if it were 1%. Nothing stops a player closing in the
  last seconds of a game: `legFairProbability` -> `modelLegProbability` (`packages/odds/src/simulated.ts:645-660`)
  prices live legs right up to `final` (it ignores the 95%-elapsed suspension that live *markets* respect), and
  `liveModel` keeps `r >= 0.01`.
- **Proof:** 5-leg parlay, stake 100, four legs already won at +300, last leg (+100) with true win probability
  0.001: `closeValue` returns **486 coins** (`fairValue` 512) against a true fair value of **51.2**. A single at
  +400 that is effectively lost still closes for 4.75% of stake instead of ~0. Because the player chooses when to
  exercise, "close every bet whose last leg is nearly lost" is a strictly positive-EV strategy.
- **Why it matters:** violates the ADR 0008 promise ("fair value minus a margin"); a free coin faucet for parlay
  players; leaderboards reward exploiting it.
- **Suggested fix:** never round a probability *up* when buying back. Either refuse to quote below a threshold
  (`not_priced` / `value_too_low` when `fairProb < CLOSE_PROB_MIN`) or clamp only the upper side. Also refuse to
  quote when the leg's live market is suspended (same rule as live betting), and add a property test:
  `closeValue <= fair value` for all inputs.

## L-03 Live moneyline price clamp makes heavy favourites a risk-free +3% (verified 141/141 wins)

- **Severity:** Critical (exploitable by any player, unlimited by stake)
- **Status:** Confirmed (scratch PoC)
- **Evidence:** `packages/odds/src/simulated.ts:412-422`
  ```ts
  function clampQ(q: number): number { return clamp(q, 0.015, 0.97); }
  ...
  const pHome = clamp(liveHomeWinProb(f, m), 0.02, 0.98);
  const qHome = clampQ(pHome * BOOK_OVERROUND);
  ```
  Implied probability is capped at 0.97 (decimal 1.0309) even when the model's own probability is 0.9999. Live
  markets stay open until 95% of the game has elapsed (`LIVE_SUSPEND_ELAPSED`, `:308`).
- **Proof:** scratch run, seed "audit2", 40 days of games: at 93% elapsed, betting 1,000 coins on every favourite
  priced at the clamp gave **141 bets, 141 wins, +3.00% ROI**. With no max stake, a player can recycle their whole
  balance through these every game.
- **Why it matters:** a riskless compounding machine (3% per game, many games a day) that dominates season,
  annual and contest leaderboards. Same class of issue as L-01, independent of it.
- **Suggested fix:** suspend a live market whenever the model probability of either side exceeds what the price
  clamp can represent (e.g. `p > 0.97 / BOOK_OVERROUND`), instead of clamping the price. Same for the 0.015 floor
  (underdog side is overpriced too, which combines with L-02). Consider a per-bet max stake for live bets.

## L-04 Pregame moneyline drift makes favourites +EV, and Close bet turns it into riskless arbitrage

- **Severity:** High (positive EV for a careful player; riskless when combined with Close bet across drift buckets)
- **Status:** Confirmed (re-implemented the pricing formula in a scratch script; overlaps the odds audit)
- **Evidence:** `packages/odds/src/simulated.ts:432-446`: the home decimal price is shifted by up to +/-10 cents
  (`MAX_DRIFT_CENTS`, re-drawn every 6 h `ODDS_DRIFT_BUCKET_MS`) *without* changing the underlying probability; the
  away side absorbs it (`qAway = BOOK_OVERROUND - qHome`, `BOOK_OVERROUND = 1.045`). Home EV with true probability
  `p` and drift `+c` cents is `c*p/100 - 0.043`: p = 0.8, c = 10 gives **+3.7%**; p = 0.6, c = 10 gives +1.7%.
  Pregame Close bet (`legFairProbability`, `:686-697`) prices the leg from the *currently posted* no-vig prices, so
  it moves with the drift too.
- **Proof (scratch):** bet 100 on the home favourite at drift +10, wait for a later 6-hour bucket with drift -10, then
  Close: p = 0.6 closes for **103**, p = 0.7 for **105**, p = 0.8 for **107**, p = 0.85 for **108** coins, all before
  the game starts. If the drift does not move favourably the player just holds a +EV bet, so the strategy has no
  downside.
- **Why it matters:** violates "the house always has a margin"; a mechanical, repeatable coin source.
- **Suggested fix:** bound the drift so neither side's implied probability falls below the model probability
  (e.g. drift the split of the overround, keeping `q >= p` on both sides), and price pregame Close from the model
  probability (`modelLegProbability`), not from the drifting posted price.

## L-05 Float decimal math under-pays by 1 coin on exact-integer payouts (e.g. 9 coins at -150 pays 14, not 15)

- **Severity:** Low (player loses 1 coin on some bets; violates the documented rounding rule)
- **Status:** Confirmed (scratch brute force)
- **Evidence:** `packages/core/src/slip.ts:17-19`
  ```ts
  return Math.floor(stake * parlayDecimalOdds(legs));
  ```
  `americanToDecimal(-150)` is `1.6666...` in binary floating point; `9 * 1.6666... = 14.999999999999998`, floored to
  14. The exact payout `9 * 250 / 150 = 15`. Brute force over stakes 1-2000 and 18 common prices found **558**
  such cases (all at prices whose decimal is not exactly representable, e.g. -150, -300). Teasers and futures use
  `americanPayout` (`packages/core/src/odds.ts:44-47`), which is exact integer math, so the codebase is
  inconsistent. `closeValue` and `sgpPayout` have the same float exposure.
- **Why it matters:** "payouts round down" should mean "round the exact value down", not "lose a coin to FP error".
  Also makes ledger-vs-expected reconciliation tests flaky.
- **Suggested fix:** compute parlay payouts with exact rational arithmetic (BigInt numerator/denominator from the
  American prices) or add a tolerance: `Math.floor(x + 1e-9)`. Add a test for `potentialPayout(9, [{-150}]) === 15`.

## L-06 Futures pay into the season wallet they were staked from, which has always ended by settlement time

- **Severity:** Medium (coins are not lost from the ledger, but winnings are unusable and past standings mutate)
- **Status:** Confirmed (behaviour); intent unclear (not stated in `docs/game-design/betting.md:166-167` or ADR 0008)
- **Evidence:** `apps/web/src/server/bet-services.ts:431-437` stakes from `seasonIdFor(now)`'s wallet;
  `packages/db/src/repo/futures.ts:143-145` credits `bet.walletId` (the staking wallet). A market settles only once
  its month is over (`apps/web/src/server/futures-services.ts:19`, `endsAt <= now`), and seasons are calendar
  months (`packages/core/src/season.ts:30`). "Next month" markets (`simulated.ts listFutures`) are staked from the
  current season and paid a month after that season ends.
- **Why it matters:** a winning futures bet can never be re-staked; the season leaderboard and annual board
  (`packages/db/src/repo/leaderboard.ts:161`, live `balance + open - granted`) for an already-finished month change
  retroactively when the payout lands; next-month futures lock coins out of the current season's competition.
- **Suggested fix:** decide and document the rule (ADR + `docs/game-design/betting.md`). Options: only offer the
  current month and settle the month's market at month end into the same season (closing the market earlier
  already exists), or pay into the season wallet current at settlement with an explicit `futures_payout` ledger
  kind, and freeze season standings at season end.

## L-07 Healthy-play guardrails (daily bet limit, break) are checked outside the placement transaction

- **Severity:** Medium (self-set limit can be exceeded by concurrent/double-submitted requests; a guardrail the
  principles treat as binding)
- **Status:** Confirmed (code path); not reproduced (PGlite serialises transactions, see L-12)
- **Evidence:** `apps/web/src/server/health-services.ts:27-32` reads settings and
  `countPlacementsOnDay` with no lock; every placement path calls it first, then places in a separate transaction
  (`services.ts:354`, `bet-services.ts:160, 244, 288, 362, 420`). `placeBet` (`packages/db/src/repo/bets.ts:113-118`)
  does not re-check. By contrast `joinContest` and the pool pick functions call `assertNotOnBreak` *inside* their
  transaction.
- **Why it matters:** N parallel requests at `limit - 1` all pass and place N bets. Also a break started between the
  check and the insert does not stop the bet.
- **Suggested fix:** move the refusal check into the placement transaction after `lockWallet` (the season wallet
  lock serialises a user's placements, contest wallets need a per-user lock, e.g. `user_play_settings ... for update`).

## L-08 Contest finalization can race a last-moment contest bet (bet lands in a finalized contest)

- **Severity:** Low (narrow window; affects ranking, not coin totals)
- **Status:** Plausible
- **Evidence:** contest validity is checked outside the transaction (`apps/web/src/server/services.ts:297-309`
  via `contestBetError`, `packages/core/src/contests.ts:62-74`); `placeBet` locks only the wallet, not the contest
  row. `finalizeContest` (`packages/db/src/repo/contests.ts:610-616`) locks the contest and counts open bets, but an
  uncommitted bet is invisible to it. Live contest bets (`placeLiveBetForUser`) are allowed right up to `endsAt`,
  which widens the window from "an event starting in the last instant" to "any live bet in the last instant".
- **Why it matters:** a bet can commit into a `final` contest; it later settles into the contest wallet but
  `finalRank/finalScore` and duel Elo were computed without it.
- **Suggested fix:** inside `placeBet`/`placeBetGroup`, when `contestId` is set, `select ... from contests ... for share`
  and re-check `status in ('open','live') and now < ends_at` before inserting.

## L-09 Futures bet stores odds read inside the transaction but a payout computed from odds checked outside it

- **Severity:** Low
- **Status:** Confirmed (code path)
- **Evidence:** `apps/web/src/server/bet-services.ts:427-435` compares the client price with the selection, computes
  `futuresPayout(stake, americanOdds)`; `packages/db/src/repo/futures.ts:86-101` re-reads the selection inside the
  transaction and stores *that* `americanOdds` in `bet_futures` with the earlier payout. A `syncFutures` in between
  leaves a bet whose recorded odds and `potential_payout` disagree (feed items and achievements read the odds).
- **Suggested fix:** pass the expected odds into `placeFutureBet`, re-check them (and `status = 'open'`,
  `closes_at > now`) inside the transaction, and throw an `OddsChanged` error otherwise.

## L-10 No database backstop for "one payout per bet" or "ledger is append-only"

- **Severity:** Low (defence in depth; current code is correct)
- **Status:** Confirmed (schema)
- **Evidence:** `packages/db/src/schema.ts:150-163`: `ledger_entries` has only non-unique indexes; nothing prevents two
  `bet_payout`/`bet_refund`/`bet_close` rows for one `bet_id`. Exactly-once relies entirely on the
  `update bets ... where status = 'open'` guard (`bets.ts:224-229, 253-258`, `futures.ts:134-138`), which is
  correct today. "Append-only" is a comment: no trigger or privilege stops `update`/`delete`; `wallets` cascade-deletes
  ledger rows with the user. `bets.payout` and `potential_payout` have no `>= 0` CHECK and `ledger_entries.amount` no
  `<> 0` CHECK. `settleBet` (`bets.ts:247`) does not assert `payout` is a non-negative integer (only `closeBet` does).
- **Suggested fix:** partial unique index `ledger_entries (bet_id) where kind in ('bet_payout','bet_refund','bet_close')`;
  CHECKs on payouts; `Number.isInteger(payout) && payout >= 0` guard in `settleBet`; optionally a trigger rejecting
  UPDATE/DELETE on `ledger_entries`; a periodic job (or admin page) running a global `balance = sum(ledger)`
  reconciliation (today `checkLedgerIntegrity` is per-wallet and used only in tests).

## L-11 Settlement is sequential with no per-bet isolation; one throw aborts the whole tick

- **Severity:** Low
- **Status:** Plausible
- **Evidence:** `apps/web/src/server/services.ts:126-171`: the loop over open bets has no try/catch; `tickSteps`
  (`:546-553`) runs `syncOdds`, `syncFutures`, `settleOpenBets`, `settleFutures`, `ensureSystemTournaments`,
  `tickContests` unguarded and in order. Anything that throws for one bet (e.g. `settleBetOfKind` for a teaser whose
  league is missing, `americanToDecimal` on a bad stored price, a provider outage in `syncOdds`) stops settlement of
  every later bet and every contest/bracket/pool step, on every tick, until fixed. Every tick also lists **all**
  open bets with legs (`listOpenBetsWithLegs`) and settles one transaction per bet serially, so tick time grows
  linearly with open bets toward the 3-minute lease (`TICK_LEASE_MS`).
- **Suggested fix:** wrap each bet's grading/settlement in try/catch with logging; guard each tick step
  independently; query only bets whose events are final/cancelled.

## L-12 Concurrency tests run on single-connection PGlite, so they cannot detect a missing lock

- **Severity:** Medium (the most important invariants have no effective regression test)
- **Status:** Confirmed
- **Evidence:** `packages/db/src/db.test.ts:201-202` ("concurrent bets cannot overspend"), `:90-112` (concurrent
  wallet creation) and `packages/db/src/jobs.test.ts` use `createDb("pglite:memory")`. PGlite is single-process and
  runs one transaction at a time, so `Promise.all` interleaves *between* transactions, never inside them. Removing
  `.for("update")` from `lockWallet` or `getWalletForDay` would not fail any test.
- **Why it matters:** production uses `postgres-js` against a real pooled Postgres (`looksPooled`, `postgresOptions`
  in `packages/db/src/client.ts`), where races are real.
- **Suggested fix:** add an opt-in integration suite (e.g. `DATABASE_URL_TEST` + CI Postgres service) that runs the
  overspend / double-settle / double-close / daily-top-up / limit races with real concurrent connections; or at least
  assert the SQL issued contains `FOR UPDATE` where required.

## L-13 No policy for bets whose event never resolves; one stuck event freezes contests, brackets and leagues

- **Severity:** Low with the simulated provider (always resolves); Medium once a real feed is plugged in
- **Status:** Plausible
- **Evidence:** `settleOpenBets` skips any bet with an ungraded leg (`apps/web/src/server/services.ts:150-151`) and
  falls back to the stored event row when the provider omits it (`:117-121`); nothing ever voids a long-open bet.
  `finalizeContest` refuses while any contest bet is open (`packages/db/src/repo/contests.ts:615`), and brackets /
  leagues advance only on finalized duels (`brackets.ts:291-293`).
- **Why it matters:** a postponed/abandoned game (or a provider id change) leaves stakes locked forever and blocks
  the contest, the bracket round after it, and the league week.
- **Suggested fix:** a documented "no result after N hours past start => void and refund" rule in core grading
  (record it in `docs/game-design/` + `tuning.md`), applied by the settler.

## L-14 Event upserts can regress a final event to live/scheduled

- **Severity:** Low
- **Status:** Plausible
- **Evidence:** `packages/db/src/repo/events.ts:22-29` updates `status` (and scores) unconditionally. Writers pass a
  request-supplied `now` (`syncOdds`, `settleOpenBets`, `placeLiveBetForUser` at `bet-services.ts:372`) from
  different instances, so clock skew or a backdated caller (the seed script) can overwrite `final` with an older
  snapshot. Settlement itself re-reads the provider, so coins are safe, but pool grading, contest eligibility and
  `isEventOpen` read the stored row.
- **Suggested fix:** `setWhere` that never moves status backwards (`final`/`cancelled` are terminal) and never
  nulls a known score.

## L-15 Minor money-handling hygiene

- **Severity:** Low
- **Status:** Confirmed
- **Evidence / notes:**
  - Placement results report `balance: wallet.balance - stake` from a read taken *before* the locked transaction
    (`services.ts:415`, `bet-services.ts:184, 272, 332, 402, 438`), so concurrent placements show wrong balances.
    Return the post-update balance from `insertBetTx` instead.
  - Payouts are uncapped (`schema.ts:132`) and stored as `bigint` with `mode: "number"`; parlay payouts above 2^53
    (reachable with long parlays of long prices and a large balance) silently lose precision, and above 2^63 throw at
    insert time as an unhandled 500. Cap `potentialPayout` (or validate `Number.isSafeInteger`) in core.
  - `closeBetForUser` without `expectedValue` closes at whatever the value is now; the schema makes the guard optional
    (`apps/web/src/lib/schemas.ts:182-185`). Consider requiring it from the UI path.
  - `quotedAt` for live bets is client-supplied and only bounds-checked, so the "5 s quote age" is advisory; the real
    protection is the exact-price re-check (fine, but the docs overstate the delay).
  - Settled-bet XP daily cap is check-then-insert (`apps/web/src/server/progression-services.ts:159-164`); only a
    lease overlap can exceed it. Acceptable, but note it.

---

## What's done well

- **Single choke point for wallet writes.** Only a handful of functions in `packages/db/src/repo/{wallets,bets,futures}.ts`
  and contest `enter` touch `wallets.balance`; each writes the ledger row and the balance delta (`balance + x`, never
  a read-modify-write) in the same transaction. No code path writes a balance without a ledger entry.
- **Correct exactly-once guards.** `settleBet`, `closeBet` and `settleFuturesMarket` flip `status = 'open'` with a
  conditional `UPDATE ... RETURNING` before touching money, so settle-vs-settle and settle-vs-close races pay once.
- **Overspend protection** is enforced twice: `SELECT ... FOR UPDATE` on the wallet with a balance re-check inside the
  transaction, plus `CHECK (balance >= 0)` in the schema.
- **Daily top-up is idempotent by construction**: it credits `target - granted` (not "one allowance per call") under a
  row lock, and wallet creation uses `ON CONFLICT DO NOTHING` on a partial unique index, so concurrent first visits
  cannot double-grant and backfill is exact.
- **Contest wallet isolation** is structural (separate wallet rows, partial unique indexes on `contest_id null/not
  null`, every season query filters `contest_id is null`).
- **Integer coins everywhere in storage**, stakes validated as positive integers at both service and repo layers;
  teasers and futures use exact integer `americanPayout`.
- **Server re-derives prices**: the client's event id is cross-checked against the stored selection, prices/lines
  must match the board, live prices are re-derived from the provider at `now`, Close is re-quoted server-side.
- **Job lease** is a single conditional upsert (`jobs.ts:14-26`) and the code correctly treats it as a load guard,
  with step-level idempotency as the real safety net; XP and notifications use unique dedupe keys.
- Round robin placement is atomic (one group row, one lock, one transaction, `stakePerBet * combos` integer total).

## Not covered / follow-ups

- SGP correlation calibration vs the simulator's actual prop/score coupling (`packages/core/src/sgp.ts`,
  `SGP_PROP_SCORE_CORR`): could be +EV for some combos; needs a simulation like L-01's.
- Teaser tables vs simulator distributions: rough normal-approximation check suggests NFL totals teasers are near
  break-even (about -3% to +4% depending on the hidden fractional part of the expected total); not simulated.
- Pools/brackets/leagues: checked locking and idempotency of advancement only (they hold no coins); scoring rules
  not audited.
- Achievements, streaks/missions and notifications: only their dedupe/idempotency keys were glanced at.
- No scratch reproduction of the races in L-07/L-08 (needs a real multi-connection Postgres, see L-12).
