# 06 - Data layer, tests, tooling, docs accuracy

Audited at `028aab6`. Scope: `packages/db` schema, migrations and runner; test shape and quality; tooling and CI; docs vs code. Read-only: nothing was installed, built or run by this audit. The scratchpad logs showed typecheck green for all four packages and core (282), odds (50) and db (140) tests green; the web test run and lint had not finished when this was written.

Overall: the data layer is better than average for AI-authored code (sensible FKs, partial unique indexes, CHECKs on money, bigint balances, timestamptz everywhere, a transaction-scoped advisory lock in the migrator). The weaknesses are in guard rails around it: no CI drift check, lint only for `apps/web`, no formatter, no engine pin, toolchain version skew, an unguarded seed script, and docs that lag the code.

## Findings

### T-01 CI never checks that schema.ts and the migrations agree
- Severity: Medium. Status: Confirmed.
- Evidence: `.github/workflows/ci.yml` runs install, typecheck, test, lint, build, e2e. No `drizzle-kit check`, `drizzle-kit generate` + `git diff --exit-code`, or similar. `packages/db/package.json` scripts have only `db:generate` and `db:migrate`. HANDOFF.md:121 documents that migrations were already renumbered and collapsed by hand once (`0009_onboarding..0015` -> `0010`) and that snapshot/journal had to be kept consistent manually.
- I counted 52 tables, 18 enums and the 7 CHECKs in `meta/0012_snapshot.json` against `schema.ts`: they match today. Nothing enforces it tomorrow.
- Why it matters: a schema edit without `db:generate` passes every test (tests migrate from SQL, so a missing column fails only if exercised) and deploys with drift; with parallel-branch renumbering (HANDOFF §102) this is the most likely data-layer incident.
- Fix: add a CI step that runs `drizzle-kit generate` and fails on a non-empty `git status`, plus `drizzle-kit check` for journal/snapshot consistency.

### T-02 Lint runs only for `apps/web`; packages have no lint, no formatter
- Severity: Medium. Status: Confirmed.
- Evidence: `ci.yml` runs `pnpm --filter web lint`. Only `apps/web/eslint.config.mjs` exists (next core-web-vitals + typescript presets, nothing custom). `packages/core|db|odds/package.json` have no `lint` script. No root ESLint config, no Prettier/Biome/.editorconfig anywhere. Root `package.json` has no `lint` or `format` script.
- Why it matters: the pure domain package and the 5.9k-line repo layer (where money logic lives) get zero static analysis beyond tsc (no `no-floating-promises`, no unused-vars, no import-boundary rules such as "core must not import I/O"). Formatting is by convention only; the code is visibly consistent today only because one author (LLM) wrote it.
- Fix: root flat ESLint config with `typescript-eslint` type-aware rules (`no-floating-promises`, `no-misused-promises`) applied to all packages; `pnpm lint` at root and in CI; add Prettier or Biome with a `format:check` CI step; add `no-restricted-imports` so `core` cannot import `drizzle-orm`/`node:*`.

### T-03 TypeScript and @types/node version skew; Node version not pinned
- Severity: Medium. Status: Confirmed.
- Evidence: root `package.json` devDeps `typescript ^7.0.2`, `@types/node ^26.6.12`; `apps/web/package.json` devDeps `typescript ^6.0.0` (and the lockfile peer ranges `>=4.8.4 <6.1.0` at pnpm-lock.yaml:1403+ cover the eslint tooling). So `packages/*` are typechecked by TS 7 and `apps/web` by TS 6. CI uses `node-version: 22` (`ci.yml:20`), `CLAUDE.md` says Node 22, but there is no `.nvmrc`, `.node-version`, or `engines` field anywhere, while `@types/node` is v26.
- Why it matters: two compilers means a type can pass in one package and fail in another after a bump; Node-26-only APIs type-check but crash on the Node 22 runtime; local devs can run any Node.
- Fix: one TypeScript version (root only, or `pnpm.overrides`), `@types/node` matching the runtime major (22), add `engines.node` and `.nvmrc`, set `engine-strict`.

