# 05 — Web app engineering quality (`apps/web`)

Scope: Next.js 16 App Router usage, layering, data loading and performance, the lazy tick, the root layout, DB handling in serverless, caching, error handling and observability, server actions, client components and the bet slip, accessibility, React and TypeScript hygiene, env handling, the seed script and the e2e suite. Security and coin/ledger correctness are covered in 03 and 02; they appear here only where they overlap with engineering structure.

Audited at `028aab6`. Method: read the code and count patterns with grep. Nothing was built or run, so runtime-cost claims are reasoned from the code. Where a claim depends on framework behaviour I did not run, it is marked **Plausible**.

Quick numbers (`apps/web/src`, excluding tests): 32 `page.tsx`, 37 files with `force-dynamic`, 34 `"use client"` modules, 0 `error.tsx`/`loading.tsx`/`global-error.tsx`, 30 data functions call `getDbAfterTick()`, 30 `revalidatePath("/", "layout")`, ~30 `process.env` reads across 8 files, 0 `as any`, 14 `as unknown as` (mostly the `globalThis` singleton pattern), and 3 of 556 exports unused.

---

### W-01 — Every page render runs the whole tick pipeline, writes included, inline in a GET
- **Severity:** High
- **Status:** Confirmed
- **Evidence:**
  - `apps/web/src/server/runtime.ts:7-15`: `getDbAfterTick()` awaits `tick(db, provider, new Date())` before it returns the DB. 30 page-data functions call it (`lib/data.ts` ×15, `lib/bracket-data.ts` ×5, `lib/pool-data.ts` ×3, `lib/share-data.ts` ×2, ...).
  - `apps/web/src/server/services.ts:546-589` (`tickSteps`): only `syncOdds` is throttled (2 min). Every other step runs on **every** call: `syncFutures`, `settleOpenBets`, `settleFutures`, `ensureSystemTournaments`, `tickContests`, brackets/leagues, `ensureSystemPools`, `refreshStartedEvents`, pool grading, `awardBoardFinishes`, `notifyRecapsReady`, `pruneOldNotifications`, `sendStreakAtRiskPushes` and `flushPendingPushes`. The last two make outbound web-push HTTP calls.
  - `services.ts:104-115` → `packages/db/src/repo/bets.ts:302-305`: `listOpenBetsWithLegs` selects **every open bet in the system** with no limit, asks the provider for their events and upserts those event rows. This happens on each page view.
  - `services.ts:529-544`: the lease acquire and release are two writes to the `job_leases` hot row per page view, even when the run then has nothing to do.
- **Why it matters:** Page TTFB grows with the global count of open bets, pools and contests, not with what the page shows. A GET render does settlement writes, notification pruning and push sends, and a slow push endpoint or provider call stalls a user's navigation. On Vercel this is billed function time on every view. A failure is swallowed (`runtime.ts:11-13`), so the page renders while the tick quietly fails each time.
- **Suggested fix:** Make the cron route the only full-pipeline caller (HANDOFF already plans a 1–2 min external cron). If lazy ticking stays as a safety net, (a) gate it on a cheap staleness check, e.g. `last_tick_at` older than N minutes, read once and cached per instance for ~30 s; (b) run it *after* the response with `after()` from `next/server`, so it never blocks rendering; (c) drop push sending and pruning from the lazy path.

### W-02 — A single request can run the tick two or three times
- **Severity:** High
- **Status:** Confirmed
- **Evidence:** `services.ts:515-544`: the `inFlight` map only merges *concurrent* calls and is cleared in `.finally`. The lease is released when a run finishes. A data function awaited *after* an earlier one therefore starts a fresh, full tick:
  - `app/page.tsx:21-23`: `getUpcomingBoard()` (tick) in `Promise.all`, then `await getSeasonStanding()` (tick again).
  - `app/groups/[id]/page.tsx:27-32`: `getGroupPage` → `getGroupPools` → `getGroupCompetitions`, so 3 sequential ticks.
  - `app/contests/[id]/page.tsx:49-54`: `getContestPage` → `getContestParent`, 2 ticks.
  - `app/u/[displayName]/page.tsx:25,46`: `generateMetadata` and the page each call `getProfile` (not wrapped in `cache()`), so the tick and ~15 queries run twice.
  - The OG image data (`lib/share-data.ts:33,62`) also ticks, so link-preview crawlers trigger the pipeline.
