# ADR 0001 — Stack

**Decision:** TypeScript monorepo (pnpm workspaces): Next.js App Router web app, Postgres via Drizzle, PGlite for tests/local dev, Better Auth, Vitest. Proposed hosting: Vercel + Neon.

**Why:** Matches the roadmap suggestion, minimises moving parts, and lets the whole thing run locally and in CI with no external services. Real Postgres semantics (transactions, CHECK constraints) protect the ledger.

**Revisit when:** live betting needs push updates (add SSE/websocket service), or traffic outgrows serverless.