### T-04 Dependency hygiene: unused or misplaced deps, no pinning, packages rely on hoisted tooling
- Severity: Low. Status: Confirmed.
- Evidence:
  - `apps/web/package.json` declares `@electric-sql/pglite` as a dependency but no file in `apps/web/{src,scripts,e2e}` imports it (the string only appears in `DATABASE_URL` values). It is already a dep of `@alg/db`.
  - `redis` (web devDep) is imported only by `src/lib/rate-limit-redis.real.test.ts:3`, which is skipped unless `REDIS_TEST_URL` is set (`describe.skipIf(!url)`, line 9); CI never sets it, so that test never runs and the dep is dead weight in CI.
  - `typescript`, `vitest`, `@types/node` are declared at root and again in web/db; `packages/core` and `packages/odds` declare no devDependencies at all (rely on root hoist for `tsc`/`vitest`), so `pnpm --filter @alg/core ...` works only because of root.
  - All versions are caret ranges (`^`); reproducibility depends on the lockfile alone (acceptable with `--frozen-lockfile`, which CI uses).
  - `web` imports `drizzle-orm` directly in 12 files (`src/lib/data.ts`, `src/server/services.ts`, `src/app/actions.ts`, ...), bypassing the `@alg/db` repo boundary; see 01-architecture.
- Fix: drop `@electric-sql/pglite` from web; declare per-package devDeps; run the real-Redis test in CI with a `redis` service container or delete it.

### T-05 No Postgres in CI: every DB test runs on PGlite only
- Severity: Medium. Status: Confirmed.
- Evidence: all `packages/db/src/*.test.ts` and `apps/web/src/server/*.test.ts` call `createDb("pglite:memory")`; the e2e harness (`e2e/serve.mjs`) uses a temp PGlite dir; production is Neon (postgres-js, pooled, prepared statements off). `ci.yml` has no `services: postgres`. The postgres-js driver path in `packages/db/src/client.ts:62-68` and the `rowsOf` result-shape shim (`client.ts:92-93`) are exercised only in production.
- Why it matters: PGlite is real Postgres but behaviour differs in concurrency (single connection: none of the "close the remaining double-write races" claims in commit 8cc56b2 or row-lock/`FOR UPDATE`/advisory-lock semantics can really be tested), in driver result shapes, and in the pooler. The most money-sensitive guarantees (concurrent settle/place-bet, tick lease) are untestable here. See also 02-ledger-and-concurrency.
- Fix: add a CI job with a `postgres:16` service running the db suite against `DATABASE_URL`, with a few true-concurrency tests (`Promise.all` of two settles on separate connections).

### T-06 Missing indexes for hot query patterns
- Severity: Medium. Status: Confirmed (patterns), Plausible (impact at current scale).
- Evidence:
  - `bets`: `listBetsForUser` filters `(user_id, season_id, contest_id is null)` and orders by `placed_at desc` (`repo/bets.ts` ~296), and `listSettledBetsForUser` (`repo/bets.ts:329`) filters `user_id` + `status <> 'open'` ordered by `settled_at`. Only `bets_user_season_idx(user_id, season_id)` exists (`schema.ts:265`), so every list sorts in memory per user (fine today), and `social.ts:129` orders `bets` by `placed_at desc, id desc` (feed) with no `(placed_at)` index at all: full scan + sort.
  - `bets_status_idx(status)` (`schema.ts:266`) is a low-selectivity index on a 6-value enum. `listOpenBetsWithLegs` (`repo/bets.ts:303`) loads every open bet unbounded each settlement pass; a partial index `where status = 'open'` is what the settler needs, and the unbounded load itself is a scalability risk (also loads all legs).
  - `bet_futures.market_id` (`schema.ts:364`) has no index but is the filter in `repo/futures.ts:130` and the join at `:160`; `bet_futures.selection_id` likewise.
  - `ledger_entries` has `(wallet_id)` and `(bet_id)` only; ledger-integrity and history queries ordering by `created_at` per wallet would benefit from `(wallet_id, created_at)`.
  - Better Auth tables: `session.user_id` and `account.user_id` (`schema.ts:57-68`) have no index (sign-out-all, user lookups, cascade deletes from `user` seq-scan them); `verification.identifier` (`:~82`) is queried by identifier on every verification and has no index.
  - `pool_picks.event_id` and `follows.follower_id` are covered by the PK/unique indexes; `activity` and `notifications` are well indexed (`schema.ts:749`, `:1024`).