- **Why it matters:** This multiplies W-01 on the busiest pages, and it shows nobody has measured the cost.
- **Suggested fix:** Wrap the lazy tick in React `cache()`, or an instance-level "ticked within the last N s" memo, so it runs at most once per request. Better, take it out of rendering (W-01). Wrap `getProfile` in `cache()`.

### W-03 — No error, loading or global-error boundaries anywhere
- **Severity:** High
- **Status:** Confirmed
- **Evidence:** `find apps/web/src/app -name error.tsx -o -name loading.tsx -o -name global-error.tsx` returns nothing. Only `app/not-found.tsx` exists. Thrown errors are not caught in server actions such as `app/actions.ts:66` (`placeBetForUser`, no try/catch) or `app/bet-actions-v2.ts:50-55` (`placeVia`). On the client, `bet-slip.tsx:151-191` awaits them inside `startTransition` without a catch.
- **Why it matters:** Any DB hiccup (a Neon cold start; `connect_timeout` is 15 s) or a thrown render error replaces the whole app, header and bet slip included, with Next's bare default error page. No "try again" or `reset()` is offered. With blocking renders (W-01/W-05) and no `loading.tsx`, a soft navigation gives no feedback until the full RSC payload arrives, so the app feels frozen.
- **Suggested fix:** Add `app/global-error.tsx`, `app/error.tsx` (with `reset`) and route-level `error.tsx` for the money pages (`/bets`, `/contests/[id]`, `/pools/[id]`). Add `loading.tsx` skeletons, or `<Suspense>` around slow sections, for the board, leaderboard, profile and group pages. Wrap service calls in actions with try/catch that maps unexpected errors to a generic `{ ok: false }`, as `pool-actions.ts:20-25` already does.

### W-04 — The root layout does 6+ queries and writes on every hard load, and its "refresh on every navigation" premise is doubtful
- **Severity:** Medium
- **Status:** Confirmed (cost); Plausible (soft-navigation staleness)
- **Evidence:**
  - `app/layout.tsx:32`: `Promise.all([getViewer(), getWallet(), getSlipWallets(), getUnreadNotificationCount(), getViewerProgress()])`, plus the async `<ReminderBanner/>` (`components/health-panels.tsx:41`, 2 queries).
  - `getWallet` (`lib/data.ts:811-818`) calls `getWalletForDay`, which can *insert* daily top-up ledger entries. It is not wrapped in `cache()`, so a page that also calls it repeats the work.
  - `getViewerProgress` (`lib/progress-data.ts:21-31`) → `refreshProgress` (`server/progression-services.ts:84-111`): the throttle itself is an UPDATE (`claimProgressRefresh`) on every render. When the throttle is open it runs ~10–20 queries (quests, achievements backfill, streak, missions) and may grant achievements.
  - Better Auth is configured without `session.cookieCache` (`server/auth.ts`), so `getViewer` is a DB round trip per request.
  - `docs/ARCHITECTURE.md` ("Notifications → UI") says the bell "refreshes on every navigation". In the App Router, a soft navigation does not re-render a shared root layout. Only a hard load, `router.refresh()` or an action's `revalidatePath` does. This is presumably why 30 actions call `revalidatePath("/", "layout")`.
