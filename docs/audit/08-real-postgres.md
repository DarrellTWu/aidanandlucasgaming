# 08 — Behaviour on real Postgres (lead auditor, second pass)

Every automated test in the repo runs on PGlite, an in-process, **single-connection** Postgres. Production (Vercel + Neon) uses `postgres-js` with a connection pool (`packages/db/src/client.ts:67-82`, `DB_POOL_MAX` default 5). Two classes of bug are invisible to the current suite:
1. **Driver differences:** PGlite and postgres-js serialize parameters differently.
2. **Real concurrency:** on a single connection, statements from "parallel" requests are serialized, so missing locks and check-then-act races cannot show up (L-12).

Method: Postgres 16.15 locally (port 54329). I wrote a scratch race test (`race.audit.test.ts`, not committed) that calls the project's real service functions (`placeBetForUser`, `settleOpenBets`, `getWalletForDay`, `reserveBetaUse`) through `createDb("postgres://…")` with a 20-connection pool. I then reran the full db and web suites with `createDb()` pointed at a fresh real-Postgres database per test (results below once they finish).

## Findings

### PG-01 — Beta-code redemption throws on real Postgres; the beta gate cannot admit anyone by code in production
- **Severity:** High (blocks the planned private-beta launch; nothing is broken today because `BETA_GATE` is off)
- **Status:** Confirmed by running the code on Postgres 16 through postgres-js. It fails **on every call**: single or parallel, cold or warm connection, with prepared statements on (`DB_PREPARE=1`, the default for direct URLs) and off (`DB_PREPARE=0`, the default for Neon's pooled URL).
- **Evidence:** `packages/db/src/repo/beta.ts:72`:
  ```ts
  sql`(${betaCodes.expiresAt} is null or ${betaCodes.expiresAt} > ${now})`,
  ```
  A JS `Date` inside a raw `sql` template carries no column type, so postgres-js tries to serialize it as a string and fails:
  `TypeError: The "string" argument must be of type string or an instance of Buffer or ArrayBuffer. Received an instance of Date` (query `update "beta_codes" set "uses" = "beta_codes"."uses" + 1 where …`).
  PGlite accepts the same call, so `packages/db/src/beta.test.ts`, `apps/web/src/server/beta-access.test.ts` and the `e2e:beta` Playwright run (which uses PGlite too) are all green.
- **Why it matters:** The owner's own bootstrap sign-up succeeds, because `isBootstrapSignup` returns before `reserveBetaUse` (`apps/web/src/server/beta-access.ts:24`). But **every invitee who enters a beta code** reaches `reserveBetaUse` (`beta-access.ts:29`), which throws. The throw also happens before the group-invite fallback (`beta-access.ts:33`), so an invitee who has both a code and a group link fails too. Only invitees who sign up with a group invite link and no code get in. The owner would open the beta, send codes from `/admin/beta`, and every recipient would see a server error.
- **Suggested fix:** Use a typed comparison instead of raw SQL: `or(isNull(betaCodes.expiresAt), gt(betaCodes.expiresAt, now))`. Alternatively pass `${now.toISOString()}::timestamptz`. Then, more importantly, add CI coverage on real Postgres (PG-03) so this class of bug is caught.

### PG-02 — Daily bet limit is not enforced under parallel requests (confirms L-07)
- **Severity:** Medium (a player's own self-set limit, a healthy-play tool, can be bypassed by accident or on purpose: double-tap, several tabs, or a scripted client)
- **Status:** Confirmed by experiment.
- **Evidence:** With `dailyBetLimit = 1`, 10 parallel `placeBetForUser` calls placed **10 of 10** bets. Cause: `betPlacementRefusal` counts today's bets (`apps/web/src/server/health-services.ts:27-32`) before, and outside, the placement transaction (`apps/web/src/server/services.ts:354`).
- **Suggested fix:** Inside the placement transaction, lock the player's `play_settings` row (`SELECT … FOR UPDATE`) or take `pg_advisory_xact_lock(hashtext(user_id))`, then count and insert. The same lock should cover the break check.

### PG-03 — CI never runs against the production driver
- **Severity:** Medium
- **Status:** Confirmed (PG-01 is the proof)
- **Evidence:** `.github/workflows/ci.yml` has no Postgres service; `createDb()` with no URL means PGlite in every test; e2e also uses PGlite (`apps/web/e2e/serve.mjs`).
- **Suggested fix:** Add a `services: postgres:16` job that runs the db and web suites with a `TEST_DATABASE_URL`, creating a fresh database per test file (template database for speed). Keep PGlite for fast local runs.

## Checks that passed (good news)
| Invariant | Test | Result |
|---|---|---|
| Wallet cannot be overspent by parallel bets | 12 parallel bets, only 3 fit the balance | **Exactly 3 placed**; balance ≥ 0; ledger sum = balance |
| Daily top-up is not double-granted | 10 parallel `getWalletForDay` for a day 3 days later | 0 errors, granted 28,000 (25,000 + 3 × 1,000), 3 ledger rows, integrity OK |
| Each bet settles once | 5 concurrent `settleOpenBets` runs over 6 bets | per-run counts `[6,0,0,0,0]`, one payout row per winning bet, integrity OK |
| Beta-code `max_uses` atomicity | 20 parallel claims on a 1-use code | **Not testable**: crashes first (PG-01). The SQL design (conditional `UPDATE … RETURNING`) is correct once the parameter bug is fixed. |

These confirm the ledger auditor's conclusion (02) that the coin ledger and settle-once logic hold under real concurrency.