- Fix: add `bets (user_id, placed_at desc)`, `bets (placed_at desc, id)`, partial `bets (id) where status = 'open'` (replace `bets_status_idx`), `bet_futures (market_id)`, `session (user_id)`, `account (user_id)`, `verification (identifier)`.

### T-07 "Append-only" ledger is enforced by convention, not by the database
- Severity: Medium. Status: Confirmed.
- Evidence: `schema.ts:150` doc comment "Append-only ... Never update or delete rows", but no trigger/rule/REVOKE enforces it. `ledger_entries.wallet_id` is `ON DELETE cascade` (`schema.ts:157`): deleting a wallet (or a user, via `wallets.user_id` cascade) silently erases ledger history. `ledger_entries.bet_id` has no ON DELETE (no action), fine. No CHECK ties `amount` sign to `kind` (e.g. `bet_stake` < 0, `bet_payout` >= 0), no CHECK that `kind` and `bet_id` presence agree. `bets.payout`, `bets.potential_payout`, `bet_groups.stake_per_bet` have no `>= 0`/`> 0` CHECK (only `stake > 0` does, `schema.ts:269`).
- Why it matters: the whole economy's audit trail relies on application discipline; a future bug or admin SQL can rewrite history, and `checkLedgerIntegrity` (db.test.ts import) can only detect, not prevent.
- Fix: `BEFORE UPDATE OR DELETE` trigger raising on `ledger_entries`; change the wallet cascade to `RESTRICT`; add sign/kind CHECKs and non-negative CHECKs on payout columns.

### T-08 User deletion is blocked or destructive depending on the table (inconsistent ON DELETE policy)
- Severity: Medium. Status: Plausible (no account-deletion feature found, but GDPR/CCPA-style deletion will need it).
- Evidence: `bets.user_id`, `bets.wallet_id`, `bet_groups.user_id`, `groups.owner_id`, `contest_entries.wallet_id` have no ON DELETE (= NO ACTION) (`schema.ts:239,242,280,383,457`), while `wallets.user_id` cascades (`:129`). Deleting a user therefore cascades into wallets and then fails on `bets.wallet_id`, so deletion is impossible for anyone who ever bet. Conversely `contests.created_by`, `brackets.created_by`, etc. use SET NULL (good), and `activity.actor_id`/`contest_entries.user_id` cascade, erasing others' contest standings when one participant leaves.
- Fix: decide a policy (anonymise the user row and keep bets/ledger vs hard-delete everything) and encode it consistently; document it in an ADR.

### T-09 Enums and text-typed enumerations: mixed approach, ALTER TYPE inside the single migration transaction
- Severity: Low. Status: Confirmed.
- Evidence: `bets.kind` is `text` typed with `$type<BetKind>()` and a default, no CHECK (`schema.ts:255`); likewise several status/kind columns elsewhere (e.g. `user_missions.status`, referenced by the partial index `where status = 'active'` at `:980`) are free text, while 18 pgEnums exist. Migrations `0002`, `0003`, `0006` use `ALTER TYPE ... ADD VALUE`. `migrate()` (`client.ts:104-117`) applies all pending migrations in one transaction; Postgres forbids using a newly added enum value in the same transaction. It works today because no later migration uses the added values in the same run, but a fresh database applying 0000-0012 in one go (CI/tests do) would break the day a migration both adds a value and uses it (e.g. a partial index predicate or backfill). Enum `league` is `["NFL","NBA"]` only, so every new league needs a migration.
- Fix: CHECK constraints (or enums) for the text enumerations; keep "add enum value" migrations separate from migrations that use the value, and add a comment/test noting the transaction constraint.

