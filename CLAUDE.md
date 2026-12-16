# CLAUDE.md

Play-money sportsbook designed as a healthy alternative to real-money sports betting. Read `README.md` and `docs/PRINCIPLES.md` first; the guardrails there are binding (no real money, no cash-out, no pay-to-win, no dark patterns).

Architecture: `docs/ARCHITECTURE.md`. Decisions: `docs/adr/`. Status/next steps: `docs/STATUS.md`.

## Commands (pnpm workspaces, Node 22)
- `pnpm install`
- `pnpm test` — Vitest in every package
- `pnpm typecheck` — tsc in every package
- `pnpm dev` — Next.js web app (apps/web); copy `.env.example` to `apps/web/.env.local` if you need to override defaults. Defaults to on-disk PGlite in `apps/web/.data/` (delete it to reset).
- `pnpm --filter web build` — production build
- `pnpm --filter web seed` — dev seed (`apps/web/scripts/seed.ts`): 25 demo players (`password123`), ~10 days of backdated bets, then settles. Stop `pnpm dev` first (PGlite is single-process). Skips demo players that already exist; odds sync and settlement still run.
- Cron: `GET /api/cron/tick` (Bearer `CRON_SECRET`) syncs odds and settles bets; pages also tick lazily.

## Conventions
- `packages/core` is pure (no I/O, no deps). Domain contract lives in `packages/core/src/types.ts`.
- Coins are integers; payouts round down. Wallet balance changes only via ledger entries, inside a DB transaction.
- Tests use PGlite (in-process Postgres); no external services needed.
