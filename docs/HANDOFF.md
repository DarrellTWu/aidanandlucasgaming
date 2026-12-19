# Handoff: how to pick this project up

For the next human or agent session. Read in this order: `CLAUDE.md` → `docs/PRINCIPLES.md` (binding hard rules) → `docs/STATUS.md` → this file → `docs/game-design/README.md`.

## 1. Repo map (one minute)

```
packages/core   pure domain logic: odds math, slips, grading, seasons, leaderboards,
                contests, pools, brackets, leagues, social, achievements, health.
                tuning.ts = most tunable numbers (see game-design/tuning.md)
packages/odds   OddsProvider interface + deterministic SimulatedOddsProvider
packages/db     Drizzle schema, migrations (drizzle/0000..0010), repositories, PGlite tests
apps/web        Next.js 16 app: pages (src/app), server services (src/server),
                data shaping (src/lib), Arcade UI primitives (src/components/ui),
                nav source of truth (src/lib/nav.ts), seed script (scripts/seed.ts)
docs/           PRINCIPLES, ARCHITECTURE, STATUS, FEATURES, ROADMAP, adr/0001-0010,
                game-design/ (rules, economy, knobs, changelog), design/DECISIONS.md
```

Key seams:
- **Odds:** everything goes through `OddsProvider` (`packages/odds/src/provider.ts`). A real feed is a new implementation behind the same interface, selected in `apps/web/src/server/provider.ts`.
- **Background work:** `tick()` in `apps/web/src/server/services.ts` does odds sync, settlement, contests, brackets, leagues, pools, futures and system competitions.
- **Placement:** every bet path goes through the services in `server/services.ts` and `server/bet-services.ts`. Health limits are checked there, and zod schemas live in `lib/schemas.ts`.

## 2. Local quick start

```bash
pnpm install
pnpm test && pnpm typecheck
pnpm --filter web seed      # 25 demo players + 10 days of settled bets (stop dev server first)
pnpm dev                    # http://localhost:3000, sign in sharpshooter22@seed.test / password123
```

To reset the local DB, delete `apps/web/.data/`.

## 3. Deploying

### Current deployment (set up 2026-12-18)
- **Vercel** project `aidanandlucasgaming-web` (Hobby, team `dtjwnbas-projects`), linked to this GitHub repo.
  - Root Directory `apps/web`, Node 22.x, framework Next.js.
  - **Build Command override:** `pnpm --filter @alg/db db:migrate && next build`.
  - **Production branch = `main`.** Every other branch builds a protected **Preview**, and previews are our staging.
  - Note: GitHub's *default* branch is still `claude/epic-bell-xbyf4p`, which matches `main`'s commit. Consider making `main` the default.
- **Neon** comes from Vercel's Storage integration (us-east-1), with **preview branching on**, so each preview deploy gets its own database branch. Production uses the Neon `main` branch. Only Postgres was enabled; the extra `NEON_AUTH_*`/AI-gateway/`AWS_*` vars it injected are unused.
- **Upstash Redis:** regional, us-east-1, one database shared by all environments. Keys are prefixed `alg-${VERCEL_ENV}`.
- **Env vars on Vercel** (Production + Preview unless noted):
  - `BETTER_AUTH_SECRET` and `CRON_SECRET`: different values per environment. The owner keeps the CRON_SECRETs in a password manager; BETTER_AUTH_SECRET can be regenerated (it only signs sessions).
  - `BETTER_AUTH_URL`: Production only, `https://aidanandlucasgaming-web.vercel.app`. Previews derive it from `VERCEL_BRANCH_URL`/`VERCEL_URL` (`apps/web/src/server/auth.ts`).
  - `ODDS_SEED`: **must be replaced before the next deploy.** It was `alpha` on both environments, which is public, and the app now refuses to start in production or on previews with a missing, public or short seed. Set a different secret per environment (`openssl rand -hex 32`), Production and Preview each, as a Sensitive variable. See "Odds seed" below.
  - Also: `SKIP_RUNTIME_MIGRATIONS=1`, `UPSTASH_REDIS_REST_URL/_TOKEN`, and `DATABASE_URL` + `DATABASE_URL_UNPOOLED` (set by Neon).
  - **Private beta (set before merging to `main`):** `BETA_GATE=on`, `ADMIN_EMAILS=<owner email(s), comma-separated>` and `BETA_BOOTSTRAP_CODE=<secret>` (owner bootstrap: admin email + this code), then after the owner signs up `ADMIN_USER_IDS=<owner's Account ID from /me>` (the only thing that grants `/admin/beta`) for Production (leave Preview unset/off unless you want to test the gate there). Optional `BETA_ALLOW_GROUP_INVITES=off` to stop friend group invites granting access. Codes are created at `/admin/beta` (sign in with an account whose ID is in `ADMIN_USER_IDS`); there is no seeded code in production.
  - **Not yet set (owner):** `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` for Production + Preview (web push; generate once with `npx web-push generate-vapid-keys`). Without them push is off on Vercel; nothing else breaks.
