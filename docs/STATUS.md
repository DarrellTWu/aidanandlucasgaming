# Status & owner decisions needed

_Last updated: 2026-12-16 by the project-lead agent._

## Where we are
- Phase 0: stack chosen (ADR 0001), MVP bankroll/ranking model chosen (ADR 0002), odds strategy chosen (ADR 0003).
- Phase 1 (MVP) under construction: `packages/core`, `packages/db`, `packages/odds`, `apps/web`.

## Needs the owner (blocking launch, not blocking development)
Everything below has a local stand-in so development continues without it.

1. **Hosted database** — Postgres for a deployed environment. Recommendation: Neon (free tier fine to start). Needs: an account and a `DATABASE_URL`. Local dev/tests use PGlite (in-process), so nothing is blocked today.
2. **Hosting** — Recommendation: Vercel (Next.js native, cron jobs for odds sync/settlement). Needs: account + linking this GitHub repo.
3. **Real odds data** — Recommendation: The Odds API (~$30–$120/mo tiers). Needs: approval of spend, API key, and a licensing check for showing odds publicly. Until then we use a deterministic simulated league with fictional teams.
4. **Email** (password reset / magic links) — Recommendation: Resend. Needs: account + verified domain. MVP uses email+password without verification.
5. **Legal** — contest/sweepstakes law for prizes, age gating, terms. Not needed until prizes or public launch.
6. **Review ADR 0002** — the bankroll/ranking model is the core game design; please sanity-check it.

## Sandbox notes
- This cloud environment can reach npm/GitHub but not arbitrary hosts. A real odds provider host (e.g. api.the-odds-api.com) would need to be added to the environment's network allowlist.