### T-10 jsonb columns: typed only by `$type`, no validation at the boundary
- Severity: Low. Status: Confirmed.
- Evidence: `events.player_stats` (`schema.ts:183`), `contests.leagues` (`:417`), `pools.options` (`:645`), `activity.payload`, `notifications.payload` (`:746,1012`) use `$type<>()`, which is compile-time only. Reads cast without parsing. `activity.payload`/`notifications.payload` as `Record<string, unknown>` are rendered by `core` copy functions (`packages/core/src/notifications.ts`), so a malformed payload can throw at render time for that user's page.
- Fix: parse with zod (already a web dependency) when reading payloads, or fall back safely in the renderers; add `CHECK (jsonb_typeof(payload) = 'object')`.

### T-11 Integer vs bigint, timestamps: mostly good, a few narrow columns
- Severity: Low. Status: Confirmed.
- Evidence (positives first): every coin column is `bigint({mode:"number"})` (`schema.ts:133,135,159,246-249,286,418,461,607-608`) and all timestamps go through `ts()` = `timestamptz` (`schema.ts:23`). Caveat: `mode: "number"` loses precision above 2^53 and uncapped payouts (docs say "no caps") on long parlays compound; the settler's rounding (`floor`) happens in JS. XP/score columns that are `integer` (`xp_entries.amount`, health limits) are bounded by design. Date-only values (`wallets.last_top_up_day`, `user_activity_days.day`, `xp_entries.day`) are `text 'YYYY-MM-DD'` rather than `date`, which loses type safety and range queries; `wallets.season_id`/`bets.season_id` are text with no FK or format CHECK.
- Fix: add a payout upper-bound check in `core` (or a CHECK `< 2^53`); consider `date` type for day columns and `CHECK (season_id ~ '^\d{4}-\d{2}$')`.

### T-12 Migration runner: well built, with two latent traps
- Severity: Low. Status: Confirmed.
- Evidence: `packages/db/src/client.ts:100-123`: one transaction, `pg_advisory_xact_lock`, own bookkeeping table in `drizzle.__drizzle_migrations`, skip rule `m.folderMillis <= lastMillis` (`:111`). Journal `when` values are strictly increasing (`_journal.json`), so no skipped migration today. Traps: (1) the "newer than the last recorded `created_at`" rule means a migration merged later with an older `when` (the exact parallel-branch scenario in HANDOFF §102-106) is silently never applied on databases that already moved past it; no test or CI check asserts monotonic `when` or that each journal entry has a file. (2) Runtime auto-migration is the default in production unless `SKIP_RUNTIME_MIGRATIONS=1` is set (`server/db.ts:30-34`), and the recommended deploy step lives only in Vercel dashboard settings (HANDOFF:73), not in the repo: no `vercel.json`, and root/web `build` is plain `next build`. Preview builds migrate whatever Neon branch their env points to. No down/rollback path (acceptable for forward-only, but undocumented).
- No migration is destructive: grep for DROP/TRUNCATE/DELETE/UPDATE across `0000..0012` found none (only FK adds, ADD COLUMN, CREATE TABLE/INDEX, ALTER TYPE ADD VALUE). Non-idempotent DDL (`CREATE TABLE` without `IF NOT EXISTS`) is normal for drizzle since the bookkeeping table guards re-runs.
- Fix: a unit test that reads `_journal.json` and asserts strictly increasing `when`, file existence, and snapshot chain; commit a `vercel.json` `buildCommand` (or document the dashboard setting prominently); add a "no `NOT NULL` column without default on a populated table" review note.

### T-13 Seed script has no production guard
- Severity: Medium. Status: Confirmed.
- Evidence: `apps/web/scripts/seed.ts:54-61` opens `process.env.DATABASE_URL ?? "pglite:./.data/pglite"` with no check of `NODE_ENV`, host, or an explicit opt-in; it creates 25 demo players with the password `password123` and backdated bets (CLAUDE.md). A developer with a Neon/prod URL exported (the Vercel/Neon integration sets `DATABASE_URL`) running `pnpm --filter web seed` would plant known-password accounts in the live database. It also adds a dev beta code (`BETA-DEV1`, HANDOFF:127), which would defeat the invite-only gate.
- Fix: refuse unless the URL is `pglite:` or `ALLOW_SEED=1`, and refuse when `VERCEL_ENV=production`; HANDOFF already lists a "guarded staging seed" as TODO.

