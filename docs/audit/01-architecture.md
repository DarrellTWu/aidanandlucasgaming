# 01 — High-level architecture

Audited by the lead auditor. Scope: package boundaries, layering, where work runs, scalability of the core loops, and whether the shape of the code will hold up as features keep landing.

## Overall verdict (first pass)

The **package split is sound and is the project's best structural decision**: `core` is genuinely pure (no `Date.now()`, `Math.random`, `process.env` or I/O in non-test files), it has no dependencies, and `db`/`odds` depend on it only for types and rules. Ledger-style storage for coins and XP, idempotency keys on derived data, injectable clocks (`now: Date` threaded everywhere) and an `OddsProvider` seam are all choices a senior engineer would make.

The weaknesses are in the **application layer** above the packages. There is no single place where use-cases live. Orchestration is split across four homes (`db/repo/*` transaction scripts, `web/server/*` services, `web/lib/*-data.ts` read models, and `web/app/*-actions.ts` server actions), and the boundaries between them are by habit rather than rule. The biggest single problem is the **lazy tick**: background work is run synchronously inside page renders and server actions, several times per request, and much of it writes to the database every time.

## Findings

### A-01 — The background "tick" runs inside page renders, several times per request, and writes every time
- **Severity:** Medium today, High before a public launch (write load and growth, not current latency)
- **Status:** Confirmed by reading code and by measurement (below).
- **Measured (2026-12-18, instrumented copy of `028aab6`, production build, seeded PGlite, 25 players):**
  - Board (`/`) runs **2 full ticks per render**; `/leaderboard`, `/bets`, `/me` run 1 each. Each tick took **47–99 ms** inside `tickSteps`.
  - 20 Board requests at concurrency 10 ran **40 ticks**: none shared the in-process run and none were skipped by the lease, so neither guard did its job under load.
  - However, **disabling the tick did not measurably change end-to-end latency at this scale**: serial p50 0.12 s with tick vs 0.15 s without; parallel p50 1.20 s vs 1.27 s, both within noise. At seed scale the tick is not the bottleneck; something else in the render dominates. That needs its own profiling (see W-04/W-05/W-06).
  - So the case for fixing A-01 rests on: (a) every page view is several write transactions (lease upsert, futures upsert, event upserts), which matters on Neon (network round trips per statement, connection slots, compute billing), (b) the cost grows with open bets and active competitions system-wide, and (c) step failures and slow steps (push sends) land on whichever user's request ran them. It does **not** rest on latency measured today.
- **Evidence:**
  - `apps/web/src/server/runtime.ts:7-15` — `getDbAfterTick()` awaits a full `tick()` before returning the DB handle.
  - `getDbAfterTick()` is called by **25** read functions in `apps/web/src/lib/data.ts` and by most other `lib/*-data.ts` files and server actions.
  - `apps/web/src/server/services.ts:529-546` — in-process de-duplication only covers *concurrent* callers (`inFlight` is cleared in `.finally`). Sequential awaits in one render each start a new tick. Example: `apps/web/src/app/page.tsx:20-25` awaits `Promise.all([...])`, then `getSeasonStanding()`, then `getQuestCard()`, then `getTodayView()` in sequence, after the layout's own `Promise.all` (`app/layout.tsx:32`). One Board render can therefore run the tick 2-4 times.
  - Each tick run, even with nothing to do, performs writes: the lease upsert (`packages/db/src/repo/jobs.ts:11-24`), `syncFutures` upserting every futures market with **no throttle** (`apps/web/src/server/futures-services.ts:8-12`, called unconditionally at `services.ts:553`), and `settleOpenBets` which loads **every open bet in the system**, calls the provider for all their events and upserts those events (`services.ts:104-115`). Only `syncOdds` is throttled (`services.ts:549`).
  - Then it runs contests, brackets, leagues, pools, notifications, pruning and push flushes (`services.ts:548-596`) before the page can render.
