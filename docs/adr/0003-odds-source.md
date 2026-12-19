# ADR 0003 — Odds source

**Decision (MVP):** All odds flow through an `OddsProvider` interface. We ship a deterministic **SimulatedOddsProvider** that generates realistic fictional fixtures, prices them (with vig), and later produces results. This makes the product fully playable and testable now.

**Next:** add a real provider (candidate: The Odds API — cheap, broad coverage; results via its scores endpoint) behind the same interface once the owner approves the spend/licence and provides an API key. Licensing for public redistribution of odds must be checked before launch.

**Why not in-house market-making or P2P now:** both are bigger product bets; revisit with prediction-market expansion.

## Addendum 2026-12-19: the seed is the result (audit D-01, D-02, O-09)

**Context.** The simulated provider is deterministic: every fixture, price and result is a pure function of `ODDS_SEED` and the event id. So for anyone holding the seed, every result exists before kickoff. The default seed was `"alpha"`, which was also in `.env.example` and on staging, so anyone with the code could compute future scores. Separately, the live score was derived from the final score, which leaked the result to every player in play.

**Decided now (implemented).**
- Games are generated forward, step by step; the live score at time t uses only the steps played so far, and the live model prices the rest from the same process and the same clock. The in-play leak is gone (calibration test in CI).
- The seed is a **secret**. Production (`NODE_ENV=production` or `VERCEL_ENV=production`) refuses to start unless `ODDS_SEED` is set, not a known public value and at least 32 characters (`apps/web/src/server/odds-seed.ts`). Previews count as production and need their own seed.
- Ids carry a 6-hex fingerprint of the seed. A rotation never re-grades an old id against a new matchup: open exposure on unplayed games is voided with refunds; games already final settle from the stored result.

**Judgement call: accept the secret-seed model for now.** With a deterministic seed, results exist before kickoff for whoever holds it: the operator, anyone with production env access (Vercel project members), and anyone who obtains a leaked env dump or log. Options:

| Option | Cheating risk | Cost | Other effects |
|---|---|---|---|
| **A. Secret seed (chosen for now)** | Insider or leak knows every result. Mitigated by: secret of 32+ characters, production-only env var, rotation path that voids open exposure | Done | Reproducible: a result can be recomputed from (seed, id) for audits and tests; no extra storage |
| B. Randomness drawn at kickoff (CSPRNG), stored in the DB | Nobody, the operator included, knows a result before kickoff. A DB read during a game reveals the rest of that game only if the full path is drawn at kickoff (draw per step instead to close that too) | New table for per-event draws, settlement and live pricing read it, migration, tests rewritten from seeded determinism to stored state; about 1-2 days | Not reproducible from code alone; backups must include the draws |
| C. HMAC(server secret, event id) for outcomes only, seed only for public schedule/lines | Same as A for insiders; candidate seeds can no longer be tested against the public board offline (audit D-02's brute-force note) | Small | Two secrets to manage |

We accept A because this is play money with a placeholder prize, the operator is the only insider, and the leak paths are closed. **Revisit and move to B before any prize with real value is paid out** (`SEASON_PRIZE`), or if more people gain production env access. B is not implemented here: it needs the owner's go-ahead.

**Owner decision (2026-12-19):** keep the secret seed (A) for now. Moving outcomes off the seed (B: drawn at kickoff and stored) is a **launch requirement** for competitive integrity: it must be done before production launch, not only before a prize is paid. Tracked in `docs/STATUS.md` (Known gaps) and `docs/audit/FIX-PLAN.md`.