### T-14 Test suite is slow because every test re-migrates a fresh PGlite
- Severity: Low. Status: Confirmed.
- Evidence: `packages/db/src/db.test.ts:82-86` (and the same `beforeEach` shape in all 12 db test files and 10+ web server tests): `createDb("pglite:memory")` + `migrate(db)` applying 13 migrations before each test. The db package takes ~93s of the pipeline (`test.log`: `Duration 93.19s`) for 140 tests; there is a 60s per-test timeout in `apps/web/vitest.config.mts`.
- Why it matters: slow feedback encourages skipping; high timeouts hide hangs. Isolation itself is excellent (fresh DB per test, no shared state).
- Fix: migrate once per file into a template and clone (PGlite `dumpDataDir()`/`loadDataDir`), or reuse one DB per file with TRUNCATE; lower the timeout.

### T-15 Test coverage shape: strong domain/db coverage, thin where authorization lives
- Severity: Medium. Status: Confirmed.
- Evidence: 53 test files, ~2,470 `expect` calls, zero `skip`/`only`/snapshots (except the env-gated Redis test), 11 uses of real `Date.now()/new Date()` in tests with the `now` injected everywhere else (good), no fake-timer or `Math.random` use. Untested by a sibling or any unit test: all server actions (`apps/web/src/app/actions.ts` 249 lines, `contest-actions.ts`, `bracket-actions.ts`, `pool-actions.ts`, `bet-actions-v2.ts`, `social-actions.ts`, `progression-actions.ts`), `server/auth.ts` (116, session/user resolution), `server/rate-limit.ts`, `server/db.ts` (migration folder discovery), `server/futures-services.ts`, the 1,106-line `lib/data.ts` plus `pool-data.ts` (505), `bracket-data.ts` (408), and `og/cards.tsx`. Auth/authorization, ownership checks and input validation therefore rest on the Playwright e2e suite only (~33 tests, 1 worker, 0 retries, one browser). In core, `sgp.ts`, `teaser.ts`, `roundrobin.ts`, `futures.ts`, `normal.ts`, `props.ts` have no sibling test and are covered only indirectly via `advanced.test.ts` (acceptable but means failures point at the wrong file). `packages/db/src/repo` has 21 modules and 12 test files grouped by feature: `repo/health.ts`, `repo/events.ts`, `repo/push.ts`, `repo/streaks-missions.ts` have no db-level tests of their own. `vitest.config.mts` includes only `src/**/*.test.ts`, so a `.test.tsx` would never run (none exist; no component tests at all). No coverage tool configured, so none of this is measured.
- Fix: unit-test server actions with an auth stub (assert 401/403/ownership), add a coverage report with a floor for `core` and `db`, add a component smoke test or two.

### T-16 E2E design: reasonable but serial and brittle to scale
- Severity: Low. Status: Confirmed.
- Evidence: `playwright.config.ts`: `workers: 1`, `fullyParallel: false`, `retries: 0`, `timeout: 60_000`; whole suite runs against one seeded DB that is mutated by earlier specs (state-order coupling; `smoke.spec.ts` skips duplicated tests via a `coveredByFullSuite` flag, `smoke.spec.ts:8`). CI builds web, then starts `serve.mjs` which seeds again; a second e2e invocation (`e2e:beta`) repeats the server startup. Only Chromium. No `waitForTimeout` anywhere (good). CI runs e2e only after unit tests with one job; total timeout 35 min.
- Fix: acceptable for now; add `retries: 1` in CI to separate flake from failure, and shard by spec once the suite grows. Consider moving e2e to a separate parallel job so unit failures and e2e failures are independent.