- **Why it matters:** Page latency grows with the number of open bets and active competitions in the whole system, not with the viewer's own data. On Vercel + Neon every page view becomes several write transactions, which costs money, burns connection slots and produces lock contention on `job_leases`. Lease losers skip (good), but they still paid for the lease attempt, and the winner's page waits for the entire tick. A slow step (push delivery, a big settlement batch) becomes a slow page for whichever unlucky user triggered it.
- **Suggested fix:**
  1. Make the request path read-only: replace `getDbAfterTick()` in render paths with `getReadyDb()`.
  2. Move the tick to the cron route (already exists) and schedule it (external pinger or Vercel Pro cron). If lazy ticking is kept as a fallback, run it **after the response** with `after()` from `next/server` (already used for push delivery, commit `1c909f2`), and gate it on a cheap "last tick finished > N s ago" read, not on the lease write.
  3. Throttle `syncFutures` like `syncOdds`, and make `settleOpenBets` only consider bets whose events have changed status since the last run (e.g. query open bets joined to events that are final, rather than all open bets).

### A-02 — Writes during GET renders (progress refresh, achievements) in the layout
- **Severity:** Medium
- **Status:** Confirmed
- **Evidence:** `apps/web/src/lib/progress-data.ts:21-33` — `getViewerProgress()` (called from the root layout on every navigation) runs `refreshProgress` and may `grantAchievementsFor`, both of which write XP, notifications and achievements.
- **Why it matters:** Renders are supposed to be safe to repeat, prefetch and cache. Writes in render mean link prefetches and bots can trigger awards; errors in award code can break navigation; and it adds DB round trips to every page. There is a 60 s throttle (commit `380d423`), which limits but does not remove the cost.
- **Suggested fix:** Award progress at the point where the triggering action happens (bet placed, bet settled, group joined) — most hooks already exist in services — and make the layout purely read the XP total.

### A-03 — No clear application-service layer; use-cases are spread over four places
- **Severity:** Medium (maintainability; it is the root cause of several other findings)
- **Status:** Confirmed
- **Evidence:**
  - Workflow and business rules inside the data package: `packages/db/src/repo/contests.ts` (`finalizeContest`, `tickContests`, `acceptDuel`), `repo/pools.ts` (`tickPoolsDetailed`, `gradePoolPicks`), `repo/brackets.ts` (`tickBrackets`, `startBracket`). These are transaction scripts that decide outcomes, not repositories.
  - Workflow in web services: `apps/web/src/server/services.ts` (placement, settlement, tick orchestration, referrals, system pools/tournaments), `bet-services.ts`, `social-services.ts`, etc.
  - Raw Drizzle queries in read models and actions, bypassing the repo layer: `lib/data.ts:932,1005-1006`, `lib/pool-data.ts:74,293,414,472`, `lib/share-data.ts`, `app/actions.ts:15`, `app/pool-actions.ts:7`.
  - Server actions import `@alg/db` directly in 11 of 13 action files.
- **Why it matters:** When the rules for "what happens when a contest ends" live partly in `db/repo/contests.ts`, partly in `server/social-services.ts` (`recordContestOutcomes`) and partly in `server/services.ts` (tick ordering), it is hard to see or test the whole use-case, and easy to add a new entry point that forgets a step (e.g. a health-limit check or a notification). It also makes the `db` package impossible to reuse without dragging in game rules.
- **Suggested fix:** Adopt a written rule and enforce it with an ESLint `no-restricted-imports` rule:
  - `core`: pure rules (as now).
  - `db/repo`: persistence only, plus the small atomic transactions that need row locks (keep these, they are correct to keep close to SQL), but no cross-aggregate workflows.
  - `web/server/*-services.ts`: the only place for use-cases (one function per user intent or job step); server actions and cron call only these.
  - `web/lib/*-data.ts`: read models, calling repo query functions; no `drizzle-orm` imports.
  - `app/*-actions.ts`: parse input, get the viewer, call one service, revalidate. No `@alg/db` imports.
  Migrate opportunistically, file by file, rather than as a big-bang refactor.