- **Why it matters:** Every navigation that does render the layout pays for these queries before the first byte, because nothing in the layout is streamed. Meanwhile the balance, unread count, level-up sheet and the streak "visit" recording only update on hard loads and after actions. That is unlike what the docs promise.
- **Suggested fix:** Put the header data inside `<Suspense>`, or in a small client component that fetches `/api/me/summary`, so the layout streams. Move the progress refresh out of rendering, either into the activity ping (`api/activity/ping`, already called each minute) or `after()`. Turn on Better Auth's `cookieCache`. Wrap `getWallet` in `cache()`. Correct the ARCHITECTURE note.

### W-05 — Sequential awaits on pages that could run in parallel or stream
- **Severity:** Medium
- **Status:** Confirmed
- **Evidence:**
  - `app/page.tsx:21-25`: after the `Promise.all`, there are four independent sequential awaits (`listLiveBoard`, `getSeasonStanding`, `getQuestCard`, `getTodayView`).
  - `app/me/page.tsx:25-46`: 7 sequential awaits (`getProfile`, `getPlayPanel`, `getFlair`, `getTodayView`, `getNotificationPrefs`, `getPushOptInProps`).
  - `app/groups/[id]/page.tsx:27-32`: 4 sequential awaits.
  - `lib/data.ts:315-327`: `getMyBetGroups` awaits `toBetViews` for each group in a loop.
  - `lib/data.ts:1005-1006`: two sequential single-row user lookups.
- **Why it matters:** The latency of each step adds up, on top of W-01/W-02.
- **Suggested fix:** Use `Promise.all` for independent reads. Better, split pages into async server components under `<Suspense>` so the fast parts stream first.

### W-06 — N+1 queries and over-fetching in view-model builders
- **Severity:** Medium
- **Status:** Confirmed
- **Evidence:**
  - `lib/data.ts:268`: `canTail: await canTailBet(db, ...)` runs per bet inside `bets.map` (`server/social-services.ts:348-351` → `loadTailableBet`), so it is several queries × N bets on feeds and profiles.
  - `lib/data.ts:850-857`: `groupNames` runs `getGroup` per id in a loop. `lib/pool-data.ts:71-75` does it right with one `inArray` query, so the pattern is inconsistent.
  - `lib/data.ts:1091` (`getSeasonStanding`, home page) and `lib/data.ts:576` (`getProfile`): both load and rank the **entire season leaderboard** (`getLeaderboardRows`, no limit) to find one user's rank and profit.
  - `listBetsForUser` (My Bets) has no limit or pagination within a season.
- **Why it matters:** Cost grows with the number of players and bets on the pages people see most. A beta with a few hundred players will not notice, but this is the kind of cost that has to be redesigned later rather than tuned.
- **Suggested fix:** Batch the tailability check (one query for all candidate bets). Add an `inArray` group-name lookup. Add a SQL "rank of user X" query, or cache the ranked board per season for ~60 s (`unstable_cache` keyed by season). Paginate My Bets.

### W-07 — `lib/data.ts` is a god module, and DB access leaks across layers
- **Severity:** Medium
- **Status:** Confirmed
- **Evidence:**
  - `lib/data.ts` is 1,106 lines with ~110 named imports from `@alg/core`/`@alg/db`. It mixes session/auth (`getViewer`, :165), rate limiting (imports `limitByIp`, :111), formatting (`Intl.DateTimeFormat` ×5), raw Drizzle queries (:236-243, :260-265, :1005-1006), domain decisions (`joinable`/`pending` rules at :1008-1009), view-model mapping and tick triggering, across bets, social, contests, leaderboards, profile, recap and notifications.
  - Raw `db.select` also appears in `lib/pool-data.ts:74,293,414,472` and in `app/actions.ts:111-116` (a display-name uniqueness check with inline SQL).
  - 6 pages import `getReadyDb`/`@alg/db` directly (`app/me/page.tsx:45`, `app/me/locker`, `app/me/teams`, `app/me/achievements`, `app/notifications`, `app/admin/beta`).
  - `"server-only"` guards are in place, so this is a maintainability problem, not a leak.
