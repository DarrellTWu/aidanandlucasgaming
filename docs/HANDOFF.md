# Handoff: how to pick this project up

For the next human or agent session. Read in this order: `CLAUDE.md` → `docs/PRINCIPLES.md` (binding guardrails) → `docs/STATUS.md` → this file → `docs/game-design/README.md`.

## 1. Repo map (one minute)

```
packages/core   pure domain logic: odds math, slips, grading, seasons, leaderboards,
                contests, pools, brackets, leagues, social, achievements, health.
                tuning.ts = most tunable numbers (see game-design/tuning.md)
packages/odds   OddsProvider interface + deterministic SimulatedOddsProvider
packages/db     Drizzle schema, migrations (drizzle/0000..0009), repositories, PGlite tests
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
  - Also: `ODDS_SEED=alpha`, `SKIP_RUNTIME_MIGRATIONS=1`, `UPSTASH_REDIS_REST_URL/_TOKEN`, and `DATABASE_URL` + `DATABASE_URL_UNPOOLED` (set by Neon).
- **Vercel gotchas learned:**
  - The env-var list has an environment filter that defaults to one environment, which makes Preview vars look missing.
  - Write-only "Secret" vars and the Development environment don't mix; leave Development unticked.
  - A **Redeploy** of a production deployment rebuilds the same old commit. To get a preview of new code, push to the branch.
- **Agents can't reach Neon/Upstash/Vercel from the cloud sandbox** (network allowlist). To see deploy state without the owner, check `gh api repos/DarrellTWu/aidanandlucasgaming/commits/<sha>/statuses` (Vercel posts a status with the deployment link). Ask the owner for build/runtime log excerpts, never secrets.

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
   - Set the env vars from `.env.example`: `BETTER_AUTH_SECRET` (`openssl rand -base64 32`), `BETTER_AUTH_URL` (the public URL; required in production), `CRON_SECRET`, `ODDS_SEED`, plus the database vars above.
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

## End-to-end tests

Smoke suite in `apps/web/e2e` (Playwright, Chromium). Flows: sign-up with 18+ attestation, sign-in/out, single bet, 2-leg parlay, leaderboard params, break refusal, mobile 5-tab nav, cron tick auth.

- **Locally:** `PW_CHROMIUM_PATH=/opt/pw-browsers/chromium pnpm --filter web e2e --trace off` (never run `playwright install` here). It builds the app and starts it on port 3210 (`E2E_PORT`) against a fresh temp PGlite dir, so stop anything else using that port. Set `E2E_SERVER_LOGS=1` to see server output.
- **Against staging:** `E2E_BASE_URL=https://<site> E2E_CRON_SECRET=<secret> pnpm --filter web e2e`. No server is started. Tests create their own uniquely named users; sign-up is limited to 5 per IP per hour, so don't loop it. (Locally each test sends a random `x-forwarded-for` to dodge that limit.)
- **CI:** `.github/workflows/ci.yml` has `check` (typecheck, test, lint, build) and `e2e` (installs Chromium, runs the suite, uploads the Playwright report on failure).
- Vitest ignores `e2e/`.

## 5. Next-loop backlog (suggested order)

1. **Email verification + password reset (Resend).** The owner must provide a domain and a Resend key. This is the main blocker for launching production. Consider a CAPTCHA (e.g. Cloudflare Turnstile) on sign-up at the same time.
2. **Error monitoring** (e.g. Sentry), so staging and production errors are visible without screenshots from the owner.
3. **Staging tooling:** a guarded staging seed, plus running the smoke suite against previews (bypass token, sign-up limit). See section 3, "Staging data and staging smoke tests".
4. **Broaden the e2e suite** beyond the 8 smoke flows (see "End-to-end tests"): same-game parlay, teaser, round robin, futures, Close bet, duel accept with hidden picks, tournament join, survivor and pick'em picks, group invite, tail. Use Sonnet; keep tests creating their own users.
5. **Full visual QA sweep** at 1440 and 390 of every route, plus fixing the minor UI leftovers listed in STATUS.md (good Haiku/Sonnet work).
6. **Launch production** when the owner says so (section 3, "Launching production").
7. **Real odds provider** behind `OddsProvider`, once a key is approved. Results ingestion for settlement; keep the simulator for tests and demos.
8. **Notifications** (opt-in, informational only): challenge received, bet settled, pool round result.
9. **Phase 3 business:** free tier + flat subscription (cosmetics, social, analytics; never bankroll, odds or rank), prize program for leaders (after legal review). Subscriptions mean moving off Vercel Hobby (non-commercial) to Pro.
10. **Brand exploration:** replace the placeholder name. This also unblocks a domain for Resend.
11. Remaining features from `docs/FEATURES.md`: group chat (needs moderation), more achievements (pools, brackets, leagues, new bet kinds), calibration track records on profiles.
