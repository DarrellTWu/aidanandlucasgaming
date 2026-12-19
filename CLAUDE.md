# CLAUDE.md

Play-money sportsbook; the mission is to maximize engagement. Read `README.md` and `docs/PRINCIPLES.md` first. The three hard rules there are the core ethic and are binding: no real money, no cash-out, no pay-to-win. The owner sets the balance between engagement tactics and player wellbeing case by case; don't pre-reject tactics on wellbeing grounds — present the trade-off and let the owner decide.

Architecture: `docs/ARCHITECTURE.md`. Decisions: `docs/adr/`. Status (incl. what's deployed where): `docs/STATUS.md`. Picking up the work / deploying / next backlog: `docs/HANDOFF.md`. Game design (rules, economy, scoring, knobs): `docs/game-design/README.md`.

## Session handoff (do this first and last)
Cloud sessions each get their own `claude/*` branch, and parallel sessions start from the same commit. Without these steps, work splits across branches (this happened on 2026-12-18).
- **Start:** `git fetch origin`, then list branches with work you don't have: `for b in $(git branch -r | grep -v HEAD); do n=$(git rev-list --count HEAD..$b); [ "$n" -gt 0 ] && echo "$n $b"; done`. Merge each one into your branch before new work (`main` is production; it should never be ahead). Resolve migration-number collisions per `docs/HANDOFF.md` §4: keep whichever migration has reached a shared database (staging/production) and regenerate the others after it. Then read `docs/STATUS.md` **after** merging.
- **During:** commit and push often. A session can end at any time (usage limits).
- **End:** make sure `docs/STATUS.md` is current, and that its first line names your branch as the latest (`Latest work: <branch> @ <date>`). Push. Never merge to `main` (that deploys production) unless the owner asks.

## Commands (pnpm workspaces, Node 22)
- `pnpm install`
- `pnpm test` — Vitest in every package
- `TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres pnpm --filter @alg/db --filter web test` — the db and web suites on a real Postgres server through postgres-js (the production driver), one database per test cloned from a migrated template. CI's `postgres` job runs this on `postgres:16`
- `pnpm typecheck` — tsc in every package
- `pnpm dev` — Next.js web app (apps/web); copy `.env.example` to `apps/web/.env.local` if you need to override defaults. Defaults to on-disk PGlite in `apps/web/.data/` (delete it to reset).
- `pnpm --filter web build` — production build
- `pnpm --filter web seed` — dev seed (`apps/web/scripts/seed.ts`): 25 demo players (`password123`), ~10 days of backdated bets, then settles. Stop `pnpm dev` first (PGlite is single-process). Skips demo players that already exist; odds sync and settlement still run.
- `pnpm db:migrate` — apply migrations to `DATABASE_URL_UNPOOLED`/`DATABASE_URL` (Vercel build runs it; see HANDOFF §3)
- `pnpm --filter web e2e` — Playwright: full suite against a seeded temp PGlite + production build (`e2e/serve.mjs`, port `E2E_PORT`, default 3100), plus the unique smoke specs. Uses `/opt/pw-browsers/chromium` when present (never `playwright install` here); CI runs it too. `E2E_BASE_URL=<url>` runs only the staging-safe `e2e/smoke.spec.ts` against a deployed site. The local e2e server runs on a clock fixed at noon New York time (`e2e/fixed-clock.cjs`; `E2E_REAL_CLOCK=1` opts out)
- Cron: `GET /api/cron/tick` (Bearer `CRON_SECRET`) syncs odds and settles bets; pages also tick lazily.

## Conventions
- `packages/core` is pure (no I/O, no deps). Domain contract lives in `packages/core/src/types.ts`.
- Coins are integers; payouts round down. Wallet balance changes only via ledger entries, inside a DB transaction.
- Tests use PGlite (in-process Postgres) by default; no external services needed. Get a test database with `createTestDb()` (`@alg/db/testing`), never `createDb()` directly, so the same test also runs on real Postgres when `TEST_DATABASE_URL` is set. PGlite accepts some things postgres-js rejects (audit PG-01: a JS `Date` inside a raw `sql` template; use typed operators or `.toISOString()::timestamptz`).

## Game design docs
Any change to game rules, the economy, scoring/ranking, or a tunable value (constants, thresholds, limits, rate limits, simulated-odds parameters) must update `docs/game-design/` in the same change: the relevant topic doc, the knob registry `docs/game-design/tuning.md` (add or edit the row, including its code location), and a dated entry in `docs/game-design/CHANGELOG.md`. If code and an ADR disagree, record it under "Discrepancies found" in `tuning.md`.
