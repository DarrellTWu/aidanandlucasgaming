# 12 — Production and operations readiness

Audited 2026-12-19 as an SRE launch review. Scope: deploy pipeline, scheduling, observability, data safety, capacity, config. Read-only; nothing was run against Neon/Vercel/Upstash (not reachable from the sandbox), so platform behaviour (Neon retention, Vercel limits) is stated from documentation knowledge and flagged "verify". Earlier IDs are referenced, not repeated: S-01/D-02 (seed), W-11 (silent PGlite fallback), T-13 (seed guard), PG-01/02, and the "no observability" / "tick in renders" notes in `00-summary.md`.

Severity scale as in `README.md`.

## Findings

### O-01 — Migration runner silently skips out-of-order migrations
- **Severity:** High. **Status:** Fixed 2026-12-19: hash-based, journal-order runner that refuses a diverged history (tests in `packages/db/src/migrate.test.ts`).
- **Evidence:** `packages/db/src/client.ts:116-121` takes only the newest `created_at` in `drizzle.__drizzle_migrations` and skips every migration with `folderMillis <= lastMillis`. It never compares hashes or checks that each journal entry is recorded.
- **Why it matters:** Branches are merged in parallel (CLAUDE.md "collisions", HANDOFF §4), and Neon preview branches fork from a parent at creation time. If a database already holds migration B (later timestamp) and a merge later adds migration A (earlier timestamp), A is never applied and nothing fails; the app then crashes at runtime on a missing column. Same for a preview branch that diverged from `main`. Silent skip is worse than a loud failure.
- **Suggested fix:** Apply every journal entry whose hash is not in the table (not "newer than last"); fail the deploy if the table holds a hash the code does not know (diverged branch). Add a test with out-of-order timestamps.

### O-02 — No rollback story, and the deploy ordering makes old instances unsafe
- **Severity:** High. **Status:** Partly fixed 2026-12-19: expand/contract rule, rollback and Neon restore notes in HANDOFF §4. CI lint and the old-build compatibility check are still open.
- **Evidence:** Forward-only SQL in `packages/db/drizzle/0000..0012`; no down files. Build command `pnpm --filter @alg/db db:migrate && next build` (HANDOFF §3) migrates the database before the new build is promoted. `.github/workflows/ci.yml` does not run migrations or check them for compatibility.
- **Why it matters:** For the minutes between "migration applied" and "new deployment live" (and for any warm old instance afterwards), the previous code runs against the new schema. A `DROP`/`RENAME`/`NOT NULL` migration breaks production on every deploy. Vercel "instant rollback" restores old code but not the schema, so a rollback after a destructive migration breaks too. Every preview build also migrates its Neon branch from the same branch's code, so previews never exercise the "old code, new schema" state.
- **Suggested fix:** Adopt expand/contract: additive migrations only in the release that needs them, destructive ones one release later. Add a CI lint that rejects `DROP`, `RENAME`, `SET NOT NULL` without default in new migration files unless annotated. Write the rollback runbook: "roll code back, leave schema; if schema must change, forward-fix with a new migration". Take a Neon restore point (branch) before any migration that is not purely additive.

### O-03 — A failing migration blocks deploy, but a half-failed deploy has no alert, and the migrate step can run against the wrong database
- **Severity:** Medium. **Status:** Open.
- **Evidence:** `packages/db/scripts/migrate.ts:20-26` exits non-zero on failure (good: the build fails and the old deployment stays live; the single transaction at `client.ts:110` rolls back, so no partial schema). But URL precedence is `MIGRATIONS_DATABASE_URL`, then `DATABASE_URL_UNPOOLED`, then `DATABASE_URL` (`migrate.ts:8`) with no guard that the target is the intended environment, and no log line naming the host or branch.
- **Why it matters:** A stray `MIGRATIONS_DATABASE_URL` set on Vercel (or copied between environments) makes every preview build migrate production. The Neon integration injects extra vars (STATUS Known gaps 4) so env drift is already happening. Failed builds notify only via the Vercel/GitHub status; nobody is paged.
- **Suggested fix:** Log the target host (no credentials) and `VERCEL_ENV` at the start. In `migrate.ts`, refuse when `VERCEL_ENV=preview` and the URL host is not a preview branch (or require an explicit `EXPECT_DB_HOST_SUFFIX` var). Do not define `MIGRATIONS_DATABASE_URL` on Vercel at all.