- **Vercel gotchas learned:**
  - The env-var list has an environment filter that defaults to one environment, which makes Preview vars look missing.
  - Write-only "Secret" vars and the Development environment don't mix; leave Development unticked.
  - A **Redeploy** of a production deployment rebuilds the same old commit. To get a preview of new code, push to the branch.
- **Agents can't reach Neon/Upstash/Vercel from the cloud sandbox** (network allowlist). To see deploy state without the owner, check `gh api repos/DarrellTWu/aidanandlucasgaming/commits/<sha>/statuses` (Vercel posts a status with the deployment link). Ask the owner for build/runtime log excerpts, never secrets.

### Odds seed
- `ODDS_SEED` decides every simulated fixture, price and result. **Anyone who knows it can compute future results**, so treat it like a password: never in the repo, chat, logs or screenshots; Production and Preview get different values. ADR 0003 (addendum 2026-12-19) records why this is accepted for now and when to move to randomness stored at kickoff.
- The server refuses to start (`apps/web/src/server/odds-seed.ts`, checked at boot by `src/instrumentation.ts` and on first use) when `NODE_ENV=production` or `VERCEL_ENV=production` and the seed is unset, a known public value (`alpha`, `test`, ...) or shorter than 32 characters. The error says which rule failed and never prints a non-public seed.
- **Rotating the seed** (after a leak, or the first switch away from `alpha`): event and futures ids carry the seed's fingerprint, so nothing is ever graded against a different game. On the next tick, events stored under the old seed that are still scheduled or live are cancelled: their bet legs are void and stakes refunded, and pools treat them as cancelled games. Open futures markets of the old seed are voided with refunds and the new seed's markets replace them. Events already final keep their stored score and settle from it. Expect one `[tick] retired N unresolvable events ...` warning. To keep the refund wave small, rotate between game windows (NBA games run 00:00-06:00 UTC daily), ideally at a month boundary for futures.
- **Deploying the 2026-12-19 change counts as a rotation** for any database with data: ids before it had no fingerprint, so open bets on unplayed games are voided and refunded once. Staging had no demo data, and production was first deployed with this change already in place (2026-12-19), so it cost nothing.

### Launching production (not done; owner's call)
1. Open a PR from the work branch into `main`. CI runs on it; the owner merges.
2. Vercel deploys production; the build migrates the Neon `main` branch.
3. Owner sets up cron-job.org: `GET https://aidanandlucasgaming-web.vercel.app/api/cron/tick` every 2 min, header `Authorization: Bearer <Production CRON_SECRET>`.
4. Smoke-test production by hand (sign-up, bet). Never seed production.
- The production URL is **public** once deployed: Deployment Protection covers previews only. The owner chose to wait (2026-12-18), likely until email verification exists.

### Staging data and staging smoke tests (open)
- Staging has no demo data. To seed it, either add a guarded seed path that refuses when `VERCEL_ENV=production`, or have the owner run `pnpm --filter web seed` locally with `DATABASE_URL` set to the preview branch's direct URL.
- To run the e2e suite against a preview: create a **Protection Bypass for Automation** secret in Vercel and send it as the `x-vercel-protection-bypass` header (playwright `extraHTTPHeaders`). Also handle the 5/hour/IP sign-up limit, either with a pre-created test account or a preview-only limit override. Credentials reach an agent only through the environment's secret store (`request_credential`), never chat.

### Reference

