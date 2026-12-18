# Handoff: how to pick this project up

For the next human or agent session. Read in this order: `CLAUDE.md` → `docs/PRINCIPLES.md` (binding hard rules) → `docs/STATUS.md` → this file → `docs/game-design/README.md`.

## 1. Repo map (one minute)

```
packages/core   pure domain logic: odds math, slips, grading, seasons, leaderboards,
                contests, pools, brackets, leagues, social, achievements, health.
                tuning.ts = most tunable numbers (see game-design/tuning.md)
packages/odds   OddsProvider interface + deterministic SimulatedOddsProvider
packages/db     Drizzle schema, migrations (drizzle/0000..0011), repositories, PGlite tests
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

## 3. Deploying (the owner's next focus)

1. **Postgres (Neon):** create a database and set `DATABASE_URL=postgres://…`. Migrations run automatically on first DB use (`migrate()` in `apps/web/src/server/db.ts`). Never use `pglite:` in production; it is single-process and the disk is ephemeral.
2. **Vercel:**
   - Import the repo, with root directory `apps/web` (pnpm workspace; build `next build`).
   - Set the env vars from `.env.example`: `BETTER_AUTH_SECRET` (`openssl rand -base64 32`), `BETTER_AUTH_URL` (the public URL; required in production), `CRON_SECRET`, `ODDS_SEED`.
   - If migrations aren't found, set `MIGRATIONS_DIR` to the absolute path of `packages/db/drizzle` in the build output.
3. **Cron:**
   - Call `GET /api/cron/tick` with `Authorization: Bearer $CRON_SECRET` every 1–2 minutes.
   - The cron route refuses to run in production if `CRON_SECRET` is unset.
   - Vercel Hobby cron is daily only, so use Vercel Pro or an external scheduler (e.g. a GitHub Actions schedule or an uptime pinger).
   - Pages also tick lazily, so the site works without cron, just with lag.
4. **Before opening to the public:**
   - Swap the in-memory rate limiter for Upstash/Redis: implement the `RateLimiter` interface in `apps/web/src/lib/rate-limit.ts` and wire it in `server/rate-limit.ts`.
   - Add email verification (Resend).
   - Complete legal review.
5. **Cloud agent sessions:** the sandbox network allows npm/GitHub only. To reach the odds API, a hosted DB or Vercel from an agent session, add those hosts to the environment's allowlist. Keys go in as environment secrets, never in the repo.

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
- **Cost:** mid-tier models handled nearly all build work. The 5-hour usage limit interrupted agents twice. Interrupted agents keep their worktree and can be resumed by message, but the container is ephemeral: anything not committed and pushed is lost when the session ends.

## 5. Next-loop backlog (suggested order)

1. ~~**Committed e2e suite**~~ **Done (2026-12-18).** `apps/web/e2e`, `@playwright/test`, 33 tests, about 2 min including the build.
   - Run: `pnpm --filter web e2e` (add `E2E_REUSE_BUILD=1` to reuse an existing `.next` build; `E2E_PORT` changes the port, default 3100).
   - Setup is `e2e/serve.mjs` (Playwright's `webServer`): fresh temp PGlite dir, `scripts/seed.ts`, `next build` (unless reusing), `next start`. The temp dir is deleted on exit.
   - Browser: uses `/opt/pw-browsers/chromium` when that path exists (set `E2E_CHROMIUM_PATH` to override); otherwise Playwright's own browser (CI runs `playwright install`). Never run `playwright install` in the cloud sandbox.
   - Covered: sign-up with 18+ attestation and sign-in; single, parlay, same-game parlay, teaser and round robin; Close bet; leaderboard metric/period/scope links; group create plus invite-link join (second browser context); duel challenge, accept and hidden picks; tournament join and contest bet; pick'em join and picks; tail; break refusing bets; mobile bottom bar at 390px; futures bet; live board (places a live single only when the simulator has an in-play game, else asserts the board renders); survivor join and pick (seed creates "NBA Survivor - fresh start", starting tomorrow); bracket create plus invite-link join; group league start and schedule.
   - Each test uses its own seeded demo player (so tests do not interfere) and a per-player `x-forwarded-for`, so the per-IP sign-in limits are not hit. Specs must not depend on seed randomness (the seed uses `randomInt`); pick games by position on the board, not by team name.
   - CI: `.github/workflows/ci.yml` runs install, test, typecheck, lint, build, then e2e (with `playwright install --with-deps chromium`).
   - Not yet covered: survivor used-team state on a later round, bracket start and play-through, league play-through.
2. ~~**Full visual QA sweep**~~ Done 2026-12-18 (two passes; leftovers in STATUS.md).
2b. **Progression (ADR 0011, `game-design/progression.md`):** phases 1, 2a and 2b are built: XP ledger, levels, Rookie quests, cosmetics, Locker, streaks, daily missions, main sport, 43 achievements, XP boards and board-finish XP. Next: sport-board prizes (owner decision), Pro cosmetics (`design/subscription-proposal.md`), web push for missions and streaks.
3. **Deploy to staging** once the owner provides Neon + Vercel (section 3), then production-harden: Redis rate limits, email verification, error monitoring.
4. **Real odds provider** behind `OddsProvider`, once a key is approved. Results ingestion for settlement; keep the simulator for tests and demos.
5. ~~**Notifications**~~ **In-app and opt-in web push done (2026-12-18); email remains.** Owner action: set production VAPID keys (see STATUS). A "new mission dealt" morning push was not built (missions deal on visit, not in the tick). Web push / email can reuse the `notifications` table, the kind registry (`packages/core/src/notifications.ts`) and `notify()`; add a delivery worker keyed on unsent rows and a per-channel preference.
6. **Phase 3 business:** free tier + flat subscription, proposal in `design/subscription-proposal.md` (cosmetics, expression, insights, group tools; never coins, XP, odds, rank or prize eligibility), plus a prize program for leaders (placeholder banner live; needs legal review). Billing needs the owner's Stripe account.
7. **Brand exploration:** replace the placeholder name.
8. Remaining features from `docs/FEATURES.md`: group chat (needs moderation) and calibration track records on profiles.

**Owner steering docs** (owner comments go here or on the design canvas): `research/engagement-tactics.md`, `design/onboarding-and-metagame.md`, `game-design/progression.md` §12 open questions, and `design/subscription-proposal.md`, `design/group-chat-proposal.md`.
