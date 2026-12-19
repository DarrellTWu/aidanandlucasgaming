# Tuning: the knob registry

Every tunable value in the game, as of 2026-12-16 (after pools, social loops and the tunables centralization). **Rule:** changing any value here, or adding a new one, means updating this file and [CHANGELOG.md](CHANGELOG.md) in the same change.

How to read it:
- **Location** is a file path plus the constant or function. Rows marked **NOT CENTRALIZED** are literals buried in logic, duplicated, or only in UI copy; candidates to move into named constants. Centralized numeric game parameters live in `packages/core/src/tuning.ts` (exported from `@alg/core`); economy/betting constants are in `packages/core/src/types.ts`.
- **Mid-season risk** says what happens if the value changes while a month is in progress. "Month boundary" means: change on the 1st (New York) or players will be measured under mixed rules.
- "Signal to change" values are suggestions for what to watch; the code contains no targets.

## 1. Economy (coins)

| Knob | Current value | Location | Affects | Rationale | Signal to change | Mid-season risk |
|---|---|---|---|---|---|---|
| Season start bankroll | 10,000 | `SEASON_START_BANKROLL` in `packages/core/src/types.ts` | Starting wallet; baseline of `granted`; `seasonGrantedThrough` | ADR 0002: enough for many 10-coin bets and a few big swings | Many players busted within days; median first-week stake is a large fraction of balance | **High.** Existing wallets keep their stored `granted`; a raise gives every wallet a one-off credit on next activity (`target - granted`); a cut never debits (`Math.max(0, ...)`), leaving old wallets above the new baseline. Month boundary |
| Daily allowance | 1,000 per day | `DAILY_ALLOWANCE` in `packages/core/src/types.ts` | Capacity to keep playing; late-joiner backfill; busted-player recovery | ADR 0002 (replaced top-up-to-10k): equal for all, cannot be farmed | % busted players high or players run dry before the month ends; or abundance and big stacks make long shots trivial | **High**, same mechanics as above. Month boundary |
| Day and season cut | `America/New_York`; season = calendar month | `BOOK_TIMEZONE` in `types.ts`; month logic hardcoded in `seasonIdFor`, `seasonBounds`, `daysElapsedInSeason` (`season.ts`) | Allowance days, month rollover, weekly boards, contest presets | US sports nights straddle UTC midnight | Non-US audience; wish for weekly/other season length | **High**; season length is **NOT CENTRALIZED** (calendar month is hardcoded) |
| Minimum stake | 10 | `MIN_STAKE` in `types.ts` | Spam bets; effective "busted" threshold (balance < 10) | Avoids dust bets | Many sub-100 bets clutter; bust definition feels harsh | Low; applies at placement only |
| Max parlay legs | 10 | `MAX_PARLAY_LEGS` in `types.ts` (also used by zod slip schema) | Longest long shot (payout multiple up to ~643x at -110 per leg) | Fun first; long shots are the point | Parlay share very high, top ranks all 8+ leg hits | Low-Med; lowering affects open slips only at placement |
| Max stake / max payout | None | Absence; removed per ADR 0002 revision | Variance, top-of-board outcomes | Owner decision 2026-12-16 | Top ranks dominated by lottery tickets; precision issues near 2^53 | n/a (re-introducing mid-season changes rules for open play) |
| Payout rounding | Round down to whole coin | `potentialPayout` (`Math.floor`) in `packages/core/src/slip.ts` | Every payout | Integers only | Never | Low |
| Stake input sanity cap | 1,000,000,000 | `MAX_STAKE_INPUT` in `apps/web/src/lib/schemas.ts` — **NOT CENTRALIZED** | Only guards malformed input (real limit is balance) | Prevent absurd numbers | Balances approach this | Low |
| Odds / line input caps | odds +/-100,000; line +/-1,000 | `slipLegSchema` in `schemas.ts` — **NOT CENTRALIZED** | Input validation only | Hardening | n/a | Low |
| Contest bankroll | 1,000 | `CONTEST_BANKROLL` in `packages/core/src/tuning.ts`; the `contests.bankroll` column default and the UI copy (contests page, group page, challenge form) are derived from it | Contest scale vs `MIN_STAKE`; how swingy contests are | Small, equal, disposable | Contests decided by one all-in parlay; bet counts per entrant tiny | Low for new contests (stored per contest); existing contests keep theirs |
| Leaderboard page copy | Start bankroll and daily allowance in the explainer (month profit view); per-metric/period explainers incl. the Skill ("Sharpness") explanation | `apps/web/src/app/leaderboard/page.tsx`, formatted from `SEASON_START_BANKROLL` and `DAILY_ALLOWANCE` (no longer hardcoded) | Player-facing explanation only | | | Low |

## 2. Ranking and boards