1. **Postgres (Neon):** create a database. Never use `pglite:` in production; it is single-process and the disk is ephemeral.
   - **Two URLs.** `DATABASE_URL` = the **pooled** URL (host contains `-pooler`; PgBouncer in transaction mode). The app sees `-pooler` and turns prepared statements off (override with `DB_PREPARE=0/1`). `DATABASE_URL_UNPOOLED` = the **direct** URL, used for migrations. Neon's Vercel integration sets both. Another host works too: use its pooled URL for `DATABASE_URL` and its direct URL for `DATABASE_URL_UNPOOLED` (or `MIGRATIONS_DATABASE_URL`).
   - **Connections:** each server instance opens at most `DB_POOL_MAX` connections (default 5). The pooler absorbs many instances; on a direct URL, keep instances × `DB_POOL_MAX` under the database's connection limit.
2. **Migrations:**
   - **Deploy step (recommended):** `pnpm db:migrate`. It uses `MIGRATIONS_DATABASE_URL`, else `DATABASE_URL_UNPOOLED`, else `DATABASE_URL`, and is safe to run on every deploy. Then set `SKIP_RUNTIME_MIGRATIONS=1` on the app. On Vercel (root directory `apps/web`), set the build command to `pnpm --filter @alg/db db:migrate && next build`. Preview deploys then migrate whatever database their env points at, so give Preview its own Neon branch.
   - **Fallback:** without `SKIP_RUNTIME_MIGRATIONS`, the app migrates on first DB use (`apps/web/src/server/db.ts`). Instances cold-starting together are safe: migrations run in one transaction behind `pg_advisory_xact_lock`, which also works through the pooler.
   - The migration SQL is traced into every server bundle (`outputFileTracingIncludes` in `apps/web/next.config.ts`), so `MIGRATIONS_DIR` should not be needed. Set it to the absolute path of `packages/db/drizzle` only if the app logs that it cannot find migrations.
3. **Vercel:**
   - Import the repo, with root directory `apps/web` (pnpm workspace; build `next build`).
   - Set the env vars from `.env.example`: `BETTER_AUTH_SECRET` (`openssl rand -base64 32`), `BETTER_AUTH_URL` (the public URL; required in production), `CRON_SECRET`, `ODDS_SEED` (`openssl rand -hex 32`; a secret, required, see "Odds seed"), plus the database vars above.
   - Running several instances is supported for the database work: one instance ticks at a time (lease in `job_leases`) and settlement is idempotent. Rate limits are shared once the Upstash env vars are set (item 5).
4. **Cron:**
   - Call `GET /api/cron/tick` with `Authorization: Bearer $CRON_SECRET` every 1–2 minutes.
   - The cron route refuses to run in production if `CRON_SECRET` is unset.
   - Vercel Hobby cron is daily only, so use Vercel Pro or an external scheduler (e.g. a GitHub Actions schedule or an uptime pinger).
   - Pages also tick lazily, so the site works without cron, just with lag.
   - The response is `{ ok: true, ran }`; `ran: false` means another instance was already ticking, which is fine.