### O-04 — Everything downstream of settlement depends on page traffic until a pinger exists
- **Severity:** High for launch. **Status:** Known (STATUS Environments: "Cron: none yet"); consequences below are new.
- **Evidence:** Tick runs from page renders via `getDbAfterTick` (`apps/web/src/server/runtime.ts:7-14`) and from `GET /api/cron/tick` (`api/cron/tick/route.ts:15-30`). No `vercel.json`; Hobby cron is daily only (HANDOFF §3).
- **Why it matters (what lags with no traffic):** bet settlement (`services.ts:553`), futures sync and settlement (552, 554), duel expiry/going live and tournament finalisation (556), bracket and league advancement (565), pool grading (578), recap notices, streak-at-risk and quiet-hours push flush (590-591), notification pruning, daily-top-up backfill. Overnight, a user's winnings, "your duel expired" and streak-at-risk pushes appear only after the first morning visitor, and that visitor's first render pays the whole backlog (see O-08). Push features are inert without traffic even if VAPID keys are set, because `flushPendingPushes` is a tick step.
- **Suggested fix:** Ship the pinger before launch (see checklist). Keep the lazy tick as a fallback only.

### O-05 — The planned pinger has no failure signal: `/api/cron/tick` always returns 200 and hides step errors
- **Severity:** Medium. **Status:** Open.
- **Evidence:** `route.ts:29` returns `{ ok: true, ran }` even when `tickSteps` swallowed errors (`services.ts:561-584` catch and `console.error`; `settleOpenBets`, `syncOdds` etc. throw and surface as 500 only if uncaught). `ran:false` (lease held) and "ran with 5 of 12 steps failing" look identical to a monitor. The response carries no duration, no counts (bets settled, events synced) and no per-step status. The lease is 3 minutes (`services.ts:507`) with a 2-minute pinger, so a hung tick (DB stall) causes `ran:false` for up to 3 minutes with no alarm.
- **Why it matters:** cron-job.org will mark every call a success. Stuck settlement is only noticed by players. cron-job.org retries only on non-2xx and can disable a job after repeated failures silently.
- **Suggested fix:** Return per-step `{name, ok, ms, count, error?}` and HTTP 500 if any critical step (sync, settle) failed; add `lastSuccessAt`. Use cron-job.org failure notifications plus a second independent check (UptimeRobot/Better Stack heartbeat that expects a ping from the tick on success, so a missing run alerts). Set the timeout there above the tick's worst case. Retries are safe because every step is idempotent (`services.ts:516-519`).

### O-06 — Cron authentication is sound but brittle in two ways
- **Severity:** Low. **Status:** Open.
- **Evidence:** `route.ts:15-23`: Bearer compare is constant-time and fails closed in production only by `NODE_ENV`; Vercel previews also run `NODE_ENV=production`, so an unset `CRON_SECRET` on a preview returns 503 (fine). The secret travels in a header to a third-party scheduler. GET with side effects can be triggered by link prefetchers only if the secret leaks.
- **Why it matters:** One shared secret per environment, no rotation procedure, stored at cron-job.org. Rotation requires changing Vercel and the scheduler together (a gap of failed pings).
- **Suggested fix:** Document rotation (set new in Vercel, redeploy, update scheduler, ordering) and accept two secrets (`CRON_SECRET`, `CRON_SECRET_NEXT`) to make it zero-downtime. Prefer a GitHub Actions `schedule` or Vercel Pro cron only if you want the secret kept inside platforms you already trust (note Actions schedules are best-effort, often 5-15 min late, so cron-job.org is the better choice for a 2-minute cadence).

