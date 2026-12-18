# 08 — Behaviour on real Postgres (lead auditor, second pass)

Every automated test in the repo runs on PGlite, an in-process, **single-connection** Postgres. Production (Vercel + Neon) uses `postgres-js` with a connection pool (`packages/db/src/client.ts:67-82`, `DB_POOL_MAX` default 5). Two classes of bug are invisible to the current suite:
1. **Driver differences:** PGlite and postgres-js serialize parameters differently.
2. **Real concurrency:** on a single connection, statements from "parallel" requests are serialized, so missing locks and check-then-act races cannot show up (L-12).

Method: Postgres 16.15 locally (port 54329). I wrote a scratch race test (`race.audit.test.ts`, not committed) that calls the project's real service functions (`placeBetForUser`, `settleOpenBets`, `getWalletForDay`, `reserveBetaUse`) through `createDb("postgres://…")` with a 20-connection pool. I then reran the full db and web suites with every `createDb()` / `createDb("pglite:memory")` call redirected to a fresh real-Postgres database (scratch patch in a separate worktree).

## Findings

### PG-01 — Beta-code redemption throws on real Postgres; the beta gate cannot admit anyone by code in production
- **Severity:** High (blocks the planned private-beta launch; nothing is broken today because `BETA_GATE` is off)
- **Fixed 2026-12-18** (`claude/awesome-heisenberg-x3ikxd`): the condition now uses `or(isNull(betaCodes.expiresAt), gt(betaCodes.expiresAt, now))`. Verified on Postgres 16 through postgres-js with `DB_PREPARE=1` and `0`: 20 parallel `reserveBetaUse` calls on a 1-use code give exactly 1 `ok: true` and 19 `exhausted`; expired codes report `expired`. `beta.test.ts` and `beta-access.test.ts` pass on Postgres 16 (13/13 each). No other raw `sql` template in `packages/db/src` or `apps/web/src` interpolates a `Date` (the rest already use `.toISOString()::timestamptz`). PG-03 is fixed too (below).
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
- **Status:** Confirmed (PG-01 is the proof). **Fixed 2026-12-18** (`claude/awesome-heisenberg-x3ikxd`): CI job `postgres` runs the db and web suites on a `postgres:16` service with `TEST_DATABASE_URL`. Tests get databases from `createTestDb()` (`packages/db/src/testing.ts`): PGlite by default, or on real Postgres a fresh database per test cloned from a migrated template (named by a hash of the migrations, built once under an advisory lock), dropped after the test. `jobs.test.ts` now reads both result shapes. Checked: with the PG-01 bug put back, the Postgres run fails 9 beta tests with the production error while PGlite passes all 13. The e2e suites still use PGlite.
- **Evidence:** `.github/workflows/ci.yml` has no Postgres service; `createDb()` with no URL means PGlite in every test; e2e also uses PGlite (`apps/web/e2e/serve.mjs`).
- **Suggested fix:** Add a `services: postgres:16` job that runs the db and web suites with a `TEST_DATABASE_URL`, creating a fresh database per test file (template database for speed). Keep PGlite for fast local runs.

## Full suites on real Postgres
| Suite | PGlite (CI today) | Postgres 16 via postgres-js |
|---|---|---|
| `packages/db` | 140/140 pass, **93 s** | 130/140 pass, **17 s** |
| `apps/web` | 197/197 pass (5 skipped), 132 s | 191/197 pass (5 skipped) |

All 16 failures were triaged:
- **15 are PG-01.** Every test in `packages/db/src/beta.test.ts` and the gate-on tests in `apps/web/src/server/beta-access.test.ts` fail with the same `Received an instance of Date` error. There is no second product bug.
- **1 is a test-only driver assumption.** `packages/db/src/jobs.test.ts:44-45` reads `fresh.execute(...).rows[0]`, which is PGlite's result shape; postgres-js returns an array. Use `db.execute` through a helper that normalizes both, or query via Drizzle's builder.

Everything else (ledger, settlement, contests, pools, brackets, leagues, social, progression, notifications, push, health, leaderboards) behaves identically on real Postgres. That is a strong result for a codebase only ever tested on PGlite.

### PG-04 — The db suite is 5× faster on real Postgres than on PGlite
- **Addressed with PG-03:** locally on Postgres 16 the db suite takes ~12 s and the web suite ~34 s with template cloning. PGlite remains the local default.
- **Severity:** Low (developer experience)
- **Evidence:** 17 s vs 93 s for the same 140 tests. T-14 attributes the PGlite time to re-migrating an in-process database per test.
- **Suggested fix:** Combine with PG-03: run CI on a Postgres service using a migrated template database (`CREATE DATABASE … TEMPLATE`), which is faster and catches PG-01-class bugs. Keep PGlite as the zero-setup default for local runs.

## Checks that passed (good news)
| Invariant | Test | Result |
|---|---|---|
| Wallet cannot be overspent by parallel bets | 12 parallel bets, only 3 fit the balance | **Exactly 3 placed**; balance ≥ 0; ledger sum = balance |
| Daily top-up is not double-granted | 10 parallel `getWalletForDay` for a day 3 days later | 0 errors, granted 28,000 (25,000 + 3 × 1,000), 3 ledger rows, integrity OK |
| Each bet settles once | 5 concurrent `settleOpenBets` runs over 6 bets | per-run counts `[6,0,0,0,0]`, one payout row per winning bet, integrity OK |
| Beta-code `max_uses` atomicity | 20 parallel claims on a 1-use code | **Exactly 1 claimed**, 19 `exhausted` (after the PG-01 fix, both prepare modes). Before the fix it crashed (PG-01). |

These confirm the ledger auditor's conclusion (02) that the coin ledger and settle-once logic hold under real concurrency.