- **Why it matters:** There is no single rule for where a query lives (repo vs `lib/*-data` vs `server/*-services` vs page). Every new feature extends `data.ts`, the module that decides whether a read ticks is the same one that builds view models, and the domain-specific `*-data.ts` files that were split out later repeat its helpers.
- **Suggested fix:** Split `data.ts` by domain (`viewer.ts`, `bets-data.ts`, `contests-data.ts`, `profile-data.ts`, `leaderboard-data.ts`, `social-data.ts`). Allow queries only in `packages/db/src/repo`; `lib/*-data` should only compose repo calls and map rows to view models; pages should only call `lib/*-data`. An ESLint `no-restricted-imports` rule (no `@alg/db` runtime imports in `app/**/page.tsx` or `components/**`) would enforce this.

### W-08 — A round robin is placed as N separate client-driven requests
- **Severity:** Medium
- **Status:** Confirmed
- **Evidence:** `components/bet-slip.tsx:158-171` loops over the chosen parlay sizes and calls `placeRoundRobinAction` once per size. If size 3 succeeds and size 4 fails, the user is told "N parlays were placed, then: ... Check My Bets before trying again." The client is orchestrating a multi-step money operation.
- **Why it matters:** One user intent becomes several partial transactions. A closed tab, network drop or rate limit (each call counts against `POLICIES.placeBet`) leaves a half-placed round robin, and the client decides the order and the error copy for it.
- **Suggested fix:** Accept `legsPerParlay: number[]` in `placeRoundRobinForUser` and place all sizes in one transaction (or link them by one `groupId`), then send one action call.

### W-09 — Bet slip state: one large context, impure updaters, unvalidated storage, unhandled quote failures, two mounted instances
- **Severity:** Medium
- **Status:** Confirmed (code); Plausible (render cost)
- **Evidence:**
  - `components/slip-context.tsx:192-216`: one context value holds selections, stake, mode, notice and `mobileOpen`. `components/odds-button.tsx:20` (`useSlip()`) runs once per odds button (the board renders up to 80 events × several buttons). Each stake keystroke or mobile-sheet toggle re-renders every `OddsButton`, and `isSelected` is a new O(n) closure on each render.
  - `slip-context.tsx:137`: `setNotice(...)` is called *inside* the `setSelections` updater. Updaters must be pure, and StrictMode or concurrent rendering may call them twice.
  - `slip-context.tsx:103`: the localStorage payload is cast with `as { selections?: SlipSelection[]; ... }`, and the array items are not checked. A stale schema from an older build flows straight into the UI and the action payloads.
  - `bet-slip.tsx:101-104,114-117`: `await quoteSgpAction(...)` inside `setTimeout` has no try/catch. If it rejects, the result is an unhandled promise rejection and the slip stays at "pricing" with the submit button disabled.
  - `bet-slip.tsx:27-29,104,117`: `SgpOk`/`TeaserOk` are re-declared locally and cast (`res as SgpOk | Fail`), although `bet-actions-v2.ts` already exports `SgpQuote`/`TeaserQuote`.
  - `layout.tsx:43-46` + `bet-slip.tsx:501-535`: on mobile the desktop `<BetSlip>` stays mounted, only hidden by CSS (`slip-dock.tsx:15`, `hidden lg:block`). When the sheet opens a second `<BetSlip>` mounts. Both run the quote effects, so each quote is requested twice, and `id="slip-title"` (`bet-slip.tsx:211`) is duplicated in the DOM.
- **Why it matters:** These are correctness traps in the most-used interactive surface, and they get more expensive as the board grows.
- **Suggested fix:** Split the context: a stable actions context plus a selections context, with `useSyncExternalStore` or a selector, so `OddsButton` subscribes only to "is my id selected". Compute the notice outside the updater. Validate stored state with a zod schema and a version key. Catch quote failures and show `quoteError`. Use the exported action types. Render one `BetSlip`, using `matchMedia` to decide placement, or use `useId` for the heading id.