| Knob | Current value | Location | Affects | Rationale | Signal to change | Mid-season risk |
|---|---|---|---|---|---|---|
| Season/league/group eligibility | 10 settled bets | `LEADERBOARD_MIN_SETTLED_BETS` in `types.ts` | Who is ranked on season, league and group boards | Stops one lucky parlay topping the board | Lottery players qualify with one big ticket; or too few players ranked | **High**: players move between ranked and unranked instantly |
| Weekly eligibility | 5 settled bets (that settled in the week) | `WEEKLY_MIN_SETTLED_BETS` in `types.ts` | Weekly board | Shorter window, fewer bets | Weekly board mostly empty or mostly lottery winners | Medium (weekly board only) |
| League board minimum | 10 | `LEAGUE_MIN_SETTLED_BETS` in `tuning.ts` (used by `getLeaderboardHub` in `apps/web/src/lib/data.ts` for month + league; weekly league views use the weekly minimum, year league views the year minimum) | NBA/NFL boards | Same as season, though league-only bets are a subset | League boards nearly empty | Medium |
| Annual profit eligibility | 50 settled bets in the calendar year | `YEAR_MIN_SETTLED_BETS` in `tuning.ts` (`rankYearProfit`) | Year profit boards (ADR 0007) | Long window, so a higher bar than a month | Year board nearly empty, or lottery winners | Medium |
| Skill eligibility | 30 graded legs (month, year); 15 (week) | `SKILL_MIN_LEGS`, `SKILL_MIN_LEGS_WEEK` in `tuning.ts` (`skillMinLegs` in `leaderboard.ts`) | Who is ranked on the Skill board | z needs evidence; 3-for-3 should not top a long record | Board nearly empty (simulated odds, few legs per player) or flukes rank | **High** (ranked vs unranked instantly) |
| Skill probability clamp | p clamped to [0.05, 0.95] | `SKILL_P_MIN`, `SKILL_P_MAX` in `tuning.ts` (`clampSkillP`; the SQL in `getSkillRows` uses the same constants) | Weight of long shots / heavy favourites in Sharpness | A 1-in-1000 hit must not dominate | Clamp too tight hides real long-shot skill | Medium |
| Skill score | `z = sum(o - p) / sqrt(sum p(1-p))`, per deduped graded leg (earliest placement per player+selection), season and contest bets, period by bet `settled_at`, displayed and tie-compared to 1 decimal | `sharpness`, `rankSkill` in `leaderboard.ts`; `getSkillRows` in `repo/leaderboard.ts` — formula duplicated in SQL (sums) and core | Skill board | ADR 0007 | Scores cluster near 0 on simulated odds | **High** |
| Year profit score | Sum over the year's months of each season wallet's `balance + openStakes - granted` (0 for months without a wallet); league scope = realized profit | `getYearProfitRows` in `repo/leaderboard.ts` | Year profit board | ADR 0007 | Late joiners / skipped months (handled: contribute 0) | High |
| Group page board preview | Top 5 | `GROUP_BOARD_PREVIEW_SIZE` in `tuning.ts` | Group page panel size only | Compact; full board is on the hub | | Low |
| Season score | `balance + openStakes - granted` | `seasonProfit` in `packages/core/src/leaderboard.ts` | Headline rank | ADR 0002: profit, not ROI/Brier | See README tensions (luck, variance) | **High** (alters everyone's rank) |
| Period score | `sum(payout - stake)` over won/lost/push bets | `getPeriodLeaderboardRows` in `packages/db/src/repo/leaderboard.ts` | Weekly and league boards | Realized only | Same | High |
| Week definition | Monday-Sunday New York; bet counts in the week it **settled** | `weekBounds` in `season.ts`; `settled_at` filter in `repo/leaderboard.ts` — **NOT CENTRALIZED** | Weekly board | ADR 0002 addendum | Weekends feel unfair vs weekday play | Medium |
| League membership of a bet | All legs in the league | SQL `not exists` in `repo/leaderboard.ts` — **NOT CENTRALIZED** | League boards | Mixed parlays on neither | Mixed parlays popular | Medium |
| Ordering / ties | eligible, profit desc, settled bets desc, user id; competition ranking (1,2,2,4) | `rankStandings`, `rankPeriodScores` in `leaderboard.ts` | Display order, shared ranks | Deterministic | Frequent exact ties at 0 profit | Low |
| What void/push count as | push counts toward eligibility; void does not | SQL filters and `rankStandings` input | Eligibility | Void is a refund | n/a | Medium |

## 3. Betting rules and grading

| Knob | Current value | Location | Affects | Rationale | Signal to change | Mid-season risk |
|---|---|---|---|---|---|---|
| One selection per event | Enforced for normal parlays; SGP mode (`mode: "sgp"`) lifts it for one game | `duplicate_event` in `validateSlip`, `slip.ts` | Parlay construction; props + line on same game blocked outside SGPs | Correlation priced only in SGP mode (ADR 0008) | Exploits found in SGP pricing | Low |
| Odds / line tolerance on slip | Exact match required | `validateSlip` (`odds_changed`, `line_changed`) | Slip rejections on drift | Simplicity | Many rejections right at drift boundaries (every 6 h) | Low |
| Tie / push rules | Moneyline tie = push; spread/total/prop exactly on line = push | `gradeLeg` in `packages/core/src/grading.ts` | Settlement | Standard | n/a | Medium (changes outcomes of open bets) |
| Void on missing player stats | Void if player or stat missing | `gradeLeg` | Prop refunds | ADR 0004 | Many DNP voids | Medium |
| Pushed/void parlay legs drop out | Remaining won legs pay at their own odds | `settleBet` in `grading.ts` | Parlay payouts | Standard | n/a | Medium |
| Settlement cadence | Cron `GET /api/cron/tick` (recommended every 1-2 min) plus lazy tick on page loads | `apps/web/src/app/api/cron/tick/route.ts`; schedule is deployment config, not in repo | How fast bets settle and contests finalize | STATUS.md | Bets sit open long after games finish | Low |

## 4. Simulated odds provider (`packages/odds/src/simulated.ts`)

All of these are literals or fields of `LEAGUE_CONFIG` in one file; there is no external config except `ODDS_SEED`. They change the price level and what outcomes look like, so changes are **High risk mid-season** only in that open bets keep their locked odds but new bets face a different market. A stored final or cancelled event is never rewritten by a later snapshot (`upsertEventsWithMarkets`), so settled results never change. Results of games **not yet final** do change with any knob that changes the scoring process (step tables, `LIVE_STEPS`, `OT_POINTS`, `NFL_OT_TIE_RATE`, `LEAGUE_CONFIG`): change those between game windows, because a game in progress re-simulates from its current step.

| Knob | Current value | Location | Affects | Rationale | Signal to change | Mid-season risk |
|---|---|---|---|---|---|---|
| Seed | `ODDS_SEED` env. Production (`NODE_ENV` or `VERCEL_ENV` = production, which includes Vercel previews and `next start`) refuses to start unless it is set, not a known public value (`PUBLIC_ODDS_SEEDS`: alpha, test, default, e2e, ...) and at least 32 characters (`MIN_ODDS_SEED_LENGTH`). Outside production, unset falls back to `"alpha"` (`DEV_ODDS_SEED`). The provider's own default is `"default"` | `resolveOddsSeed` in `apps/web/src/server/odds-seed.ts` (called by `getProvider` and at boot in `apps/web/src/instrumentation.ts`); `SimulatedOddsProvider` constructor | Every fixture, price and result. Whoever holds it knows every future result (ADR 0003) | Secret, high entropy; audit D-02/S-01 | Leak or suspected leak. **Before launch**, outcomes stop depending on it (drawn at kickoff and stored; ADR 0003 addendum, owner decision 2026-12-19) | **High**: rotating voids open exposure on unplayed games (see Seed fingerprint) |
| Seed fingerprint in ids | First 6 hex of SHA-256(seed) (`FINGERPRINT_HEX`): `sim-<league>-<fp>-<day>-<index>`, `fut-<league>-wins-<fp>-<YYYY-MM>` | `seedFingerprint` in `simulated.ts`; `futuresMarketId` in `packages/core/src/futures.ts` | After a rotation an old id never resolves to the new seed's matchup. The tick (`retireUnresolvable`, `services.ts`) cancels stored scheduled/live events with a foreign or legacy fingerprint (legs void, stake refunded, pools skip them) and voids open futures markets with refunds; events already stored final settle from the stored score | Audit O-09 | n/a | Low (24 bits reveal nothing useful about a 32+ character seed) |
| Moneyline overround | 1.045 (about 4.5% vig) | `BOOK_OVERROUND` | Cost of moneyline bets | Realistic vig | Median player loss rate feels too punishing or too soft | Low-Med |
| Moneyline probability clamp | [0.10, 0.90] | `PROB_MIN`, `PROB_MAX` | Most extreme favorite/underdog price (about -1580 / +855) | Sane price range | Silly prices | Low |
| Moneyline drift | +/-10 cents decimal, every 6 hours, frozen at kickoff | `MAX_DRIFT_CENTS`, `ODDS_DRIFT_BUCKET_MS` | Creates +EV windows (about 37% of games have a +EV moneyline side) and slip `odds_changed` rejections | Gives price movement | Players farming drift; or no movement at all | Low-Med |
| Cancellation rate | 1 in 200 games | `CANCEL_RATE` | Void bets | Exercise refund path | Too many/few voids | Low |
| Overtime | Regulation tie: winner (coin flip) adds 2 (NBA) / 3 (NFL). NFL: 10% of regulation ties stay tied, about 0.35% of games | `OT_POINTS`, `NFL_OT_TIE_RATE` | Moneyline pushes (NFL), margins of exactly 2/3 (about 8% NBA, 11% NFL of games) | Forward-generated; replaces the old "add 2-9 to both sides" (NBA) and forced 0.3% tie (NFL) | n/a | Low |
| Scoring steps and step tables | NBA 48 steps: own points 0/2/3 per side plus a shared +2 for both (probability `s` with 4s(1-s) = (totalSd^2 - marginSd^2) / 4 / 48). NFL 16 steps: none / FG / TD for one side, or both kick a FG; probabilities solved per fixture so the full game has the configured mean and SD of margin and total | `LIVE_STEPS`, `nbaStepTable`, `nflStepTable` in `simulated.ts` — **NOT CENTRALIZED** | Every final score, the live score path, how often live prices move | Monotone integer scores with the pregame moments; exact live pricing by convolution | Moment test (`simulated.test.ts`) or calibration test fails | High while games are in progress (they re-simulate) |
| League configs | NFL: home +2, margin SD 13.5, rating SD 4, pace SD 1.5, base total 44, total SD 10, 3h15; NBA: home +2.5, margin SD 12, rating SD 5, pace SD 3, base total 224, total SD 17, 2h30 | `LEAGUE_CONFIG` | Spreads, totals, game length | Realistic scoring | Favorites too safe/unsafe vs reality | Low-Med |
| Spread pricing | -110 (80%), -105 (10%), -115 (10%) per side, independent | inline in `buildMarkets` — **NOT CENTRALIZED** | Spread vig (mean 4.75%, range 2.4-7.0%) | Mild variety | Per-side asymmetric prices look odd | Low |
| Total pricing | -110 both sides; line = floor(expected) + 0.5 | inline in `buildMarkets` — **NOT CENTRALIZED** | Total vig 4.76% | | | Low |
| Prop pricing and lines | (-110,-110), (-115,-105), (-105,-115) with equal probability; line = floor(expected) + 0.5 | `propMarkets` — **NOT CENTRALIZED** | Prop vig about 4.7% | ADR 0004 | | Low |
| Roster / prop slots | NBA 3 players per team (means 26 / 19 / 14); NFL QB 255 pass yds, RB 72 rush yds, SDs and noise in `ROSTER_SLOTS` | `ROSTER_SLOTS`, `rosterFor` | Prop variety and pricing | ADR 0004 | Add stats (rebounds, receptions) | Low |
| Price rounding | Nearest 5 American | `round5`, `toAmerican` | Moneyline price grid | Realistic | | Low |
| Schedule | NBA 4 games/day at 00:00, 01:00, 02:00, 03:30 UTC; NFL Sun 17:00 x2 and 20:25 x2 UTC, Mon and Fri 00:15 UTC | `slotMinutes` — **NOT CENTRALIZED** | Number of games per day; flagship tournament contents | Enough action to bet | Too little/much to bet | Low-Med |
| Teams | 16 fictional teams per league | `TEAM_NAMES` | Matchups | Avoid real brands | | Low |

## 5. Odds sync and tick

| Knob | Current value | Location | Affects | Rationale | Signal to change | Mid-season risk |
|---|---|---|---|---|---|---|
| Sync staleness | 2 minutes (shared by all server instances via `job_leases.last_sync_at`) | `SYNC_STALE_MS` in `apps/web/src/server/services.ts` | Odds freshness | Keep load low | Players see stale odds | Low |
| Tick lease | 3 minutes; one instance ticks at a time, others skip | `TICK_LEASE_MS` in `apps/web/src/server/services.ts` | How long a crashed instance can block other ticks; overlap if a tick runs longer | Load guard only: each tick step is idempotent on its own | Ticks regularly take longer than 3 min, or settlement lags after an instance crash | Low |
| Sync window | 1 day back to 7 days ahead | `syncOdds` in `services.ts` (literal `DAY_MS` math) — **NOT CENTRALIZED** | How far ahead the board and flagship tournaments can plan | | Players want longer horizon | Low |
| Board size | 80 events | `listUpcomingEvents` limit in `apps/web/src/lib/data.ts` — **NOT CENTRALIZED** | What the board shows | | Games missing from the board | Low |
| Flagship planning horizon | 9 days of events scanned; NBA Night today +2 days; NFL Sunday this + next Sunday | `ensureSystemTournaments` (`services.ts`), `planSystemTournaments` (`contests.ts`) — **NOT CENTRALIZED** | Which tournaments exist and when | | Tournaments missing because tick ran late | Low |

## 6. Contests (duels and tournaments)

| Knob | Current value | Location | Affects | Rationale | Signal to change | Mid-season risk |
|---|---|---|---|---|---|---|
| Elo start | 1,200 | `ELO_START` in `tuning.ts`; the `duel_ratings.rating` column default uses it | Starting rating, tier of newcomers | ADR 0005 | | **High** if changed (stored ratings assume it) |
| Elo K | 32 | `ELO_K` in `tuning.ts` | Rating volatility (+/-16 for equals) | ADR 0005 | Ratings oscillate wildly or barely move after 10 duels | Medium; affects future duels only |
| Tier thresholds | Bronze < 1150; Silver < 1250; Gold < 1350; Platinum < 1500; Diamond >= 1500 | `TIER_THRESHOLDS` in `tuning.ts`, used by `tierForRating` in `contests.ts` | Display tiers only | Tuned so newcomers start Silver | Tier distribution skewed (e.g. 80% in one tier) | Low; display only |
| Duel outcome rules | Higher final score wins; played beats not-played; equal = draw | `duelOutcome` in `contests.ts` | Duel results, Elo | ADR 0005 | Turtle strategy (bet 10, sit) too dominant | Medium |
| Contest scoring | `balance + openStakes`; must bet at least once | `rankContestEntries` in `contests.ts` | Tournament and duel ranking | ADR 0005 | Variance dominates results | Medium |
| Window presets | Tonight 6 PM-6 AM; weekend Sat 12 AM-Mon 12 AM; week now+30 min for 7 days | `contestWindowFor` in `contests.ts` — **NOT CENTRALIZED** (literals) | Contest windows | Match sports rhythm | Duels with no eligible games | Low |
| Lead time | 30 minutes | `CONTEST_LEAD_MS` in `contests.ts` | Min time to accept | Reasonable lead | Duels expire unaccepted | Low |
| NBA Night | Games from 6 PM NY; ends last start + 3 h | `planSystemTournaments` — **NOT CENTRALIZED** (18, 3 * HOUR) | Flagship schedule | ADR 0005 | | Low |
| NFL Sunday Open | All Sunday NFL games; ends last start + 3.5 h | `planSystemTournaments` — **NOT CENTRALIZED** (3.5 * HOUR) | Flagship schedule | ADR 0005 | | Low |
| Duel entrants | Exactly 2 | `createDuel` in `packages/db/src/repo/contests.ts` — **NOT CENTRALIZED** | | | | Low |
| Pending duels per creator | 10 | `MAX_PENDING_DUELS_PER_USER` in `tuning.ts` (enforced in `repo/contests.ts`) | Spam control | | Challenge spam | Low |
| Active tournaments per creator | 5 | `MAX_ACTIVE_GROUP_TOURNAMENTS_PER_USER` in `tuning.ts` | Group tournament spam | | | Low |
| Contest name length | 60 | `CONTEST_NAME_MAX` in `tuning.ts` (also used by `schemas.ts`) | | | | Low |
| Entry rule | Tournaments enterable until first eligible game starts | `joinContest`, `eligibleEventStarted` in `repo/contests.ts` | Late entry | ADR 0005 | | Medium |
| Pick visibility | Hidden until game starts or bet settles | `isPickVisible` in `contests.ts` | Information leakage | | | Low |
| Open-challenge sort | By rating proximity | `listOpenChallenges` in `repo/contests.ts` — **NOT CENTRALIZED** (no rating gate on acceptance) | Matchmaking | ADR 0005 | Mismatches | Low |
| Display list sizes | Lobby 100; group tournaments 30; profile finishes 8; my tournaments 30, duels hub 60 | `listLobbyTournaments`, `listGroupTournaments`, `getProfile`, `getTournamentLobby` (30), `getDuelsHub` (60) — **NOT CENTRALIZED** | UI only | | | Low |

## 7. Groups, referrals, profiles

| Knob | Current value | Location | Affects | Rationale | Signal to change | Mid-season risk |
|---|---|---|---|---|---|---|
| Groups per user | 50 | `MAX_GROUPS_PER_USER` in `tuning.ts` | Abuse control | | Power users hit it | Low |
| Members per group | 500 | `MAX_MEMBERS_PER_GROUP` in `tuning.ts` | Group size | | Big communities hit it | Low |
| Group name length | 40 | `GROUP_NAME_MAX` in `tuning.ts` (also used by `schemas.ts`) | | | | Low |
| Invite code | 10 chars from 31 symbols | `INVITE_CODE_LENGTH`, `CODE_ALPHABET` | Guessability | Rate-limited preview | Guessing attempts | Low |
| Referral rule | Group owner credited on new sign-up via invite; a `?ref=<name>` share link credits that player (group invite wins; first wins; no self). No coins | `recordInviteSignup` in `groups.ts`; `recordShareReferral` in `apps/web/src/server/services.ts` | Referral metric | Recognition | Want a bigger reward | Low |
| Referral XP | 100 XP to the referrer once, when the referred player completes the Rookie quests | `XP_REFERRAL` in `tuning.ts`; `awardReferrerXp` in `progression-services.ts` | Referrer XP | ADR 0011 allows referral XP, never coins | Referral farming | Low |
| Share-ref cookie | `alg_ref`, 30 days, first valid ref wins | `REF_COOKIE`, `REF_COOKIE_MAX_AGE_S` in `apps/web/src/lib/share-cards.ts` | Attribution window | | Attribution too short or long | Low |
| Share-card caching | Settled / public cards: public, 5 min (+10 min stale); open or owner-only: private, no-store | `renderCard` in `apps/web/src/server/og/kit.tsx` | Staleness of previews | | Cards look stale | Low |
| Display name | `^[A-Za-z0-9_]{3,20}$`, unique case-insensitively | `DISPLAY_NAME_RE` in `apps/web/src/lib/validation.ts`; enforced on create and update by the user hooks in `apps/web/src/server/auth-config.ts` | Identity | | | Medium (existing names) |
| Password length | 8-128 | `signUpSchema` in `schemas.ts`; `minPasswordLength: 8` in `apps/web/src/server/auth.ts` — **NOT CENTRALIZED** | | | | Low |
| Profile recent bets | 20 | `getProfile` in `data.ts` — **NOT CENTRALIZED** | | | | Low |
| Age gate | 18+ attestation | `signUpSchema.age` | Eligibility | Legal review pending | | Low |

## 8. Rate limits (token buckets, per process)

Defined in `POLICIES` in `apps/web/src/server/rate-limit.ts` (centralized). `capacity` = burst, `refillPerSec` = sustained rate. In-memory, per process: on multi-instance hosting limits are looser (STATUS.md known gap).

| Policy | Burst | Refill | Key | Used by |
|---|---|---|---|---|
| `signIn` | 8 | 8 per 300 s (1 per ~37 s) | IP | sign-in |
| `signUp` | 5 | 5 per hour | IP | sign-up |
| `placeBet` | 20 | 1 per second | user | place bet |
| `groupCreate` | 5 | 5 per hour | user | create group |
| `groupJoin` | 10 | 10 per 10 min | user | join group |
| `contestCreate` | 10 | 10 per hour | user | create duel / group tournament |
| `contestAccept` | 20 | 20 per 10 min | user | accept / decline duel |
| `contestJoin` | 30 | 30 per 10 min | user | join tournament |
| `poolCreate` | 10 | 10 per hour | user | create group pool |
| `poolJoin` | 30 | 30 per 10 min | user | join pool |
| `poolPick` | 60 | 1 per second | user | save survivor / pick'em / prop picks |
| `tailPrepare` | 30 | 30 per 10 min | user | tail / fade preparation |
| `react` | 60 | 1 per second | user | reactions |
| `follow` | 30 | 30 per 10 min | user | follow / unfollow |
| `settings` | 10 | 10 per 5 min | user | share-open-picks toggle |
| `joinPreview` | 30 | 30 per 10 min | IP | invite preview |
| `betaCode` | 8 | 8 per 10 min | IP | beta code / group-invite checks at gated sign-up |
| `betaWaitlist` | 5 | 5 per hour | IP | waitlist form |
| `authApi` | 30 | 30 per minute | IP | auth route handler |
| Better Auth built-in | 60 per 60 s global; sign-in 5 per 60 s; sign-up 5 per hour | `rateLimit` in `apps/web/src/server/auth.ts` — **NOT CENTRALIZED** (second layer, separate numbers) | | |

Mid-season risk for all rate limits: Low.

## 10. Pools (see [pools.md](pools.md))

| Knob | Current value | Location | Affects | Rationale | Signal to change | Mid-season risk |
|---|---|---|---|---|---|---|
| Prop pick'em entry size | 2 to 6 picks | `PROP_ENTRY_MIN`, `PROP_ENTRY_MAX` in `tuning.ts` (also in `schemas.ts`) | Variance of entries | ADR 0006 | Everyone plays 6 | Medium (open entries) |
| Prop pick'em points | 2 = 3, 3 = 5, 4 = 10, 5 = 20, 6 = 40 | `PROP_PAYOUT_POINTS` in `tuning.ts` | Ranking of prop pools | ADR 0006; doubles per pick from 3 while the hit chance halves | Large entries dominate or are never used | Medium |
| Active pools per creator | 5 (open or live; system pools exempt) | `MAX_ACTIVE_POOLS_PER_USER` in `tuning.ts` | Spam control | | | Low |
| Pool name length | 60 | `POOL_NAME_MAX` in `tuning.ts` | | | | Low |
| Survivor elimination rules | Loss or tie out; cancelled survives; no pick by first kickoff = out; no team reuse; entry closes at first kickoff | `computeSurvivor`, `joinPoolError`, `survivorOutcome` in `packages/core/src/pools.ts` | Survivor pacing | ADR 0006 | Pools end in round 1 or never | High for live pools |
| Pick'em scoring | 1 per correct pick, or confidence points (unique 1..N); push/void 0; tie-break by correct count | `pickemPickScore`, `assignRanks` in `pools.ts` | Pick'em ranking | ADR 0006 | | Medium |
| Round definition | NFL: Mon-Sun NY week; NBA: NY day | `roundKeyFor` in `pools.ts` — **NOT CENTRALIZED** | Slate size, survivor pace | ADR 0006 | | High |
| System pool plan | "NFL Survivor" per season-month; weekly "NBA Pick'em" for this and next week | `planSystemPools` in `pools.ts` — **NOT CENTRALIZED** | Which pools exist | ADR 0006 | | Low |
| System pool event scan | 1 day back to 9 days ahead | `ensureSystemPools` in `services.ts` (literal `9 * DAY_MS`) — **NOT CENTRALIZED** | When pools appear | | | Low |
| Group pool window presets | week = 7 days from today; month = to month end | `poolWindowFor` in `pools.ts` — **NOT CENTRALIZED** | Group pool length | | | Low |
| Lobby / list sizes | Lobby sections 50; group page 30 | `listPoolLobby`, `listGroupPools` in `repo/pools.ts` — **NOT CENTRALIZED** | UI only | | | Low |
| Confidence value cap in input | 64 | `pickemSaveSchema` in `schemas.ts` — **NOT CENTRALIZED** | Input validation only | | | Low |

## 11. Social loops and achievements (see [social-and-progression.md](social-and-progression.md))

| Knob | Current value | Location | Affects | Rationale | Signal to change | Mid-season risk |
|---|---|---|---|---|---|---|
| Feed: notable win | Profit >= 1,000, parlay of 3+ legs, or single at +500 or longer | `NOTABLE_WIN_PROFIT`, `NOTABLE_PARLAY_LEGS`, `NOTABLE_SINGLE_ODDS` in `tuning.ts` | Feed volume | Only news is shown | Feed too busy or empty | Low (new items only) |
| Feed: notable loss | Stake >= 500 | `NOTABLE_LOSS_STAKE` in `tuning.ts` | Feed volume | | Loss items feel like shaming | Low |
| Feed: tournament finishes | Top 3, tournaments of 4+ entrants | `FEED_TOURNAMENT_TOP`, `FEED_MIN_TOURNEY_ENTRANTS` in `tuning.ts` | Feed volume | | | Low |
| Feed page sizes | Feed 20, board panel 5, shared open picks 10 | `FEED_PAGE_SIZE`, `FEED_PREVIEW_SIZE`, `SHARED_PICKS_LIMIT` in `tuning.ts` | UI only | | | Low |
| Notifications: list size and retention | Latest 50 shown; rows older than 60 days pruned by the tick (read or not) | `NOTIFICATION_LIST_LIMIT`, `NOTIFICATION_RETENTION_DAYS` in `tuning.ts` | `/notifications` length, table size | Enough to catch up after a few days away; bounded storage | Players report missing older items | Low |
| Web push: quiet hours | No pushes 11 PM to 8 AM New York time; held pushes go out when it ends, dropped after 12 h | `PUSH_QUIET_START_HOUR`, `PUSH_QUIET_END_HOUR`, `PUSH_PENDING_MAX_AGE_HOURS` in `tuning.ts` | Push send times | Sleep respected without losing results | Players miss a late settle | Low |
| Web push: daily cap | 4 pushes per player per New York day (in-app is uncapped) | `PUSH_DAILY_CAP` in `tuning.ts` | Pushes per player per day, opt-out rate | Pings stay useful | Opt-outs rise | Low |
| Web push: streak at risk | From 8 PM NY, streak >= 3 days, not visited today, not on a break; one per day | `STREAK_AT_RISK_HOUR`, `STREAK_AT_RISK_MIN_STREAK` in `tuning.ts` | Evening return rate | A gentle nudge for a real streak | Feels pressuring | Medium |
| Web push: delivery limits | Subscription dropped after 5 consecutive failures (404/410 at once); 2.5 s send timeout | `PUSH_FAILURE_LIMIT`, `PUSH_SEND_TIMEOUT_MS` in `tuning.ts` | Dead subscriptions | Technical guard | | Low |
| Web push: defaults | Off until the player opts in; then Bets, Competitions, Social, Achievements all on | `DEFAULT_PUSH_PREFS` in `push.ts`, `push_*` columns of `notification_prefs` | Opt-in rate | Opt-in is explicit, then useful by default | | Low |
| Notifications: categories | Bets, Competitions, Social, Achievements; default all on | `NOTIFICATION_CATEGORIES`, kind registry in `notifications.ts` | Which events are created | A muted category is never written | | Low |
| Feed page size clamp | 1 to 100 | `getFeedPage` in `repo/social.ts` — **NOT CENTRALIZED** | Technical guard | | | Low |
| Reaction set | fire, clap, laugh, ice; one per user per item | `REACTION_KINDS` in `social.ts` | Expression | Emoji-free, lightweight | | Low |
| Three-Leg Club | 3 legs | `THREE_LEG_CLUB_LEGS` in `tuning.ts` | Badge | | | Low |
| Long Shot | +500 | `LONG_SHOT_ODDS` in `tuning.ts` | Badge | | | Low |
| Calibrated | 20 singles, within 0.05 | `CALIBRATED_MIN_SINGLES`, `CALIBRATED_TOLERANCE` in `tuning.ts` | Badge | Rewards honest pricing sense | Trivially earned or never | Low |
| Giant Slayer | Rating gap 100 | `GIANT_RATING_GAP` in `tuning.ts` | Badge | | | Low |
| Tastemaker | 5 tailers | `TASTEMAKER_TAILERS` in `tuning.ts` | Badge | | | Low |
| Podium | 4+ entrants | `PODIUM_MIN_ENTRANTS` in `tuning.ts` | Badge | | | Low |
| Prop Star | 3 prop legs | `PROP_STAR_LEGS` in `tuning.ts` | Badge | | | Low |
| Badge definitions (ids, names, tiers) | 13 badges (Rookie added 2026-12-18; criterion is the 5-item Starter checklist in `STARTER_ITEMS`, `onboarding.ts`) | `ACHIEVEMENTS` in `achievements.ts` | Recognition | | | Low |
| Share open picks | Default off, opt-in | `user.share_open_picks` default in `schema.ts` | Privacy | PRINCIPLES | | n/a |

## 12. Advanced bet types (ADR 0008; see [betting.md](betting.md))

| Knob | Current value | Location | Affects | Rationale | Signal to change | Mid-season risk |
|---|---|---|---|---|---|---|
| SGP legs | min 2, max 6 | `MIN_SGP_LEGS`, `MAX_SGP_LEGS` in `packages/core/src/tuning.ts` (zod `sgpSlipSchema`) | Longest SGP | Correlation error compounds with legs | SGP payouts exploited at 5-6 legs | Low (placement only) |
| SGP extra margin | 5% off the final decimal | `SGP_EXTRA_MARGIN` (`tuning.ts`) | SGP expected return (on top of leg vig and correlation) | Cover model error in the closed form | Realized SGP ROI above plain parlays | Low |
| SGP minimum price | 1.05 decimal | `SGP_MIN_DECIMAL` | Rejects combinations that are nearly certain | Avoids coin-printing combos | Many `price_too_short` refusals | Low |
| SGP latent model | NBA margin/total SD 12 / 17; NFL 13.5 / 10 | `SGP_MODEL` (`tuning.ts`); must equal the feed's `marginSd`/`totalSd` in `packages/odds/src/simulated.ts` (test enforces) | Correlation between ML/spread/total/props | Derived from the simulated result model | Provider model changes (or a real provider replaces it): recompute | Low |
| Prop vs team-score correlation | points 0.325, pass_yds 0.73, rush_yds 0.47 | `SGP_PROP_SCORE_CORR` | How strongly own-team legs and props correlate | Derived from stat sensitivity vs noise in `simulated.ts` (`scoreElasticity`, `noiseSd`) | New prop stat added: needs a value (TypeScript forces it) | Low |
| Negative correlation reward | none (factor floored at 1) | `sgpPrice` in `packages/core/src/sgp.ts` | Middles (ML + opposite underdog spread) price as plain parlays | Conservative; avoids boosting a rare combo off an approximate model | Players ask for middle pricing | Low |
| Forbidden SGP pairs | both sides, duplicates, ML+spread same side, ML+opposite spread that lays points | `sgpPairIssue` (`sgp.ts`) | Which combos are legal | Logical implication / impossibility | New market types | Low |
| Teaser legs | 2 to 6 | `MIN_TEASER_LEGS`, `MAX_TEASER_LEGS` (`tuning.ts`; zod `teaserSlipSchema`) | Teaser size | Matches table | n/a | Low |
| Teaser points | NFL 6, NBA 4 | `TEASER_POINTS` | Line moved in the bettor's favour | Industry standard | Teaser ROI above target | Medium (open teasers keep their stored teased lines) |
| Teaser payout table | NFL -120/+150/+240/+360/+520; NBA +130/+260/+500/+850/+1400 for 2..6 legs | `TEASER_PAYOUT_AMERICAN` | Teaser expected return; calibrated so even the best-case leg type is below 1.0 EV | Simulated results have no key numbers; table is priced to the normal model | Realized teaser ROI > -3% | Medium (stored `potentialPayout` for open bets; pushes re-tier from the CURRENT table at settlement) |
| Round robin selections | 3 to 8 (k from 2 to N-1; max 70 parlays) | `RR_MIN_SELECTIONS`, `RR_MAX_SELECTIONS` (`tuning.ts`; zod `roundRobinSchema`) | Size of a round robin | Bound the number of bets per action | Players want bigger groups | Low |
| Futures overround | 1.20 | `FUTURES_OVERROUND` (`tuning.ts`) | Futures vig (about 17% of fair value) | Futures are priced with heavy margin elsewhere | Futures ROI above target | Medium (applies at the next price sync; open bets keep their price) |
| Futures probability floor | 0.004 | `FUTURES_MIN_PROB` | Longest futures price (about +20,700 after vig, rounded) | Avoid absurd odds | n/a | Low |
| Futures betting window | closes 7 days before month end | `FUTURES_CLOSE_DAYS_BEFORE_END` | When a monthly futures market stops taking bets and freezes | Late bets know the month is nearly decided | n/a | Low |
| Futures winner tie-break | most wins, then point differential, then team name | `futuresWinner` in `packages/odds/src/simulated.ts` — **NOT CENTRALIZED** | Settlement of ties | Deterministic | n/a | Medium |
| Futures price model | Poisson-binomial wins, independent teams, ties split, normalised | `mostWinsProbabilities` in `simulated.ts` — **NOT CENTRALIZED** | Futures odds | Closed-form and cheap | Prices inconsistent with simulated outcomes | Low |
| Live quote max age | 5,000 ms | `LIVE_MAX_QUOTE_AGE_MS` (`tuning.ts`) | How stale a client price can be at placement | Server-side bet delay (ADR 0008) | Many `quote_stale` on slow clients | Low |
| Live board refresh | 10,000 ms | `LIVE_POLL_MS` (`apps/web/src/lib/constants.ts`) | How often "Live now" re-fetches scores and prices | UI only; the server still re-prices at placement | Stale prices shown (slow) or extra provider load (fast) | Low |
| Live price cadence / suspend point | Prices change only when a scoring step completes (NBA every 3 m 7.5 s, NFL every 12 m 11 s of real time); markets suspend after 95% of the game | `stepsDone`, `LIVE_SUSPEND_ELAPSED` in `simulated.ts` — **NOT CENTRALIZED** | How often live prices change; end-of-game exposure | Score and price share one clock (audit P-01); the 5 s price bucket (`LIVE_PRICE_BUCKET_MS`) is gone | n/a | Low |
| Live price model and vig | Exact distribution of the remaining scoring steps from the displayed score (convolution of the step table, overtime included), vig 4.5% (`BOOK_OVERROUND`), probability clamp 2% to 98% (ML) / 3% to 97% (total). Live total line: half-point nearest an even over/under | `remainingDist`, `marginOutcome`, `totalOutcome`, `liveMoneyline`, `liveTotal`, `liveTotalLine` in `simulated.ts` — **NOT CENTRALIZED** | Live price quality; Close value in play | Was N(expected x r, sd x sqrt(r)) with r from the wall clock and a score derived from the final: +16% to +76% for simple strategies (audit D-01, P-01) | `calibration.test.ts` fails | Low |
| Live markets offered | moneyline and total only | `LIVE_MARKET_TYPES` (`live.ts`); spreads/props stay suspended | What can be bet in play | Spread/props need richer state | Demand for live spreads | Low |
| Close bet margin | 5% | `CLOSE_MARGIN` (`tuning.ts`) | Cost of closing early; discourages closing at fair value | Play money; mirrors typical margin | Players close nearly every bet or never | Low |
| Close fair-probability clamp | [0.01, 0.99] | `CLOSE_PROB_MIN`, `CLOSE_PROB_MAX` | Value of near-certain/near-dead legs | Avoid zero/full values | n/a | Low |
| Close eligibility | open `standard` singles/parlays; not SGP, teaser, future; contest bets until the contest ends; props unpriced in play | `quoteCloseBet` in `apps/web/src/server/bet-services.ts` — **NOT CENTRALIZED** | Which bets can be closed | Fair value is only defined per independent leg | n/a | Low |

## 13. Healthy play (ADR 0010; see [healthy-play.md](healthy-play.md))

| Knob | Current value | Location | Affects | Rationale | Signal to change | Mid-season risk |
|---|---|---|---|---|---|---|
| Daily bet limit range | 1 to 500 per New York day | `DAILY_BET_LIMIT_MIN`, `DAILY_BET_LIMIT_MAX` in `packages/core/src/tuning.ts`; checked by `parseDailyBetLimit` (`health.ts`) | What a player may set for themselves | Self-set, so the cap only guards nonsense | Players want lower/higher bounds | Low (stored limits are not re-validated) |
| Time reminder range and choices | 10 to 720 min; form offers 30, 45, 60, 90, 120, 180, 240 | `REMINDER_MINUTES_MIN/MAX/CHOICES` (`tuning.ts`) | Reminder settings | Presets keep the form simple | Few players use the reminder | Low |
| Break lengths | 24 h, 7 d, 30 d | `BREAK_OPTIONS_HOURS` (`tuning.ts`) | Break choices; never shortened once set | Short, medium and long cool-offs | Requests for other lengths | Low |
| Activity ping interval and server throttle | 60 s | `ACTIVITY_PING_INTERVAL_SECONDS` (`tuning.ts`); enforced in `activityCredit` (`health.ts`) | Load, time-on-site resolution | Cheap writes, minute resolution | n/a | Low |
| Idle gap | 300 s | `ACTIVITY_IDLE_GAP_SECONDS` | Gaps longer than this start a new visit instead of counting as play | Tab left open should not accrue time | Over/under-counting vs. expectations | Low |
| Visit credit | 60 s | `ACTIVITY_VISIT_CREDIT_SECONDS` | Time credited for the first ping of a visit/day | A quick look counts about a minute | same | Low |
| Reality check threshold | 50% of `SEASON_START_BANKROLL` = 5,000 coins net loss in one New York day (season bets settled that day) | `REALITY_CHECK_LOSS_FRACTION` (`tuning.ts`); `REALITY_CHECK_LOSS_COINS`, `realityCheckTriggered` (`health.ts`) | When the one-per-day card appears | Rare and meaningful: half the start bankroll in a day | Card shows too often/never | Low (day-based; follows `SEASON_START_BANKROLL`) |
| Season prize copy | "Season champion wins tickets to a game" (placeholder; official rules pending). Display only, nothing is paid | `SEASON_PRIZE` (`tuning.ts`); `SeasonPrizeBanner` (`apps/web/src/components/season-prize-banner.tsx`) | Banner on Board, Leaderboards, sign-up, join | Owner placeholder prize | Legal review / real prize changes | Low |
| Prize lines | 100, 10, 1 (rank thresholds for dividers and the standing card's "gap to next line") | `SEASON_PRIZE_LINES` (`tuning.ts`); `nextPrizeLine`, `seasonDaysLeft` (`prize.ts`); dividers in `leaderboard-table.tsx` | UI only; no payout attached | Round numbers a casual player can see | Field size changes | Low |
| Reminder / reality-check frequency | At most once per New York day each (dismissal stored per day) | `reminder_dismissed_day`, `reality_check_day` in `user_play_settings` (`schema.ts`) | Nagging | Calm by design | n/a | Low |

## 9. Not tunable today (hardcoded rules, listed for completeness)

| Rule | Location |
|---|---|
| Contest bets excluded from every season query | `contest_id is null` in `repo/leaderboard.ts`, `repo/wallets.ts`, `repo/bets.ts` |
| Contest wallets never topped up | `getWalletForDay` is season-only |
| Daily credit happens on next activity, not at midnight | `getWalletForDay` |
| No odds history stored | `upsertEventsWithMarkets` overwrites selections |

---

## Metrics to watch

Mission metrics (README): engaged users, time on platform, referrals. Health metrics guard the design choices above. "Today?" states whether it can be computed from the existing schema (no new instrumentation).

| Metric | Why | Today? | How / gap |
|---|---|---|---|
| Registered users, sign-ups per day | Reach | **Yes** | `user.created_at` |
| Engaged users (DAU/WAU/MAU) | Mission | **Partly** | No activity log. Proxy: distinct `bets.user_id` by `placed_at`, `contest_entries.joined_at`, `ledger_entries` (daily_topup is written on any activity day, which is a decent "was active" signal, with a lag for missed days), and Better Auth `session` rows. Page views are not recorded |
| Time on platform | Mission | **No** | No session/event telemetry. `session.created_at/updated_at` is too coarse |
| Referrals (friends brought in) | Mission | **Yes** | `count(*) where referred_by_user_id is not null`, by owner. Counts sign-ups through group invite links (credited to the group owner) and `?ref=` share links (credited to the sharer) |
| Group count, members per group, group boards active | Social health | **Yes** | `groups`, `group_members` |
| % busted players | Is the allowance enough? | **Yes** | Season wallets with `balance < 10` (`MIN_STAKE`) and no open bets, per day / at end of day; also players with balance < 10 who return next day |
| Retention after bust | Does busting churn people? | **Partly** | Compare return rate (bets on later days) of busted vs non-busted from `bets` and `wallets`; needs a daily snapshot of balances (derive from the ledger) |
| Concentration of top ranks among high-volume bettors | Does volume buy rank? | **Yes** | Join season leaderboard SQL with `sum(bets.stake)` and bet count per wallet; check turnover and max-leg/stake of the top 1%/10%. Also share of top profit from a single bet |
| Share of profit from a single bet (lottery index) | Luck vs skill | **Yes** | Per player: max single payout - stake over total profit |
| Parlay share | Variance, "fun" demand | **Yes** | Bets with >1 `bet_legs` / all bets, and leg-count histogram; share of stake on parlays |
| Settled bets per player per season, % ranked | Is the 10-bet minimum right? | **Yes** | `settledBets` from leaderboard query |
| Weekly board participation | Is 5 right? | **Yes** | `getPeriodLeaderboardRows` over time |
| Stake size distribution | Is no cap causing all-ins? | **Yes** | `bets.stake / wallet balance at placement` (balance at placement needs ledger reconstruction) or stake vs `granted` |
| Duel acceptance rate | Is matchmaking working? | **Yes** | Duels with 2 `contest_entries` / duels created. Declined and expired duels are both `cancelled` with `finalized_at` set (declines were fixed to match expiry on 2026-12-16); neither has a second entry, so they cannot be told apart from the schema alone |
| Open-challenge time to accept | Matchmaking | **Partly** | `contests.created_at` to accepted entry `joined_at` |
| Duel rating distribution, tier mix | Elo tuning | **Yes** | `duel_ratings` |
| Rating volatility | K factor | **Yes** | `contest_entries.rating_before/after` |
| Tournament entrants per flagship, % who place a bet | Contest appeal | **Yes** | `contest_entries.played`, entrant counts |
| Contest vs season activity split | Does contest play cannibalize season play? | **Yes** | `bets.contest_id is null` share |
| Voids per 1,000 bets | Props/cancellation health | **Yes** | `bets.status = 'void'` |
| Slip rejection rates by code | UX (drift, odds_changed) | **No** | Errors are returned to the client, not logged |
| Calibration (Brier/log score) by player | Skill signal | **Yes (offline)** | `bet_legs.implied_prob_no_vig` and `result` |
| Drift exploitation | Is the sim's moneyline drift being farmed? | **Partly** | Needs odds history, which is not stored; approximate by comparing each moneyline leg's `implied_prob_no_vig` to the event's final outcome rates |
| Real-money harm proxies (late-night play, rapid stake escalation after losses) | Wellbeing | **Partly** | `bets.placed_at` hours and consecutive loss then stake increase; no healthy-play tooling yet |

---

## Discrepancies found

Code vs ADR/docs. The code is documented as truth in this folder. Resolved items were fixed on 2026-12-16 (see CHANGELOG) and removed from this list.

| # | Where | Docs say | Code does | Action |
|---|---|---|---|---|
| 1 | `docs/adr/0002` ("no maximum stake other than your balance") | No cap | zod adds a 1,000,000,000 input sanity cap in `schemas.ts`. Not reachable by balance today; noted for completeness | none |
| 2 | ADR 0002 (declare allowance) vs implementation | "Credits are automatic" | Credits happen on the player's next activity, not at midnight; ranking is unaffected because profit subtracts `granted` | none (clarified in economy.md) |
| 3 | `docs/adr/0006-pools.md` | `status` includes `cancelled` | No code path sets `cancelled`; it is only treated as terminal | *decide*: keep reserved or implement (for example empty pools) |
| 4 | ADR 0006 (Prop pick'em, Pick'em) | Ranked "over the pool"; pick'em entry implied from the start | Pick'em and prop pools accept entrants until `endsAt` (late joiners score 0 for earlier rounds); only survivor entry closes at first kickoff | *doc fix* in ADR if intended |
| 5 | `docs/adr/0006-pools.md` / STATUS | Migration `0004_pools` | Social loops merged as migration 0005; STATUS notes about renumbering are stale | *doc fix* (STATUS updated) |
| 6 | `docs/game-design/betting.md` result model (pregame lines assume a normal total) | Total ~ Normal | NFL totals come from 3s and 7s and are slightly right-skewed: measured over -5.3% vs under -3.8% (CI about +/-1.8 each, 33k games). Pregame lines still use `floor(expected) + 0.5` | *watch*: if a larger sample confirms it, set the NFL total line at the process median |
| 7 | Live moneyline clamps (audit L-03, P-02) | 4.5% hold | With the exact model the naive live moneyline returns about -9% (NBA and NFL): the 2%/98% clamp prices the trailing side short late in games (trailer -19% NBA). No visible-state side is +EV (CI-checked), but naive live ML still holds about double the target | *open*: L-03 fix (suspend instead of clamp) |

## 14. Brackets and leagues (ADR 0009)

| Knob | Current value | Location | Affects | Rationale | Signal to change | Mid-season risk |
|---|---|---|---|---|---|---|
| Bracket sizes | 4, 8, 16 | `BRACKET_SIZES` in `packages/core/src/tuning.ts` | Capacity choices in the create form | Powers of two keep trees tidy | Requests for 32 or odd sizes | Low (stored per bracket) |
| Bracket minimum to start | 3 | `BRACKET_MIN_ENTRANTS` in `tuning.ts` | Start button, auto-start vs cancel | Two players is just a duel | Many cancelled brackets | Low |
| Active brackets per creator | 3 | `MAX_ACTIVE_BRACKETS_PER_USER` in `tuning.ts` | Spam control | | Legit organisers blocked | Low |
| Bracket cadence | NBA daily, NFL weekly | `cadenceForLeague` in `packages/core/src/brackets.ts` | Round window length | Matches sport schedules | Daily rounds too thin on light NBA days | Low (stored per bracket) |
| Bracket start options | NBA next 3 days from tomorrow; NFL next 3 Mondays | `bracketStartOptions` in `brackets.ts` | Lead time for joining | | | Low |
| Draw tiebreak | Higher seed advances | `bracketWinner` in `brackets.ts` | Draws (equal score, neither bet) | Rewards seeding | Many draws in practice | Low |
| League minimum / maximum members | 2 / 16 | `LEAGUE_MIN_MEMBERS`, `LEAGUE_MAX_MEMBERS` in `tuning.ts` | Roster size | Round robin grows quadratically | | Low |
| League playoff threshold and size | 4 members; top 4 | `LEAGUE_PLAYOFF_MIN_MEMBERS` in `tuning.ts`; `playoffSemis` in `leagues.ts` | Whether the last week is playoffs | Need 4 for semis | | Low |
| League minimum weeks | 2 | `LEAGUE_MIN_WEEKS` in `tuning.ts` | Which months can host a league | One regular week plus playoffs | | Low |
| Semifinal length | 3 days (Mon-Wed), final Thu-Sun | `LEAGUE_SEMI_DAYS` in `tuning.ts`; `playoffWindows` in `leagues.ts` | Playoff windows | Fits both rounds in the last week | | Low |
| Active leagues per group | 1 | `MAX_ACTIVE_LEAGUES_PER_GROUP` in `tuning.ts` | Spam control | | | Low |
| League standings order | Wins, fewer losses, draws, profit, hash | `leagueStandings` in `leagues.ts` | Playoff seeding and champion without playoffs | | Byes feel unfair | Low |
| Seed tiebreak | Hash of (bracket or league id, user id) | `tiebreakHash` in `brackets.ts` | Equal ratings and tied standings | Stable "random" | | Low |
| Create/join rate limits | Reuse contest create (10/hour) and join (30/10 min) policies | `POLICIES.contestCreate`, `contestJoin` in `apps/web/src/server/rate-limit.ts` | Form abuse | | | Low |

## 15. Progression (ADR 0011)

| Knob | Value | Code location | Affects | Why this value | Risk if wrong | Sensitivity |
|---|---|---|---|---|---|---|
| Level curve | XP from L to L+1 = 50 x (L+1) | `XP_LEVEL_STEP` in `tuning.ts`; `xpToNext` in `packages/core/src/progression.ts` | Pace of every level | L5 = 700 XP, L10 = 2,700, L20 = 10,450; uncapped (owner decision 2026-12-18) | Too slow or fast to feel rewarding | Medium |
| Rookie quests | 7 quests: 100/100/150/150/50/150/100 = 800 XP | `QUESTS` in `progression.ts` | NPE reward; finishing lands at L5 | Quick first session | Too grindy or too generous | Medium |
| First action of the day | 25 XP, once per NY day (bet, pool entry or competition entry) | `XP_FIRST_ACTION_DAILY` in `tuning.ts`; awarded in `refreshProgress` (`apps/web/src/server/progression-services.ts`) | Daily return | Small and flat | Pressure to play daily | Low |
| Settled bet XP | 5 XP each, +5 if it won, first 10 a day (won, lost or push; no voids, no contest bets) | `XP_SETTLED_BET`, `XP_SETTLED_BET_WON_BONUS`, `XP_SETTLED_BET_DAILY_CAP` in `tuning.ts` | Volume XP | The cap stops bet-spam grinding | Rewards volume | Low |
| Duel win | 50 XP | `XP_DUEL_WIN` in `tuning.ts` | Competition XP | | | Low |
| Tournament / pool finish | Winner 500, top 10% 200, only in fields of 4+ | `XP_FINISH_WINNER`, `XP_FINISH_TOP`, `XP_FINISH_TOP_FRACTION`, `XP_FINISH_MIN_ENTRANTS` in `tuning.ts`; `finishXp` in `progression.ts` | Competition XP | The minimum field stops two-player farming | Small private pools farm XP | Low |
| Fandom slots | Badge shown from L2, second from L5 (picks are free, one per league) | `FANDOM_SLOT_LEVELS` in `tuning.ts` | Cosmetic display | Matches progression.md section 4 | | Low |
| Achievement XP by tier | bronze 50, silver 100, gold 250, platinum 500, diamond 1,000; once per achievement | `ACHIEVEMENT_XP` in `tuning.ts` | XP income from badges | Rare feats pay more; 43 badges total 9,500 XP if all earned | Badge XP outpaces levels | Medium |
| Achievement thresholds | Five-Leg 5 legs; Moonshot +1000; Big Score 5,000 profit; Hot Hand 5 in a row; Duel Regular 5 / Master 25 wins; Talent Scout 5 referrals; Influencer 10 followers; Hype Squad 10 reactions; Dog Pound 3 plus-money legs; level milestones 10/25/50; streak milestones 7/30 (longest play streak) | `FIVE_LEG_CLUB_LEGS`, `MOONSHOT_ODDS`, `BIG_SCORE_PROFIT`, `HOT_HAND_WINS`, `DUEL_REGULAR_WINS`, `DUEL_MASTER_WINS`, `TALENT_SCOUT_REFERRALS`, `INFLUENCER_FOLLOWERS`, `HYPE_SQUAD_REACTIONS`, `DOG_POUND_LEGS`, `LEVEL_MILESTONES`, `STREAK_MILESTONES` in `tuning.ts` | Badge difficulty | Skill and variety, not volume | Too rare or too common (watch rarity %) | Low (badges are never revoked) |
| Showcase size | 3 pinned achievements | `SHOWCASE_MAX` in `tuning.ts`; enforced in `pinAchievement` (`repo/achievements.ts`) | Profile | | | Low |
| Rarity population | Active = at least 1 non-contest bet in the current season | `RARITY_ACTIVE_MIN_BETS` in `tuning.ts`; `getAchievementRarity` | Rarity % shown | A badge's share among people who actually play | Percent swings early in a month | Low |
| Progress refresh throttle | A signed-in render skips the full progress refresh if one ran for the player within 60 s (actions always refresh; a new bet, entry, pick, group join, follow or reaction since the last refresh lifts the throttle) | `PROGRESS_REFRESH_THROTTLE_MS` in `tuning.ts`; `refreshProgress`, `claimProgressRefresh` | Quest / mission / streak XP shown | Fewer queries per render | Up to 60 s delay for progress made outside the explicit actions | Low |
| Weekly board finish XP | Top 10 of the weekly coin board: 300 XP | `XP_WEEK_BOARD_TOP`, `XP_WEEK_BOARD` in `tuning.ts`; `boardFinishXp`; paid by `awardBoardFinishes` | XP | Once per week, global board, same 5 settled-bet minimum | Few players makes top 10 easy | Low |
| Season board finish XP | Top 100: 1,000; top 10: 2,500; champion: 5,000 | `XP_SEASON_BOARD_TOP100`, `XP_SEASON_BOARD_TOP10`, `XP_SEASON_BOARD_CHAMPION` in `tuning.ts` | XP | Matches progression.md section 2; 10 settled-bet minimum | | Low |
| XP board rewards | Weekly top 10: "Grinder of the Week" title for the next week; monthly top 3: Marathon frame (permanent) | `XP_BOARD_WEEK_TITLE_TOP`, `XP_BOARD_MONTH_FRAME_TOP`, `XP_BOARD_TITLE_ID`, `XP_BOARD_FRAME_ID` | Cosmetics only | Fun rewards, never prizes | Grinding for the title | Low |
| Streak XP | 10 x streak length, capped at 70 a day; a signed-in visit is a streak day | `XP_STREAK_PER_DAY`, `XP_STREAK_CAP` in `tuning.ts`; `advanceStreak` in `packages/core/src/streaks.ts`; recorded in `refreshProgress` | Daily return | 7 days reach the cap | Visit-only is farmable (owner chose it for now) | Low |
| Streak freezes | Earn 1 per 7 consecutive days, hold max 2, used automatically on a missed day; a self-chosen break pauses the streak | `STREAK_FREEZE_EVERY`, `STREAK_FREEZE_MAX` in `tuning.ts`; break window from `user_streaks.break_from_day` + `breakUntil` | Streak forgiveness | Forgiving without being permanent | Too generous makes streaks meaningless | Low |
| Daily missions | Hold up to 3, one dealt per empty slot each NY day, never expire, 100 XP each, 1 free reroll per held mission per NY day | `MISSION_SLOTS`, `XP_MISSION`, `MISSION_REROLLS_PER_SLOT_PER_DAY` in `tuning.ts` (enforced in `rerollMission`, `packages/db/src/repo/streaks-missions.ts`); pool in `packages/core/src/missions.ts` | Daily XP (up to ~300 a day at most) | Owner spec | Mission XP outpacing quests | Medium |
| Mission sport weighting | Sport missions use the main sport 70% of the time and have 2x draw weight when a main is set | `MISSION_MAIN_LEAGUE_PROB`, `MISSION_SPORT_WEIGHT` in `tuning.ts` | Mission personalisation | | | Low |
| Underdog mission | Winning bet at +150 or longer | `MISSION_UNDERDOG_MIN_AMERICAN` in `tuning.ts` | One mission template | | | Low |
| Main sport | 2x XP on first-action and settled-bet XP when every leg is in it; 1 switch a season (first pick free); prize eligibility needs it by day 7 and at season end | `MAIN_SPORT_XP_MULTIPLIER`, `MAIN_SPORT_SWITCHES_PER_SEASON`, `MAIN_SPORT_ELIGIBLE_BY_DAY` in `tuning.ts`; `isSportPrizeEligible` in `packages/core/src/mainsport.ts` | XP, future sport-board prizes | Owner spec | Switching abuse once prizes exist | Medium |
| Cosmetic unlock levels | Avatars L1/L3, frames L1/4/7/9/10/20, titles L1/5/6/8/10/15/20, skins L1/7/9 | `AVATARS`, `FRAMES`, `TITLES`, `SKINS` in `progression.ts` | Locker | | | Low |

## 16. Private beta gate
| Knob | Value | Code location | Notes |
|---|---|---|---|
| Gate switch | `BETA_GATE` env, default off | `betaGateConfig` in `packages/core/src/beta.ts` | Off = sign-up unchanged |
| Group invites grant access | `BETA_ALLOW_GROUP_INVITES` env, default on | same | |
| Admins | `ADMIN_USER_IDS` env (comma-separated user IDs) | same (`isAdminUser`); `getBetaAdmin` in `apps/web/src/server/beta.ts` | Others get a 404 on `/admin/beta`. Never by email (unverified; audit S-02) |
| Owner bootstrap | `ADMIN_EMAILS` env + secret `BETA_BOOTSTRAP_CODE` | `isBootstrapSignup` in `packages/core/src/beta.ts` | Lets those emails sign up while the gate is on; grants no admin rights |
| Beta code length / alphabet | 8 characters from the lookalike-free invite alphabet (uppercase) | `BETA_CODE_LENGTH`, `BETA_CODE_ALPHABET` in `beta.ts` | ~31^8 combinations; guessing is also rate limited |
| Code attempt rate limit | 8 burst, 8 per 10 min, per IP | `BETA_CODE_ATTEMPT_BURST`, `BETA_CODE_ATTEMPT_WINDOW_S`; `POLICIES.betaCode` | |
| Waitlist rate limit | 5 burst, 5 per hour, per IP | `BETA_WAITLIST_BURST`, `BETA_WAITLIST_WINDOW_S`; `POLICIES.betaWaitlist` | |
| Limits on admin input | label 80 chars, max uses 1-10,000 (blank = unlimited), waitlist note 280 chars | `BETA_LABEL_MAX`, `BETA_MAX_USES_CAP`, `BETA_WAITLIST_NOTE_MAX` | |