5. **Before opening to the public:**
   - Rate limits: set `UPSTASH_REDIS_REST_URL`/`UPSTASH_REDIS_REST_TOKEN` (or Vercel's `KV_REST_API_*`); the Redis limiter is already wired in `server/rate-limit.ts`.
   - Add email verification (Resend).
   - Complete legal review.
6. **Cloud agent sessions:** the sandbox network allows npm/GitHub only. To reach the odds API, a hosted DB or Vercel from an agent session, add those hosts to the environment's allowlist. Keys go in as environment secrets, never in the repo.

After the first deploy, run the seed only against a **staging** DB, never production. Then smoke-test sign-up → bet → `/api/cron/tick` → settlement.

## 4. How the work was run (agent orchestration notes)

- A lead session delegated each workstream to a subagent in its own **git worktree**, then merged the result into `claude/epic-bell-xbyf4p`. Each subagent prompt named:
  - which files to avoid, because another agent was working there;
  - which checks must pass: `pnpm test`, `pnpm typecheck`, `pnpm --filter web build`, web lint;
  - a Playwright screenshot pass into the scratchpad, followed by looking at the screenshots.
- **Migration collisions:** two parallel branches that both add a migration get the same number. To resolve:
  1. Keep the first-merged branch's `drizzle/meta/_journal.json` and snapshot.
  2. Delete the second branch's `.sql`.
  3. Run `pnpm --filter @alg/db db:generate --name <name>` from `packages/db`; drizzle regenerates it as the next number.
  4. Never hand-edit an existing migration. Nothing is deployed yet, but treat migrations as immutable from now on.
- **How the migration runner decides (`migrate` in `packages/db/src/client.ts`, audit O-01):** a migration counts as applied when its file hash is in `drizzle.__drizzle_migrations`. Every journal entry not yet recorded is applied in journal order, even if a newer one is already there, so a migration merged in late still runs (`db:migrate` logs it as "out of order"). If the table records a hash the journal doesn't have, the runner stops, applies nothing and names the hash: the database came from a diverged branch, or someone edited an applied migration. Fix it by deleting/resetting that Neon preview branch or `apps/web/.data`; never by editing the table by hand. One exception: if the database has everything this code has *plus* newer migrations, it is just ahead (a rollback), so the runner warns and applies nothing.
- **Schema change rule (expand/contract, audit O-02).** There are no down migrations. The Vercel build runs `db:migrate` *before* the new deployment is promoted, so for a few minutes, and on any warm instance afterwards, the **previous code runs against the new schema**. Every migration must therefore keep the previous release working:
  1. **Expand (release N):** additive only. New tables, new nullable columns, or `NOT NULL` columns with a `DEFAULT`; new indexes. Ship the code that writes and reads the new shape in the same release, but keep it working if rows lack the new data.
  2. **Contract (release N+1 or later):** drop a column/table, or tighten a constraint (`SET NOT NULL`, new `CHECK`/`UNIQUE` on existing data), only once **no deployed release reads or writes it**. That means the release before has already stopped using it, and that release is the rollback target.
  3. **Never rename in place** (column, table, enum value). Add the new name, write to both / backfill, switch reads, then drop the old one in a later release. The same goes for changing a column's type.
  4. Backfills that touch many rows go in their own migration, after the expand step; they must be safe to re-run.
  5. Review each new `.sql` for `DROP`, `RENAME`, `ALTER ... TYPE`, `SET NOT NULL`, and `ADD COLUMN ... NOT NULL` without a default; each needs the rule above or a note in the PR saying why it's safe. (A CI lint for this is still to do, audit O-02.)
- **Rolling back a bad deploy:** roll the **code** back and leave the **schema** alone; expand/contract keeps the previous build working on the newer schema.
  - Vercel → project → Deployments → the last good production deployment → **Promote to Production** (or "Instant Rollback"). That reuses the old build output and does not run `db:migrate`. *(Unverified from here: exact menu names and whether Hobby offers Instant Rollback for every previous deployment.)*
  - A **Redeploy** of an old commit rebuilds and runs the old `db:migrate`; that's fine too: the runner sees the database is ahead, warns, and applies nothing.
  - If the schema itself is wrong, **fix forward**: write a new migration that repairs it and deploy that. Don't edit or delete an applied migration, and don't edit `__drizzle_migrations`.
  - Before a migration that isn't purely additive (any contract step), create a Neon branch of production as a restore point (Neon console → Branches → Create branch from `main`, "current point in time"). *(Unverified: console wording.)*
- **Restoring data with Neon point-in-time restore** (last resort: data loss or a destructive migration that went wrong). Neon keeps a history window and can restore a branch to a past timestamp or create a new branch at that timestamp. Safer path: (1) create a new branch at a time just before the incident; (2) point a preview deployment at it and check it (e.g. `checkLedgerIntegrity` over wallets); (3) then restore production's `main` branch to that time (Neon console → the branch → Restore), or copy just the needed rows across. Everything written after that timestamp is lost on a full restore, so pause traffic first. After a restore, roll back the code to a build that matches the restored schema (the restored `__drizzle_migrations` tells you which migrations it has). *(Unverified from here: our Neon plan's history window. Neon Free has historically kept only a few hours, so check Project settings → History retention before relying on it. Also unverified: exact console labels and whether restore needs the computes stopped. No restore drill has been run yet, audit O-10.)*
- **Game design docs rule (CLAUDE.md):** any change to rules, economy, scoring or a tunable must update `docs/game-design/` (topic doc + `tuning.md` + `CHANGELOG.md`) in the same change.
- **Design loop:**
  - New screens get mockups on the owner's design canvas first or in parallel: https://claude.ai/artifact/V7fDTU4415q4xrTZai3gTB (private; Design type).
  - Pages there: three original directions A, B, C; Competitions; Navigation & new screens; "Arcade — app screens" (includes the **token sheet**, `AR-tokens`); "Arcade — advanced bets".
  - The owner comments on the canvas. Check `read_comments` at the start of each loop.
  - Implementation tokens live in `apps/web/src/app/globals.css`. Record decisions in `docs/design/DECISIONS.md`.
