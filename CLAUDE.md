# CLAUDE.md

Play-money sportsbook; the mission is to maximize engagement. Read `README.md` and `docs/PRINCIPLES.md` first. The three hard rules there are the core ethic and are binding: no real money, no cash-out, no pay-to-win. The owner sets the balance between engagement tactics and player wellbeing case by case; don't pre-reject tactics on wellbeing grounds — present the trade-off and let the owner decide.

Architecture: `docs/ARCHITECTURE.md`. Decisions: `docs/adr/`. Status (incl. what's deployed where): `docs/STATUS.md`. Picking up the work / deploying / next backlog: `docs/HANDOFF.md`. Game design (rules, economy, scoring, knobs): `docs/game-design/README.md`.

## Commands (pnpm workspaces, Node 22)
- `pnpm install`
- `pnpm test` — Vitest in every package
- `pnpm typecheck` — tsc in every package
- `pnpm dev` — Next.js web app (apps/web); copy `.env.example` to `apps/web/.env.local` if you need to override defaults. Defaults to on-disk PGlite in `apps/web/.data/` (delete it to reset).
- `pnpm --filter web build` — production build
- `pnpm --filter web seed` — dev seed (`apps/web/scripts/seed.ts`): 25 demo players (`password123`), ~10 days of backdated bets, then settles. Stop `pnpm dev` first (PGlite is single-process). Skips demo players that already exist; odds sync and settlement still run.
- `pnpm db:migrate` — apply migrations to `DATABASE_URL_UNPOOLED`/`DATABASE_URL` (Vercel build runs it; see HANDOFF §3)
- `pnpm --filter web e2e` — Playwright: full suite against a seeded temp PGlite + production build (`e2e/serve.mjs`, port `E2E_PORT`, default 3100), plus the unique smoke specs. Uses `/opt/pw-browsers/chromium` when present (never `playwright install` here); CI runs it too. `E2E_BASE_URL=<url>` runs only the staging-safe `e2e/smoke.spec.ts` against a deployed site
- Cron: `GET /api/cron/tick` (Bearer `CRON_SECRET`) syncs odds and settles bets; pages also tick lazily.

## Conventions
- `packages/core` is pure (no I/O, no deps). Domain contract lives in `packages/core/src/types.ts`.
- Coins are integers; payouts round down. Wallet balance changes only via ledger entries, inside a DB transaction.
- Tests use PGlite (in-process Postgres); no external services needed.

## Game design docs
Any change to game rules, the economy, scoring/ranking, or a tunable value (constants, thresholds, limits, rate limits, simulated-odds parameters) must update `docs/game-design/` in the same change: the relevant topic doc, the knob registry `docs/game-design/tuning.md` (add or edit the row, including its code location), and a dated entry in `docs/game-design/CHANGELOG.md`. If code and an ADR disagree, record it under "Discrepancies found" in `tuning.md`.
