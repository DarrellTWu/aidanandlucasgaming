# CLAUDE.md

Play-money sportsbook; the mission is to maximize engagement. Read `README.md` and `docs/PRINCIPLES.md` first. The three hard rules there are the core ethic and are binding: no real money, no cash-out, no pay-to-win. The owner sets the balance between engagement tactics and player wellbeing case by case; don't pre-reject tactics on wellbeing grounds — present the trade-off and let the owner decide.

Architecture: `docs/ARCHITECTURE.md`. Decisions: `docs/adr/`. Status: `docs/STATUS.md`. Picking up the work / deploying / next backlog: `docs/HANDOFF.md`. Game design (rules, economy, scoring, knobs): `docs/game-design/README.md`.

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

## Game design docs
Any change to game rules, the economy, scoring/ranking, or a tunable value (constants, thresholds, limits, rate limits, simulated-odds parameters) must update `docs/game-design/` in the same change: the relevant topic doc, the knob registry `docs/game-design/tuning.md` (add or edit the row, including its code location), and a dated entry in `docs/game-design/CHANGELOG.md`. If code and an ADR disagree, record it under "Discrepancies found" in `tuning.md`.
