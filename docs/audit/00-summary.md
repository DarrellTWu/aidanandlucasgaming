# 00 — Audit summary (living document)

_Last updated: 2026-12-18. Updated as each area's report lands. Detail is in the numbered files._

## Baseline health (measured at `028aab6`)
| Check | Result |
|---|---|
| `pnpm install --frozen-lockfile` | OK |
| `pnpm typecheck` | OK |
| `pnpm test` | **669 passed**, 5 skipped (core 282, odds 50, db 140 in 93 s, web 197 in 132 s) |
| `pnpm --filter web lint` | 0 errors, 2 unused-variable warnings (`lib/progress-data.ts:5`, `server/bet-services.test.ts:55`) |
| `pnpm audit --prod` | 1 moderate: esbuild ≤0.24.2 via `better-auth > drizzle-kit > @esbuild-kit/*` (dev-server only; low real risk, but `drizzle-kit` should not be a runtime dependency path) |

## Scorecard (provisional)
| Area | Grade | One-line reason |
|---|---|---|
| Package architecture | **B+** | Pure `core`, ledgers, provider seam; app layer lacks a use-case boundary (A-03) |
| Runtime architecture | **C** | Background work runs inside page renders, several times per request, with writes (A-01, A-02); no error/loading boundaries (W-03) |
| Schema & migrations | B | Clean migrations; missing indexes, append-only by convention only, no drift check (T-01, T-06, T-07) |
| Tests | B | Large real-Postgres suite and e2e in CI; no coverage, untested actions/auth, slow db suite (T-15, T-14) |
| Tooling & CI | C+ | Lint only in web, no formatter, TS 6/7 split, one serial CI job (T-02, T-03, T-17) |
| Docs | B− | Unusually thorough, but drifting and sprawling (T-19) |
| Ledger & concurrency | **B+** | Every balance change has its ledger entry in-transaction; settle-once holds. Gaps: health limits checked outside the tx (L-07), futures pay into ended seasons (L-06), no DB constraint for one-payout/append-only (L-10), concurrency tests can't see missing row locks on single-connection PGlite (L-12) |
| Security | _pending_ | |
| Domain logic | **C** | `core` is genuinely pure and DST-safe, but the simulated odds leak results (D-01, D-02) and Close bet / SGP pricing is exploitable or punitive (D-04, D-05); no property tests (D-14) |
| Web app | **C+** | Good server/client hygiene and zod validation; no error boundaries, god module `data.ts`, N+1s, non-atomic round robins (W-03, W-07, W-06, W-08) |

## Cross-references (same issue found by two auditors)
- D-01 = L-01 (live score leaks the final score). D-04 = L-02 (Close bet 1% floor). D-07 ≈ L-03 (price caps). D-03 = L-05 (float rounding 1 coin short). T-13 = W-12 (seed has no production guard). A-01 = W-01/W-02 (tick in render). A-05 ≈ W-06 (full leaderboard for one rank). T-06 ≈ L-11 context (settler loads all open bets).
- Independent rediscovery raises confidence in these findings.

## Top findings so far (most important first)
0. **D-01** (Critical, verified by lead): live scores are the final score scaled by a path fraction (`packages/odds/src/simulated.ts:338-345`), so a game in progress reveals its result. The auditor's simulation: live totals return +27–31% (NBA) and +64–76% (NFL). Close bet on the same signal recovers +15 to +66 per 100 staked. This undermines the competitive boards and season prize. → [04](04-domain-logic.md)
0. **D-02** (Critical, verified by lead): every result is a pure function of `ODDS_SEED`, which is `alpha` in `.env.example:23` and on staging (`docs/HANDOFF.md:49`). Anyone with the code can compute every future score. A private, long, random seed is necessary but not sufficient (see the D-02 note on brute-forcing short seeds against public matchups). → [04](04-domain-logic.md)
0. **L-03 / D-07** (High; ledger auditor rated Critical): the live moneyline price cap (0.98) makes heavy favourites near-riskless: 141/141 won at +3% each. Bounded edge, but repeatable and free. → [02](02-ledger-and-concurrency.md)
0. **L-04** (High): pregame price drift makes some favourites +EV, and Close bet turns that into a riskless +3–8% arbitrage. → [02](02-ledger-and-concurrency.md)
0. **D-04 / L-02** (High; ledger auditor rated Critical): Close bet floors a dying leg at 1% and stays open after live markets suspend; a dead 10-leg 1,000-coin parlay closes for 9,728. → [04](04-domain-logic.md)
1. **A-01 / W-01 / W-02** (Medium now, High before launch): the tick runs inside page renders and actions (measured: 2 ticks per Board render, 40 ticks for 20 concurrent requests, each writing). Disabling it did not change latency at seed scale, so the cost is DB write load and growth, not today's speed. → [01-architecture.md](01-architecture.md)
2. **T-01** (Medium): no CI check that `schema.ts` and migrations agree. → [06](06-data-tooling-tests.md)
3. **T-07** (Medium): ledger is append-only only by convention; wallet cascade can erase history. → [06](06-data-tooling-tests.md)
4. **T-13** (Medium): seed script has no production guard (creates `password123` users). → [06](06-data-tooling-tests.md)
5. **A-03** (Medium): no single application-service layer; rules live in `db/repo`, `server/`, `lib/` and actions. → [01](01-architecture.md)
6. **W-03** (High): no `error.tsx` / `global-error.tsx` / `loading.tsx` anywhere; a thrown action or render error shows the framework default. → [05](05-web-app.md)
7. **W-08** (Medium): a round robin is placed as one action call per parlay size from a client loop (`components/bet-slip.tsx:161`), so a mid-loop failure or closed tab leaves it half-placed. → [05](05-web-app.md)
7a. **L-07** (Medium, verified by lead): daily bet limit and break are checked with a count-then-insert outside the placement transaction (`server/services.ts:354`), so parallel requests can exceed a self-set limit. → [02](02-ledger-and-concurrency.md)
7b. **L-06** (Medium): futures settle into a season wallet that has already ended, changing past standings. → [02](02-ledger-and-concurrency.md)
8. **W-11** (Medium): the DB silently falls back to on-disk PGlite when `DATABASE_URL` is missing, even in production (`server/db.ts:18`). → [05](05-web-app.md)