### T-17 CI workflow details
- Severity: Low. Status: Confirmed.
- Evidence: `ci.yml`: single serial job (typecheck, test, lint, build, e2e) - a lint failure only shows after 90+ s of db tests; `on: push` and `pull_request` both fire so branch PRs run twice (concurrency only cancels same-ref runs); actions pinned to major tags (`@v4`), not SHAs; no `permissions:` block (defaults to broad token scope for push events); pnpm store cached via `cache: pnpm` but Playwright browsers and `.next/cache` are not cached; `playwright install --with-deps` every run; no secrets used (good); artifacts uploaded only on failure with 7-day retention (good); no dependency audit or Dependabot/Renovate config; no build-time check for `pnpm install --frozen-lockfile` drift beyond the flag.
- Fix: split into parallel jobs (static / unit / e2e), add `permissions: contents: read`, restrict `push` to `main`, cache Playwright and `.next/cache`, enable Dependabot.

### T-18 `.env.example` is nearly complete; a few reads undocumented
- Severity: Low. Status: Confirmed.
- Evidence: I grepped every `process.env.*`/`env.*` read in `apps` and `packages`. Documented in `.env.example`: DATABASE_URL, DATABASE_URL_UNPOOLED, MIGRATIONS_DATABASE_URL, SKIP_RUNTIME_MIGRATIONS, MIGRATIONS_DIR, DB_POOL_MAX, DB_PREPARE, BETTER_AUTH_SECRET/URL, CRON_SECRET, ODDS_SEED, VAPID_*, UPSTASH_*/KV_REST_API_*, RATE_LIMIT_PREFIX, BETA_GATE, BETA_ALLOW_GROUP_INVITES, ADMIN_EMAILS, BETA_BOOTSTRAP_CODE. Not documented: `REDIS_TEST_URL` (test only), `E2E_*`/`PW_CHROMIUM_PATH` (documented in HANDOFF instead), and platform-provided `VERCEL_URL`, `VERCEL_BRANCH_URL`, `VERCEL_ENV`. There is no runtime validation of required vars: `BETTER_AUTH_SECRET` "Required in production" is read ad hoc, and `.env.example` ships `BETTER_AUTH_SECRET=` and `CRON_SECRET=` empty. An unset `CRON_SECRET` means the tick route is open to anyone (documented: "If set, ... requires"). See 03-security.
- Fix: a single zod-validated `env.ts` that fails fast in production on missing secrets and makes the cron endpoint closed by default.

### T-19 Docs accuracy: several stale claims; heavy doc sprawl
- Severity: Low. Status: Confirmed.
- Evidence:
  - `docs/ARCHITECTURE.md:3` says "Phase 1 (MVP) and Phase 2b ... working locally; not deployed" and the stack table says "Hosting (proposed) ... not yet provisioned"; STATUS.md says staging is live on Vercel + Neon with Upstash.
  - `docs/HANDOFF.md:12` says migrations are `drizzle/0000..0010`; the directory has 0000..0012.
  - ARCHITECTURE ledger kinds list omits `bet_close` (added in migration 0006; enum at `schema.ts:93-101`) and the bet status list `open -> won|lost|push|void` omits `closed` (`schema.ts:107`).
  - ARCHITECTURE: "`db -> core` (types only)" is untrue; `schema.ts` imports runtime values from `@alg/core` (e.g. `CONTEST_BANKROLL` default at `:418`), 21 import sites in `packages/db/src`.
  - ARCHITECTURE "Key flows" 1 describes the place-bet guard as a `CHECK (balance >= 0)`, which matches `wallets_balance_nonneg` (`schema.ts:145`): accurate.
  - STATUS "~630 tests": core 282 + odds 50 + db 140 = 472 plus web (not finished in the log) is plausible; unverified.
  - STATUS says the production URL shows `Can't find meta/_journal.json` because `main` is behind: documented, fine, but this means the doc is a point-in-time log not a status.
  - Sprawl: `docs/` holds ~3,000 lines across ARCHITECTURE, FEATURES, ROADMAP, STATUS, HANDOFF, PRINCIPLES, 11 ADRs, `design/`, `research/`, and 10 `game-design/` files; STATUS/HANDOFF/ROADMAP/FEATURES overlap (feature lists and "next steps" appear in several), and CLAUDE.md requires `tuning.md` (356 lines) plus a changelog entry for every tunable change, a heavy manual-sync burden with no CI check (code location column in tuning.md can rot). Paths cited in docs resolved to existing files in my spot-check (no missing `apps/`/`packages/` paths found).