### W-10 — Server actions are used for polling and reads
- **Severity:** Medium
- **Status:** Confirmed (usage); Plausible (queueing impact)
- **Evidence:**
  - `components/live-board.tsx:56-84` polls `liveBoardAction()` every `LIVE_POLL_MS` (10 s, `lib/constants.ts:4`) for every board viewer. It keeps polling when there are no live events: the component returns `null` at :86, but the effect is already running.
  - `quoteSgpAction`/`quoteTeaserAction`/`quoteCloseBetAction` are reads too.
  - `bet-actions-v2.ts:116-124`: `futuresBoardAction` and `myRoundRobinsAction` are never referenced (dead code).
- **Why it matters:** Server actions are POST-only and uncacheable, and Next's client router runs them one after another. A slow poll in flight can delay the user's "Place bet" action. Polling with nothing to show wastes function invocations.
- **Suggested fix:** Serve the live board from a `GET` route handler (it can be CDN-cached for a few seconds, since it is the same for everyone). Stop polling while `events.length === 0` (back off to e.g. 60 s). Delete the unused actions.

### W-11 — Env vars are read in many places without validation, and the DB silently falls back to PGlite in production
- **Severity:** Medium
- **Status:** Confirmed
- **Evidence:**
  - ~30 `process.env.*` reads across 8 files (`server/auth.ts` ×8, `server/push-services.ts` ×5, `server/db.ts` ×3, `api/cron/tick/route.ts`, `server/beta.ts`, `server/provider.ts`, `server/rate-limit.ts`, `lib/share-data.ts`), plus `DB_POOL_MAX`/`DB_PREPARE` in `packages/db`. There is no `env.ts`.
  - `server/db.ts:18`: `process.env.DATABASE_URL ?? "pglite:./.data/pglite"`. A production deploy with a missing or misnamed `DATABASE_URL` does not fail fast. It tries an on-disk PGlite under a read-only or ephemeral filesystem.
  - `auth.ts:13-33` does fail fast for its own vars, which shows the right pattern in one place only.
- **Why it matters:** Config mistakes show up as confusing runtime errors on the first request, or as data written to a throwaway DB, instead of a clear failure at boot.
- **Suggested fix:** Add one `server/env.ts` (zod schema, parsed once, with required-in-production rules), import it everywhere, and validate it from `instrumentation.ts` `register()` so a bad deploy fails at startup.

### W-12 — The seed script has no guard against running on a production database
- **Severity:** Medium
- **Status:** Confirmed
- **Evidence:** `apps/web/scripts/seed.ts:57-60` uses whatever `DATABASE_URL` is set and creates 25 accounts with the known password `password123` (:28), backdated bets and achievements. The only safeguard is prose in `docs/HANDOFF.md:94` ("never production").
- **Why it matters:** A developer with prod or staging env vars pulled locally (`vercel env pull`) is one command away from planting known-password accounts and fake history on the real leaderboard.
- **Suggested fix:** Refuse unless the URL is `pglite:` or `SEED_ALLOW_REMOTE=1` is set, and always refuse when `VERCEL_ENV === "production"` or the host matches a production allowlist.

### W-13 — Logging only, with failures swallowed and no error reporting
- **Severity:** Low
- **Status:** Confirmed
- **Evidence:** 30 `console.error` calls. Several helpers swallow errors by design: `safely()` (`server/progression-services.ts:70-76`), the tick step try/catches (`services.ts:557-583`), the lazy tick (`runtime.ts:11-13`) and `claimProgressRefresh(...).catch(() => true)` (`progression-services.ts:87`). The app has no `instrumentation.ts`/`onRequestError` and no error tracker, and logs carry no request ids.
- **Why it matters:** The "never fail the main action" approach is reasonable, but nobody will learn about a broken XP, notification or tick step on a deployed beta except by reading Vercel logs by hand.
- **Suggested fix:** Add `instrumentation.ts` with `onRequestError`, a small `log.error(scope, err, ctx)` wrapper and an error tracker (e.g. Sentry free tier). Record the outcome of each tick step (the `/api/cron/tick` JSON could report per-step failures).

