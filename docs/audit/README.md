# Code audit (started 2026-12-18)

An independent audit of the project's adherence to software-development best practice, at two levels: overall architecture, and individual modules. Audited at `claude/kind-curie-upyntl` @ `028aab6` (fast-forwarded onto `claude/modest-franklin-7uukdj`).

Findings are logged as they are found, one file per area. Each finding has an ID, a severity, evidence (`path:line`), why it matters and a suggested fix.

Severity scale:
- **Critical**: loses/creates coins incorrectly, breaks a binding guardrail, or is exploitable by a normal user.
- **High**: real bug or security weakness likely to bite in the beta, or a design flaw that will get expensive to fix later.
- **Medium**: correctness edge case, maintainability or performance problem worth scheduling.
- **Low**: polish, consistency, docs drift.

| File | Area |
|---|---|
| [00-summary.md](00-summary.md) | Scorecard and top findings across all areas (updated as the audit progresses) |
| [FIX-PLAN.md](FIX-PLAN.md) | Ordered fix tasks with dependencies and owner actions |
| [01-architecture.md](01-architecture.md) | High-level architecture, layering, boundaries, module size |
| [02-ledger-and-concurrency.md](02-ledger-and-concurrency.md) | Coins, ledger, settlement, transactions, races, idempotency |
| [03-security.md](03-security.md) | Auth, authorization, server actions, beta gate, admin, cron, rate limits, push, input validation |
| [04-domain-logic.md](04-domain-logic.md) | `packages/core` correctness: odds math, grading, slips, contests, pools, progression |
| [05-web-app.md](05-web-app.md) | Next.js usage, data loading, performance, error handling, UI code quality, accessibility |
| [06-data-tooling-tests.md](06-data-tooling-tests.md) | Schema, migrations, indexes, tests, CI, dependencies, docs accuracy |

## Owner policy on multiple accounts (2026-12-18)
Running several accounts is acceptable, for example a fan paying for more than one. It must not compromise competitive integrity. More accounts may mean entering more competitions, but each individual account's chance of winning a tournament or leaderboard must stay level against any other single account. The abuse that matters is collusion: accounts controlled by one person, or by friends, working together against single-account players. Findings in 10-abuse-and-farming.md are judged against this.
