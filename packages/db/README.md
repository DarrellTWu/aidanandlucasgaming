# @alg/db

Drizzle ORM schema, migrations and repositories. Runs on PGlite (tests/local) or Postgres (production, postgres-js).

## Schema overview (`src/schema.ts`)

- Better Auth core tables: `user` (+ `display_name` unique, `age_attested_at`), `session`, `account`, `verification`.
- `wallets` (one per user+season `'YYYY-MM'`, `CHECK balance >= 0`) and append-only `ledger_entries`
  (`season_grant | bet_stake | bet_payout | bet_refund | daily_topup`, signed amounts). Balance must equal the ledger sum.
- `events` -> `markets` (unique per event+type) -> `selections` (American odds, nullable line).
- `bets` and `bet_legs` (legs snapshot odds/line and `implied_prob_no_vig` at placement).

## Usage

```ts
const db = createDb(process.env.DATABASE_URL); // undefined / pglite:memory / pglite:./data / postgres://...
await migrate(db);
```

## Migrations

Edit `src/schema.ts`, then `pnpm --filter @alg/db db:generate` and commit the new SQL in `drizzle/`.
`migrate(db)` applies them for either driver, in one transaction behind `pg_advisory_xact_lock`, so concurrent
callers apply each migration once (also through a transaction-mode pooler). Deploy step: `pnpm db:migrate`
(`scripts/migrate.ts`; URL from `MIGRATIONS_DATABASE_URL`, `DATABASE_URL_UNPOOLED` or `DATABASE_URL`).

## Postgres client

`createDb(url)` reads `DB_POOL_MAX` (default 5) and `DB_PREPARE`. Prepared statements are off by default
for pooled URLs (`-pooler` host or port 6432). `closeDb(db)` ends the connections (scripts).

## Multi-instance jobs

`job_leases` (`repo/jobs.ts`): `tryAcquireJobLease` / `releaseJobLease` let one instance run a background job
at a time (used by the web app's `tick`), and the row also records the last odds sync.

## Tests

`pnpm --filter @alg/db test` (in-memory PGlite, migrations applied per test).