### W-14 — Server action results have inconsistent shapes
- **Severity:** Low
- **Status:** Confirmed
- **Evidence:** 55 exported actions use ~20 distinct return types: `void` (16), `{ error: string } | void` (9), `PlacedBet | ActionFailure`, `{ ok: boolean; error?: string }`, `PlaceBetResult` (in `actions.ts:50-52`, a different shape from `ActionFailure` in `bet-actions-v2.ts:31`), several `*FormState` types, `PoolActionResult`, `Result`, and so on. Some redirect on success and some return `{ ok: true }`. `bet-slip.tsx:153` has to declare a union by hand to accept both bet-action families. The `-v2` suffix in `bet-actions-v2.ts` is a naming smell.
- **Suggested fix:** Adopt one `ActionResult<T> = { ok: true; data: T } | { ok: false; error: string; code?: ErrorCode }` with shared helpers. Fold `bet-actions-v2.ts` into domain-named action files.

### W-15 — Accessibility gaps in the dialog and the transient sheet
- **Severity:** Low
- **Status:** Confirmed
- **Evidence:**
  - `components/bet-slip.tsx:522`: `role="dialog" aria-modal="true"` with no focus moved into it, no focus trap, no Escape handler and no focus return. There are no `Escape`, `.focus()` or `autoFocus` uses anywhere in `src`.
  - `components/level-up-sheet.tsx:13`: the sheet auto-hides after 15 s while it holds links (WCAG 2.2.1 Timing Adjustable).
  - `level-up-sheet.tsx:25`: `aria-label="Dismiss"` on a button whose visible text is "Close" (2.5.3 Label in Name).
- **Suggested fix:** Use the native `<dialog>` with `showModal()`, which gives focus handling and Escape for free. Drop the auto-hide or pause it on focus and hover. Remove the mismatched `aria-label`.

### W-16 — TypeScript and duplication nits
- **Severity:** Low
- **Status:** Confirmed
- **Evidence:**
  - The literal `"NFL" | "NBA"` is repeated 10× instead of core's `League` (`bet-slip.tsx:29,69`, `slip-context.tsx:16,44`, `contest-note.tsx:6`, ...).
  - `lib/schemas.ts:34,44,46` double-cast `z.enum(X as unknown as [string, ...string[]]) as z.ZodType<...>`. Zod 4 accepts readonly tuples, so the casts are unnecessary and hide type drift.
  - `lib/data.ts:170` casts `session.user as { ... displayName?: string }` instead of using Better Auth's inferred additional-fields type.
  - The local `const coins = (n) => n.toLocaleString("en-US")` is redefined in 8 files although `lib/coins.ts` exports `formatCoins` for exactly this.
  - 19 separate `new Intl.DateTimeFormat(...)` instances are spread across modules. A shared `lib/format.ts` would remove the duplication.
  - `lib/types.ts` (448 lines of view models) does **not** duplicate core names (0 overlaps), which is good.
- **Suggested fix:** Mechanical cleanups. Consider `@typescript-eslint/no-unnecessary-type-assertion` and a lint rule against the local `coins` helper.

### W-17 — `@alg/core` barrel without `sideEffects: false` is imported by 12 client components
- **Severity:** Low
- **Status:** Plausible
- **Evidence:** `packages/core/package.json` exports only `./src/index.ts` (54 modules, ~7k LOC) and does not declare `"sideEffects": false`. 12 `"use client"` modules import from `@alg/core` (e.g. `bet-slip.tsx:8-20`, `slip-context.tsx:3`).
- **Why it matters:** Without the flag, the bundler must keep any module with top-level code (catalog tables such as achievements, cosmetics and tuning), which can inflate the client JS shipped with the slip on every page.
- **Suggested fix:** Add `"sideEffects": false` to core (it is pure by charter) and check with `next build` and the bundle analyzer.

