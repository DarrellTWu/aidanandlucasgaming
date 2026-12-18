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
| Runtime architecture | **C** | Background work runs inside page renders, several times per request, with writes (A-01, A-02) |
| Schema & migrations | B | Clean migrations; missing indexes, append-only by convention only, no drift check (T-01, T-06, T-07) |
| Tests | B | Large real-Postgres suite and e2e in CI; no coverage, untested actions/auth, slow db suite (T-15, T-14) |
| Tooling & CI | C+ | Lint only in web, no formatter, TS 6/7 split, one serial CI job (T-02, T-03, T-17) |
| Docs | B− | Unusually thorough, but drifting and sprawling (T-19) |
| Ledger & concurrency | _pending_ | |
| Security | _pending_ | |
| Domain logic | _pending_ | |
| Web app | _pending_ | |

## Top findings so far (most important first)
1. **A-01** (High): the tick runs synchronously inside page renders and server actions, 2–4× per Board render, writing every time and scanning every open bet in the system. → [01-architecture.md](01-architecture.md)
2. **T-01** (Medium): no CI check that `schema.ts` and migrations agree. → [06](06-data-tooling-tests.md)
3. **T-07** (Medium): ledger is append-only only by convention; wallet cascade can erase history. → [06](06-data-tooling-tests.md)
4. **T-13** (Medium): seed script has no production guard (creates `password123` users). → [06](06-data-tooling-tests.md)
5. **A-03** (Medium): no single application-service layer; rules live in `db/repo`, `server/`, `lib/` and actions. → [01](01-architecture.md)