### O-07 — No health endpoint, no error tracking, unstructured logs
- **Severity:** High for a public launch. **Status:** Open (STATUS Known gaps 2 acknowledges Sentry only).
- **Evidence:** `apps/web/src/app/api/` has only `activity/ping`, `auth/[...all]`, `cron/tick`; no `/api/health`. There is no `app/error.tsx` or `global-error.tsx` (cited by W-series). 46 `console.*` calls in app and package sources, all `console.error/warn` with ad hoc `[tag]` prefixes and raw error objects (e.g. `services.ts:178, 407, 572, 583`, `runtime.ts:12`, `actions.ts:133-179`, `packages/db/src/repo/notifications.ts:66-77`). No request id, user id, bet id or duration is attached. Swallowed-error sites (`[xp]`, `[notify]`, `[push]`, `[tail]`) mean data inconsistencies produce only a log line, which Vercel Hobby retains for about an hour.
- **Why it matters:** Today a settlement failure, a failing odds sync or a Redis outage is invisible. Personal data: logs print caught error objects whole; errors from postgres-js include the SQL text and parameters (stake, user ids), and `[sign-up]`/`[sign-in]` (`actions.ts:161,179`) log raw exceptions that can carry the email address. Check before adding a log drain.
- **Suggested fix (minimum viable set):**
  1. `GET /api/health` (unauthenticated, no data): `select 1`, migration count == journal length, `last_sync` age from `job_leases`, returns 503 when odds sync is older than ~10 minutes. Point an uptime monitor at it.
  2. Sentry (or Vercel's error integration) with `beforeSend` scrubbing of emails and SQL params; add `app/error.tsx` and `global-error.tsx`.
  3. A tiny `log(event, fields)` helper emitting one JSON line (level, event, ids, ms) used by tick steps, settlement (bets settled, coins paid), sign-up and push; never log emails.
  4. Tick step metrics in the cron response (O-05) and a log drain (Axiom/Better Stack free tiers) for retention longer than an hour.
  5. Alerts: health 503, cron failure, error rate spike, Neon storage/compute, Upstash quota.

### O-08 — Tick cost scales with open bets and runs on the render path; no timeout budget
- **Severity:** Medium. **Status:** Open. (Render-path concern itself is in 01/05; this adds the capacity angle.)
- **Evidence:** `settleOpenBets` loads every open bet with legs (`packages/db/src/repo/bets.ts:302-305`) and calls `provider.getEvents` for all their events (`services.ts:104-110`) on every tick; `flushPendingPushes` sends serially up to 500 pushes (`push-services.ts:195`, `.limit(500)`, awaited one by one with a per-send timeout). No `maxDuration` is set anywhere in `apps/web`, so functions use the platform default (verify: Hobby default is 300 s with Fluid compute, 10 s on legacy runtime; the lease is 3 min).
- **Why it matters:** At a few thousand open bets or a push backlog the tick can approach the function limit; Vercel kills the function mid-step, the `finally` lease release (`services.ts:537-539`) may not run, and the lease then blocks all instances until it expires (3 min), during which pages silently skip ticking. Idempotent steps make this safe for data but not for latency. A user-facing page that happens to win the lease inherits the whole duration.
- **Suggested fix:** Export `maxDuration` on the cron route (and give the tick a deadline that stops starting new steps near it); make page-triggered ticks fire-and-forget or only run cheap steps (`after()`); batch settlement by event instead of scanning all open bets; send pushes with bounded concurrency.

### O-09 — Changing `ODDS_SEED` is a destructive operation with no guard, and the docs treat it as just a secret
- **Severity:** High. **Status:** Open. Related to S-01/D-02 (the seed must change before launch, which is exactly this operation).
- **Evidence:** `apps/web/src/server/provider.ts:6` builds the provider from `ODDS_SEED ?? "alpha"`. Everything is derived from the seed: team ratings (`packages/odds/src/simulated.ts:201-209`), the matchup shuffle (223), cancellations (242), scores (273-275), live paths (321-323). `findFixture` resolves an event id against the *current* seed (256-260). Open bets store `eventId` and selection data, but event ids are `league + day + index` (not seed-specific), `getEvents` returns whatever the new seed puts at that index (856-864), and `settleOpenBets` upserts those rows over the stored events (`services.ts:112-115`).
- **Why it matters:** After a rotation, open bets (and futures, contest picks, pool picks) reference fixtures whose teams, ratings and scores have changed. A bet on "Team A to win" can be graded against a different matchup, markets disappear (`null` leaves bets open forever), and upserting overwrites stored event names. Historic settled bets are unaffected (stored), but stored events are overwritten for any still-open reference. The wipe of leaderboard fairness is the intended consequence, but graded results can be wrong, and there is no `SEED_VERSION` recorded in the database to detect it. The same applies to a leaked secret: rotation is the only remedy and is dangerous mid-season.
- **Suggested fix:** Rotate only with zero open exposure: pause betting, let everything settle (or void/refund open bets through a documented admin path using ledger entries), then switch the seed at a season boundary. Store the seed fingerprint (hash) in a `settings` table and have the tick refuse to run if it differs from the environment value. Include the seed fingerprint in event ids if mid-flight rotation is ever needed. Do not set `ODDS_SEED=alpha` in production (HANDOFF §3 lists exactly that).

### O-10 — Backups, PITR and restore are undocumented and untested
- **Severity:** High. **Status:** Open.
- **Evidence:** `grep -i "backup|PITR|restore"` across `docs/` finds only audit files; HANDOFF and STATUS say nothing. `docs/runbooks/` does not exist. Plan: Vercel Hobby plus Neon integration (plan tier unstated; Neon Free keeps a short restore window, about 6 hours or 1 GB of history, verify) .
- **Why it matters:** The product is a ledger: a bad migration, a settlement bug that pays twice, or an operator error is recoverable only from a snapshot. With a short window and no drill, a bug discovered after a weekend is unrecoverable. Every user's coin history is the product.
- **Suggested fix:** Decide the plan tier before launch (Neon Launch or higher for 7 day PITR); document RPO/RTO. Practice a restore once: create a Neon branch at a past timestamp, point a preview at it, run `checkLedgerIntegrity` over all wallets. Schedule a weekly `pg_dump` of production to private storage outside Neon (a GitHub Actions job using a read-only role), because a dropped Neon project loses its history.

### O-11 — Ledger integrity is never checked in production
- **Severity:** Medium. **Status:** Open.
- **Evidence:** `checkLedgerIntegrity` (`packages/db/src/repo/wallets.ts:86-96`) checks one wallet and is referenced only by tests (`db.test.ts`, `jobs.test.ts`, `services.test.ts`, `bet-services.test.ts`, `contests.test.ts`); no route, tick step or script calls it.
- **Why it matters:** The core invariant (balance equals ledger sum) is the best early-warning for double settlement or lost updates, and is cheap to verify in one SQL query. Without a scheduled check, drift is found by an angry player.
- **Suggested fix:** Add a set-based check (`select w.id from wallets w left join (select wallet_id, sum(amount) s from ledger_entries group by 1) l ... where w.balance <> coalesce(l.s,0)`) as a tick step (hourly) or in `/api/health?deep=1` with the cron secret, plus total coins in circulation vs total grants minus fees. Alert on any row. Also check open-stake sums against open bets, and bets stuck `open` whose events are final for more than 15 minutes (stuck-settlement detector).

### O-12 — No runbooks for the incidents this design makes likely
- **Severity:** Medium. **Status:** Open.
- **Evidence:** No `docs/runbooks/` or incident section in HANDOFF/STATUS. Admin surface is `/admin/beta` only (`ADMIN_EMAILS`), so there are no tools to void a bet, refund stakes, pause betting or re-run settlement.
- **Why it matters:** The likely incidents have no operator path: settlement stuck (provider returns nothing, tick failing), bad odds sync (a market with a wrong price being bet before anyone notices; there is no "suspend market" or "void event" switch), bad migration, leaked secret, runaway bot account.
- **Suggested fix:** Write short runbooks (symptom, check, action, who) for: tick failing or lease stuck (`delete from job_leases where name='tick'` is safe because steps are idempotent), stuck bet, mispriced market (needs a kill switch: admin flag `betting_paused` checked in place-bet), bad migration (O-02), leaked `CRON_SECRET`/`BETTER_AUTH_SECRET`/DB URL, seed leak (O-09), Neon outage, Upstash outage (fails open, see O-15). Build the minimum admin actions first: pause betting, void bet or event with ledger refund, force-tick.

### O-13 — Preview and production share more than intended
- **Severity:** Medium. **Status:** Open.
- **Evidence:** HANDOFF §3: one Upstash database for all environments, separated only by key prefix (`rate-limit.ts` comment, `RATE_LIMIT_PREFIX`); `ODDS_SEED=alpha` set for both; previews derive `BETTER_AUTH_URL` from `VERCEL_BRANCH_URL`; `BETA_GATE`, `ADMIN_EMAILS`, bootstrap code are production-only, so previews have no beta gate by default; every preview Neon branch is a copy of production data once production has users (branch from `main` includes real emails and password hashes).
- **Why it matters:** (a) Preview traffic and load tests consume the production Redis quota and a Redis outage hits both. (b) Production data in preview branches means real user PII in a lower-trust environment visible to anyone with Vercel access, and previews run unreviewed branch code against it. (c) Same seed means a result computed on a preview equals production's, which is moot until the seed is private. (d) "Merging to `main` deploys production" with no required approval: CLAUDE.md says never merge, but nothing enforces it.
- **Suggested fix:** Before launch, protect `main` (required review and CI, no force push, restrict who merges). Make production's Neon branch the parent only of anonymised or empty preview branches (create previews from a "staging" parent, not production). Use a separate Upstash database for production. Production-only env vars should be marked "Production" only and the build should assert required production vars (`BETA_GATE`, `CRON_SECRET`, `ODDS_SEED` not `alpha`) when `VERCEL_ENV=production`.

### O-14 — Database connection budget is unverified
- **Severity:** Medium. **Status:** Open (verify on Neon).
- **Evidence:** `packages/db/src/client.ts:55` defaults `DB_POOL_MAX` to 5 per process; Vercel can run many concurrent instances (Fluid compute shares instances across requests, which helps). Neon's pooler (PgBouncer, transaction mode) allows up to 10,000 client connections but only about `0.9 × max_connections` server connections, which scale with compute size (Free 0.25 CU gives around 100). `migrate()` and the tick each hold a transaction/connection for their duration. `lookPooled` disables prepared statements (good).
- **Why it matters:** Pooled mode makes this mostly safe; the risks are (1) long transactions inside the pooler (a tick holding a connection while awaiting a provider call), (2) `DATABASE_URL` accidentally set to a direct URL (no check: `db.ts:18` accepts any), where 5 × N instances exhausts `max_connections`, and (3) advisory locks: `pg_advisory_xact_lock` works through transaction pooling because it is transaction-scoped (correct).
- **Suggested fix:** Log a warning at startup if production `DATABASE_URL` does not look pooled; keep `DB_POOL_MAX` at 3-5; add a Neon connection-count alert; never await network calls to the provider or push services inside a transaction.

### O-15 — Rate limiting fails open, shared Redis quota unwatched
- **Severity:** Low-Medium. **Status:** Open.
- **Evidence:** `rate-limit.ts:47` falls back to per-process memory on any Redis error. Each limited action costs one or more Upstash REST commands; STATUS "not yet load-tested". Free Upstash tier is 500k commands per month (verify) or 10k per day on older plans.
- **Why it matters:** Sign-up and auth limits (`authApi` 30/min) are the only abuse and cost controls before email verification. At quota exhaustion they silently degrade to per-instance limits that multiply with instance count, exactly when traffic is high (a launch spike or a bot run). No alert fires.
- **Suggested fix:** Count Redis fallbacks (log event + metric) and alert on the rate; upgrade to pay-as-you-go before launch; keep a hard in-memory ceiling on sign-up even when Redis is down (fail closed for sign-up specifically).

### O-16 — Secrets inventory and rotation are undocumented; some rotations have side effects
- **Severity:** Medium. **Status:** Open.
- **Evidence:** Secrets: `BETTER_AUTH_SECRET`, `CRON_SECRET`, `DATABASE_URL`/`_UNPOOLED` (Neon-managed), `UPSTASH_REDIS_REST_TOKEN`, `VAPID_PRIVATE_KEY`, `BETA_BOOTSTRAP_CODE`, `ODDS_SEED`, and the unused Neon-injected `NEON_AUTH_*`/`AWS_*` (STATUS Known gaps 4). Rotation notes exist only for BETTER_AUTH_SECRET ("can be regenerated; it only signs sessions", HANDOFF §3).
- **Why it matters / effects:**
  - `BETTER_AUTH_SECRET`: signs session cookies and other tokens; rotating logs everyone out (acceptable) and invalidates any in-flight verification or reset tokens; no dual-secret window.
  - `VAPID_*`: push subscriptions are bound to the application server key; rotating the key makes every stored subscription fail (`push-services.ts:149` deletes on 404/410, but other statuses such as 401/403 are just failures), so all users silently lose push until they re-subscribe, and the client does not re-prompt. Treat as non-rotatable unless forced.
  - `ODDS_SEED`: see O-09.
  - DB credentials: rotate via Neon "reset password" and redeploy; the deploy-time and runtime vars must change together, and previews inherit stale values.
  - Unused injected vars widen the blast radius (Vercel-readable secrets that do nothing).
- **Suggested fix:** Add a `docs/runbooks/secrets.md` table (secret, scope, effect of rotation, procedure, owner, last rotated). Delete unused injected vars. Handle VAPID 401/403 by pruning the subscription and prompting re-subscribe. Mark production secrets "Sensitive" in Vercel.

### O-17 — Production start-up has silent fallbacks that mask misconfiguration
- **Severity:** Medium. **Status:** Open. (W-11 covers the PGlite fallback; additions only.)
- **Evidence:** `provider.ts:6` falls back to `alpha`; `auth.ts:13-18` throws on missing secret in production but only warns otherwise; `push-services.ts:58` generates throwaway VAPID keys outside production; `db.ts:18` falls back to PGlite; `rate-limit.ts` falls back to memory when Upstash vars are absent; `BETA_GATE` defaults off; the cron route skips auth when `CRON_SECRET` is unset outside `NODE_ENV=production`. There is no central env schema (zod) validated at boot.
- **Why it matters:** The Vercel UI filter quirk already caused "Preview vars look missing" (HANDOFF §3). One missing var in production silently yields a working but wrong site (open sign-up, per-process rate limits, guessable results).
- **Suggested fix:** One `env.ts` that validates at boot and, when `VERCEL_ENV=production`, requires `DATABASE_URL`(pooled), `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `CRON_SECRET`, Upstash vars, `ODDS_SEED` (non-default, length at least 32), `BETA_GATE`; fail the build, not the first request.

### O-18 — Build and CI are not a deployment gate
- **Severity:** Low-Medium. **Status:** Open.
- **Evidence:** CI (`.github/workflows/ci.yml`) is a single 35-minute job on every push and PR, and Vercel builds independently of its result; a failing CI does not block the Vercel deploy or the merge to `main` unless branch protection requires it (not configured, per HANDOFF "owner merges"). CI never runs `db:migrate` against Postgres (PG-03) and never tests a migration from the previous release's schema.
- **Suggested fix:** Required status check on `main`; add a CI job: restore schema at `main`, apply the PR's migrations, run a smoke test with the old build (the compatibility test O-02 needs).

## Launch checklist (ordered)

1. Protect `main` (required CI, required review, restricted merge). Make `main` the default branch.
2. Rotate to a private, long `ODDS_SEED` in Production **before any real bet exists** (O-09, S-01); record its fingerprint in the database.
3. Fix O-01 (migration ordering and divergence check) and add the migration safety lint (O-02); write the rollback runbook.
4. Decide the Neon plan for PITR (at least 7 days); run one restore drill; schedule an off-Neon weekly dump (O-10).
5. Add `/api/health`, Sentry, error boundaries, structured logs and a log drain (O-07).
6. Make the tick return step results and HTTP 500 on critical failures; set `maxDuration`; add stuck-settlement and ledger-integrity checks (O-05, O-08, O-11).
7. Create the cron-job.org job (2 min, Bearer header, failure email) plus an independent heartbeat monitor; verify on a preview first (O-04, O-05).
8. Validate production env at build (O-17); separate production Upstash; remove unused Neon vars; use pooled `DATABASE_URL`, no `MIGRATIONS_DATABASE_URL` (O-03, O-13, O-14).
9. Build minimum admin tools: pause betting, void bet/event with refund, force tick (O-12); write the runbooks and secrets table (O-12, O-16).
10. Production gate settings: `BETA_GATE=on`, `ADMIN_EMAILS`, bootstrap code; verify the three security fixes from 03 (S-02, S-03) and PG-01 are in.
11. Set VAPID keys once and never rotate casually (O-16); then confirm pushes flow through the pinger.
12. Smoke test production by hand, watch health and logs for a day, then lift protection.

## What's done well
- Migrations run before the build, fail the deploy on error, and execute in one transaction under an advisory lock that is safe through PgBouncer (`client.ts:106-126`).
- Cron authentication is constant-time and fails closed in production (`route.ts:9-23`); the tick lease plus per-step idempotency make retries and overlap safe (`services.ts:516-519`).
- Pooled/direct URL separation, prepared-statement switch, idle timeout and a pool cap are all handled (`client.ts:46-58`).
- Migration SQL is traced into server bundles (`next.config.ts`), security headers are set, and rate-limit keys are prefixed per environment.
- Non-critical follow-ups (xp, push, notifications) are isolated so they cannot break settlement.
- The handoff docs record real deployment gotchas.

## Not covered
Live Neon/Vercel/Upstash settings and plan limits (not reachable; all platform numbers are "verify"), Vercel function logs, DNS/TLS/custom domain, email deliverability (no email yet), cost projections, load testing, GDPR/data-retention or account deletion, the odds-provider swap (real API quotas) and supply-chain/dependency operations (see 06).