### W-18 — E2E suite flakiness risks
- **Severity:** Low
- **Status:** Plausible
- **Evidence:**
  - `apps/web/playwright.config.ts`: `workers: 1`, `retries: 0` and a fresh seeded DB per run, which is good.
  - The app and the specs use the real clock. Season (month), week and NY-day boundaries change the board, missions, wallets and top-ups, so a CI run near NY midnight or month end can fail. No `now` injection or Playwright `clock` is used.
  - There are 45 positional `.nth()`/`.first()` selectors ("pick games by position", HANDOFF:128).
  - `e2e/helpers.ts:22-27` gives each player its own `x-forwarded-for`, which only works because the app trusts that header for rate limits (see 03).
- **Suggested fix:** Allow a test-only fixed clock (e.g. `E2E_NOW` honoured by `provider.ts` and the `now` used in services, or Playwright `page.clock` plus a server env). Prefer `data-testid` or role-and-name selectors scoped to a game card.

---

## What's done well
- **Hydration-safe formatting.** Every `Intl.DateTimeFormat`/`toLocaleString` call pins `en-US` and `America/New_York`, and the slip loads localStorage after mount. No `suppressHydrationWarning` is needed.
- **Server/client boundary hygiene.** `import "server-only"` is used in the data and server modules. Client components receive plain view models (`lib/types.ts`), and ms timestamps cross the boundary instead of `Date` where it matters.
- **Validation and protection in actions.** Server actions validate input with zod (`lib/schemas.ts`, with tests), rate-limit, and return user-facing messages. Auth form actions echo values back so React's form reset does not wipe input.
- **DB setup.** The DB singleton on `globalThis` retries after a failed migration (`server/db.ts:20-26`). Migrations run under an advisory lock, and the pooler is detected so prepared statements are turned off automatically.
- **Request de-duplication.** `getViewer`, `getUnreadNotificationCount`, `getViewerProgress` and `getTodayView` use React `cache()`. The layout batches with `Promise.all`.
- **Accessibility basics.** Labels via `useId`, a global `:focus-visible` outline, `role="status"`/`alert` on slip messages, 44 px minimum targets (`min-h-11`), and section `aria-labelledby`.
- **Type safety.** No `as any` and no `@ts-ignore` outside tests. Dead code is minimal (3 unused exports of 556).
- **E2E harness.** Isolated (temp PGlite, seeded, serial), with separate smoke and beta-gate modes and CI artifacts on failure.

## Not covered
- Real bundle sizes, Lighthouse/LCP and measured TTFB (no build or run was allowed). W-01/W-02/W-04/W-17 should be confirmed with timings.
- Visual colour-contrast checks (only the code was read). The OG image routes' rendering. The full read of every page and component: the deep reads were the board, slip, layout, data layer, profile, groups, contests and actions; the others were sampled by grep.
- Security of actions, cron and rate limits (03), and ledger/settlement correctness (02).

## Lead auditor follow-up (measured)
- **W-17 not borne out.** The production build of `028aab6` ships 868 KB of uncompressed client JS in 27 chunks (largest 224 KB, the framework). No client chunk contains the odds simulator or server-side `core` modules (searched for `SimulatedOddsProvider`, `seasonIdFor`, `LEADERBOARD_MIN_SETTLED_BETS`, `ACHIEVEMENTS`). Adding `"sideEffects": false` to `@alg/core` is still harmless hygiene, but it is not a problem today.
- **W-01/W-02 measured:** see A-01 in [01-architecture.md](01-architecture.md). The Board page runs 2 ticks per render. Disabling the tick did not change latency at seed scale.