- Fix: collapse STATUS + HANDOFF + ROADMAP into one living status doc; refresh ARCHITECTURE header/stack/ledger kinds; add a CI script that checks that every `tuning.md` code-location path/identifier still exists (and that every export of `core/tuning.ts` has a row).

### T-20 tsconfig strictness: good base, small gaps
- Severity: Low. Status: Confirmed.
- Evidence: `tsconfig.base.json`: `strict`, `noUncheckedIndexedAccess`, `isolatedModules`, `skipLibCheck`; no `noImplicitOverride`, `exactOptionalPropertyTypes`, `noFallthroughCasesInSwitch`, `noUnusedLocals/Parameters`, `verbatimModuleSyntax`, `useUnknownInCatchVariables` is on via strict. `packages/db/tsconfig.json` includes only `src` and `drizzle.config.ts`, so `packages/db/scripts/migrate.ts` (the production deploy step) is never typechecked. `core`/`odds` are `main: ./src/index.ts` TS-source packages with no `composite`/project references, so each `tsc` re-typechecks its dependencies from source (slow as the repo grows). Escape hatches are sparse: 5 `as any|ts-ignore|eslint-disable` total, one `eslint-disable` (`slip-context.tsx:104`), and a `$client` cast in `client.ts:86` (good discipline).
- Fix: include `scripts` in db tsconfig; enable `noFallthroughCasesInSwitch` and `noUnusedLocals`; consider project references.

## What's done well
- Schema: bigint money columns with `mode: "number"` rationale documented, `CHECK (balance >= 0)`, `stake > 0`, window/self-follow/prop-field CHECKs, partial unique indexes expressing real invariants (one season wallet per user-month, one active mission per slot), idempotency keys (`activity.key`, `xp_entries(user_id, dedupe_key)`, `notifications(user_id, dedupe_key)`, `systemKey` uniques), all timestamps `timestamptz`, sensible SET NULL on authorship FKs.
- Migration runner: single transaction + `pg_advisory_xact_lock` that works behind a pooler, test-covered, connection-string precedence documented, `closeDb`, `DB_POOL_MAX`/`DB_PREPARE` knobs derived from pooled-URL detection; no destructive migrations; 13 snapshots consistent with `schema.ts` today.
- Tests: ~2,470 assertions, real behavioural integration tests on PGlite with a fresh DB per test (no shared-state leakage), time injected as `now` rather than read from the wall clock, no skips/`only`, no snapshot tests, e2e uses an isolated temp database and has no sleeps.
- Tooling: `strict` + `noUncheckedIndexedAccess` everywhere, frozen-lockfile install, `packageManager` pinned, `concurrency` cancel, failure-only artifact upload, `pnpm onlyBuiltDependencies` allowlist.
- Docs: `docs/adr/` records decisions; HANDOFF contains concrete operational runbooks and explicit migration-collision rules.

## Not covered
- Whether `.env.example` defaults are safe in a real production deployment beyond the grep (see 03-security).
- Query plans (`EXPLAIN`) on a populated database; index findings are by static reading of WHERE/ORDER BY, not measured.
- Web unit tests and lint results (their logs had not completed at the time of writing); `pnpm audit` output.
- The `apps/web/src/lib/data.ts` query layer beyond its existence (see 01/05).
- Drift between `schema.ts` and the SQL beyond table/enum/CHECK counts (did not run `drizzle-kit generate`).
- Accuracy of numeric claims in `docs/game-design/tuning.md` against `core/tuning.ts` (not spot-checked in depth; belongs with 04-domain-logic).