### A-04 — The tick is a long, order-dependent pipeline with inconsistent error isolation
- **Severity:** Medium
- **Status:** Confirmed
- **Evidence:** `apps/web/src/server/services.ts:548-596`. Some steps are wrapped in `try/catch` (contest follow-ups, brackets/leagues, board finishes); others are not (`syncFutures`, `settleOpenBets`, `settleFutures`, `ensureSystemTournaments`, `tickContests`, `ensureSystemPools`, `refreshStartedEvents`, `tickPoolsDetailed`, `notifyRecapsReady`, `pruneOldNotifications`, the push steps).
- **Why it matters:** One failing step (e.g. a provider error in `refreshStartedEvents`, or a push service timing out) aborts every step after it, for every tick, until fixed. Notifications, pool grading and push flushes can silently stop. Because `runtime.ts` logs and swallows the error, nothing surfaces to an operator (there is no error monitoring yet; STATUS "Known gaps" 2).
- **Suggested fix:** Represent the tick as a list of named steps run by a small runner that isolates each step, records duration and outcome (and the last error) in `job_leases` or a `job_runs` table, and returns a per-step report from `/api/cron/tick`. Mark which steps depend on earlier ones (settlement before contest finalization) and skip only those dependants on failure.

### A-05 — Settlement and standings scale with the whole system on every call
- **Severity:** Medium (fine for a private beta, a wall later)
- **Status:** Confirmed
- **Evidence:**
  - `services.ts:104-180` — `settleOpenBets` loads all open bets with legs, grades in JS, and settles one bet per transaction in a loop; `recordSettlements` follows.
  - `lib/data.ts:1087-1094` — `getSeasonStanding()` builds the full season leaderboard for every user (`getLeaderboardRows` + `rankStandings`) to find the viewer's rank, on every Board render.
- **Why it matters:** Combined with A-01, every page view costs O(open bets + all players). At a few hundred active players that is noticeable; at thousands it is the main source of latency.
- **Suggested fix:** Drive settlement from events that changed to final (indexed query); compute the viewer's rank with a SQL window function or `COUNT(*) WHERE profit > mine` over an aggregate; cache leaderboard aggregates for a minute (`unstable_cache` / a materialized table updated by the tick).

### A-06 — `lib/` mixes pure helpers, server-only data access and client-safe code
- **Severity:** Low
- **Status:** Confirmed
- **Evidence:** `apps/web/src/lib/` holds pure helpers (`odds-math.ts`, `coins.ts`, `labels.ts`), Zod schemas, a rate-limiter implementation (`rate-limit-redis.ts`), and server data loaders that hit the database (`data.ts`, `pool-data.ts`, `bracket-data.ts`, `share-data.ts`, …). Server-only enforcement is by `import "server-only"` in 13 files rather than by folder.
- **Why it matters:** It is easy for a client component to import a helper from a module that also imports the DB, and the folder name gives no hint which files are safe. `lib/data.ts` alone is 1,106 lines covering board, bets, futures, leaderboards, groups, profiles, feed, recap, wallet, contests and notifications.
- **Suggested fix:** Split into `lib/` (pure, client-safe), `server/queries/` (read models, `server-only`), and split `data.ts` by feature (`queries/board.ts`, `queries/profile.ts`, …).

### A-07 — Versioned and parallel modules signal incomplete refactors
- **Severity:** Low
- **Status:** Confirmed
- **Evidence:** `apps/web/src/app/bet-actions-v2.ts` alongside `app/actions.ts`; `services.ts` re-exports `failWith = failContest` (`services.ts:316`); two type modules (`packages/core/src/types.ts` domain contract and `apps/web/src/lib/types.ts`, 448 lines of view models).
- **Why it matters:** "v2" names outlive their reason and confuse readers about which path is canonical.
- **Suggested fix:** Name modules by feature (`bet-actions.ts` for advanced bet kinds, or merge), and delete aliases.

## What's done well (architecture)
- `core` purity is real and enforced in practice; time is always injected (`now: Date`), which makes the domain fully testable.
- Append-only ledgers for coins and XP with cached balances, and unique dedupe keys for derived data (feed, achievements, notifications, XP).
- Provider seam (`OddsProvider`) with a deterministic simulated implementation; real feeds can be swapped in.
- Cross-instance tick lease plus per-step idempotency, with the reasoning documented (`ARCHITECTURE.md` "Key flows" 6).
- Migrations behind an advisory lock with a build-time `db:migrate` step and runtime fallback.
- ADRs exist for every major decision, and a tunables registry keeps magic numbers out of the code.
- Tests run against a real Postgres engine (PGlite) rather than mocks.

## Still to examine (lead auditor)
- Measure tick cost per page with a running app (number of ticks and DB statements per Board render).
- Coupling between notification/push hooks and repo code (`setNotificationCreatedHook` installed from `server/db.ts`).
- How feature flags / env configuration are centralised.