- **2026-12-18 loop (lead + 3 agents in worktrees):**
  - Sonnet: CI + smoke e2e, Upstash limiter.
  - Top tier, kept for concurrency and money-correctness: deploy hardening and the tick/settlement concurrency audit.
  - The lead merged everything, re-ran all checks, and fixed the lockfile and doc conflicts.
  - **Token economy (owner's instruction):** use Sonnet/Haiku for build and mechanical work, and reserve the top model for correctness-critical review and coordination.
  - Merge practice: on `pnpm-lock.yaml` conflicts, take one side and re-run `pnpm install`, then verify `--frozen-lockfile`. After merging, always run test, typecheck, lint and e2e on the combined tree.
  - Pitfall seen: a `(cmd && cmd) | tail` pipeline hides failures. Check exit codes.
- **Cost:** mid-tier models handled nearly all build work. The 5-hour usage limit interrupted agents twice. Interrupted agents keep their worktree and can be resumed by message, but the container is ephemeral: anything not committed and pushed is lost when the session ends.
- **Migration collapse (2026-12-18 merge of kind-curie-upyntl + jolly-hopper-5i8m5k):** both branches had added migration 0009 from `7dd349d`. jolly-hopper's `0009_job_leases` had already been applied to staging (Neon), so it was kept byte-for-byte; kind-curie's `0009_onboarding` ... `0015_web_push` (only ever applied to disposable preview DBs) were deleted with their snapshots and journal entries and regenerated by drizzle as one `0010_progression_and_social` with the identical final schema (verified: its snapshot equals kind-curie's old 0015 snapshot plus `job_leases`). Consequences: (1) any Neon preview branch created from kind-curie's earlier pushes has a `__drizzle_migrations` history that no longer matches and must be deleted/reset; (2) any local `apps/web/.data/` created on kind-curie before the merge must be deleted (`rm -rf apps/web/.data`); (3) from here on, migrations that reached staging are immutable, and parallel branches must regenerate their own migrations on top of the branch that deployed first.

## End-to-end tests

`apps/web/e2e` (Playwright, Chromium), one config (`apps/web/playwright.config.ts`), two suites:

- **Beta gate spec:** `pnpm --filter web e2e:beta` (`E2E_BETA_GATE=1`) starts the server with `BETA_GATE=on`, `ADMIN_USER_IDS=demo_sharpshooter22` (seeded demo players have IDs `demo_<lowercase name>`) and runs only `e2e/beta-gate.spec.ts` (seed adds the dev code `BETA-DEV1`). The default `e2e` run keeps the gate off and skips that spec. CI runs both.
- **Full suite** (all `*.spec.ts` except smoke and the beta gate spec; ~33 tests, about 2-3 min including the build). Harness: `e2e/serve.mjs` (Playwright's `webServer`): fresh temp PGlite dir, `scripts/seed.ts`, `next build` (unless `E2E_REUSE_BUILD=1` and a build exists), `next start` on `E2E_PORT` (default 3100); throwaway VAPID keys and `CRON_SECRET=e2e-cron-secret`; the temp dir is deleted on exit. Each test uses its own seeded demo player (`e2e/helpers.ts`) and a per-player `x-forwarded-for`, so per-IP limits do not trip. Specs must not depend on seed randomness; pick games by position on the board (`game(page, n)` counts upcoming games only and skips live cards). **Clock:** `serve.mjs` preloads `e2e/fixed-clock.cjs` (via `NODE_OPTIONS`) into the seed and the server, shifting Node's clock to 12:00 New York time on the current date so no game is live and tonight's pools and tournaments are still open, whatever time the suite runs. Without it, 7 specs failed during evening NBA games (audit W-18). `E2E_REAL_CLOCK=1` opts out; `E2E_CLOCK_NY_HOUR` picks another hour. The browser keeps the real clock. Covers sign-up/sign-in, every bet kind, Close bet, leaderboards, groups, duels, tournaments, pools, brackets, leagues, tail, break refusal, mobile nav, futures, live, onboarding/progression, missions, achievements, notifications, push opt-in, share cards and referrals.
- **Smoke suite** (`e2e/smoke.spec.ts`, helpers in `e2e/smoke-helpers.ts`): staging-safe, no seed, each test signs up a unique `e2e_*` user. Against the local harness only its unique test (cron tick bearer auth + `{ ok, ran }`) runs; the rest duplicate the full suite and are skipped (`E2E_SMOKE_ALL=1` runs them anyway).
- **Locally:** `pnpm --filter web e2e`. Uses `/opt/pw-browsers/chromium` when present (`E2E_CHROMIUM_PATH`/`PW_CHROMIUM_PATH` override); never run `playwright install` in the cloud sandbox. Traces are off locally, retained on failure in CI.
- **Against staging:** `E2E_BASE_URL=https://<site> E2E_CRON_SECRET=<secret> pnpm --filter web e2e` runs only the smoke suite; no server is started. Sign-up is limited to 5 per IP per hour (the smoke suite does ~6), and previews need a Vercel protection-bypass header (section 3).
- **CI:** `.github/workflows/ci.yml`. A `postgres` job runs the db and web suites on Postgres 16 (`TEST_DATABASE_URL`, `createTestDb()` from `@alg/db/testing`). The `verify` job: install (frozen lockfile), typecheck, test, lint, build, `playwright install --with-deps chromium`, then e2e reusing the build; uploads the Playwright report and test results on failure.
- Vitest ignores `e2e/`.

## 5. Next-loop backlog (suggested order)

1. **Email verification + password reset (Resend).** The owner must provide a domain and a Resend key. This is the main blocker for launching production. Consider a CAPTCHA (e.g. Cloudflare Turnstile) on sign-up at the same time.
2. **Error monitoring** (e.g. Sentry), so staging and production errors are visible without screenshots from the owner.
3. **Staging tooling:** a guarded staging seed, plus running the smoke suite against previews (bypass token, sign-up limit). See section 3, "Staging data and staging smoke tests". Verify push on staging once the owner sets VAPID keys for Preview.
4. **Progression (ADR 0011, `game-design/progression.md`):** phases 1, 2a and 2b are built: XP ledger, levels, Rookie quests, cosmetics, Locker, streaks, daily missions, main sport, 43 achievements, XP boards and board-finish XP. Next: sport-board prizes (owner decision), Pro cosmetics (`design/subscription-proposal.md`).
5. **Notifications:** in-app and opt-in web push are done (2026-12-18); email remains. A "new mission dealt" morning push was not built (missions deal on visit, not in the tick). Email can reuse the `notifications` table, the kind registry (`packages/core/src/notifications.ts`) and `notify()`.
6. **E2E gaps:** survivor used-team state on a later round, bracket start and play-through, league play-through.
7. **Launch production** when the owner says so (section 3, "Launching production").
8. **Real odds provider** behind `OddsProvider`, once a key is approved. Results ingestion for settlement; keep the simulator for tests and demos.
9. **Phase 3 business:** free tier + flat subscription, proposal in `design/subscription-proposal.md` (cosmetics, expression, insights, group tools; never coins, XP, odds, rank or prize eligibility), plus a prize program for leaders (placeholder banner live; needs legal review). Billing needs the owner's Stripe account; subscriptions mean moving off Vercel Hobby (non-commercial) to Pro.
10. **Brand exploration:** replace the placeholder name. This also unblocks a domain for Resend.
11. Remaining features from `docs/FEATURES.md`: group chat (needs moderation), more achievements (pools, brackets, leagues, new bet kinds), calibration track records on profiles.

**Owner steering docs** (owner comments go here or on the design canvas): `research/engagement-tactics.md`, `design/onboarding-and-metagame.md`, `game-design/progression.md` §12 open questions, and `design/subscription-proposal.md`, `design/group-chat-proposal.md`.
