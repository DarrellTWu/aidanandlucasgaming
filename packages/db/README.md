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
`migrate(db)` applies them for either driver.

## Tests

`pnpm --filter @alg/db test` (in-memory PGlite, migrations applied per test).
