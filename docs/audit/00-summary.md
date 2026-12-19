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


## Verdict

For a codebase written mostly by mid-tier models at speed, the **foundations are better than typical**: a genuinely pure domain package, append-only ledgers with every balance change in a transaction, settle-once guarantees, idempotency keys on derived data, injected clocks, real-Postgres tests (669 passing), e2e in CI, ADRs and a tunables registry. The coin ledger itself held up under two independent audits.

The serious problems sit **above** the foundations, and they share a cause: features were added faster than the invariants around them were checked.
1. **The game is beatable.** The simulated odds provider leaks results, and several pricing rules (Close bet, price caps, SGP) are exploitable or punitive. For a competitive game with a season prize this is the top issue: it is invisible in tests and visible to the first curious player.
2. **Trust boundaries have holes** around identity: unverified email grants admin, and Better Auth's `update-user` endpoint bypasses display-name and 18+ validation.
3. **Runtime shape:** background work runs inside page renders, there are no error boundaries, and there is no observability. That is fine for a private beta and needs fixing before a public launch.
4. **Engineering hygiene** (lint coverage, schema-drift check, coverage, env validation) is uneven but cheap to fix.

## Scorecard
| Area | Grade | One-line reason | Detail |
|---|---|---|---|
| Package architecture | **B+** | Pure `core`, ledgers, provider seam; app layer lacks a use-case boundary (A-03) | [01](01-architecture.md) |
| Runtime architecture | **C** | Tick inside renders (measured 2×/Board render); no error/loading boundaries; no observability | [01](01-architecture.md), [05](05-web-app.md) |
| Ledger & concurrency | **B+** | Ledger sound and settle-once holds; health limits checked outside tx; futures pay into ended seasons | [02](02-ledger-and-concurrency.md) |
| Game integrity (pricing / simulation) | **D** | Live scores and the seed leak results; live over is +16% blind (P-01); Close bet gives riskless edges; holds range from +5% (player edge) to −97% across markets | [04](04-domain-logic.md), [02](02-ledger-and-concurrency.md) |
| Security | **C+** | No IDOR or hidden-pick leaks, timing-safe cron, good beta-gate atomicity; but admin by unverified email and an unvalidated `update-user` | [03](03-security.md) |
| Domain code quality | **B** | Pure, DST-safe, readable; duplication and example-only tests | [04](04-domain-logic.md) |
| Web app | **C+** | Good server/client hygiene and zod validation; god module, N+1s, non-atomic round robins | [05](05-web-app.md) |
| Schema & migrations | **B** | Clean migrations; missing indexes, append-only by convention, no drift check | [06](06-data-tooling-tests.md) |
| Tests | **B** | Large real-Postgres suite plus e2e; no coverage, no property tests, untested actions/auth | [06](06-data-tooling-tests.md), [04](04-domain-logic.md) |
| Tooling & CI | **C+** | Lint only in web, no formatter, TS 6/7 split, one serial CI job | [06](06-data-tooling-tests.md) |
| Accessibility | **B−** | Clean automated scans and good basics; keyboard betting flow and zoom/reflow are the gaps | [09](09-accessibility.md) |
| Competitive integrity (multi-account) | **C** | No coin transfers between accounts and profit is net of grants; but duel forfeits feed rating, cross-alt hedging in tournaments and pools, and a luck-dominated prize board | [10](10-abuse-and-farming.md) |
| Guardrails & privacy | **B−** | Hard rules hold (no coin/XP path to real value, no payments); but an advertised real prize has no official rules, there are no privacy/terms pages, no account deletion, and a break isn't honoured in brackets/leagues | [11](11-guardrails-and-privacy.md) |
| Operations readiness | **C−** | Good build-time migrations and tick lease; but migrations skip out-of-order files, no rollback, undocumented backups, no health check or alerting, and seed rotation corrupts open bets | [12](12-operations.md) |
| Docs | **B−** | Unusually thorough; drifting and sprawling | [06](06-data-tooling-tests.md) |
| Behaviour on real Postgres | **B−** | Overspend, top-up and settle-once all hold on Postgres 16; but beta-code redemption crashes (PG-01) and the daily limit is bypassable (PG-02); CI never used the prod driver (PG-03). PG-01 and PG-03 fixed 2026-12-18 | [08](08-real-postgres.md) |
| Pricing calibration (EV per market) | see above | Per-market EV table with CIs, target holds and a proposed CI test | [07](07-pricing-calibration.md) |

## Ranked findings (fix in this order)
Verified = the lead auditor re-checked it independently in code (or by measurement).

### Fix before inviting beta players
| # | ID(s) | Sev | Finding | Verified |
|---|---|---|---|---|
| 1 | D-02 = S-01 | Critical | Every result is a pure function of `ODDS_SEED`, which is `alpha` (the default) in `.env.example` and on staging. Anyone with the code can compute future scores; a short custom seed can be brute-forced against the public board. Fix: long random secret seed now. Longer term, results must not be derivable before kickoff (commit-reveal or server-side randomness drawn at game time). | Yes |
| 2 | D-01 = L-01 | Critical | Live score = final score × path fraction (`packages/odds/src/simulated.ts:338-345`), so a live game reveals its result: +27–76% ROI on live totals, and Close bet harvests the same signal. Fix: simulate the game forward in time (score at t independent of the future), or draw the remainder at run time. | Yes |
| 2a | **P-01** | Critical | Live score lags the clock by up to one step (`simulated.ts:342` floors to the last step) while pricing uses the true remaining time, so **always betting the live over** returns +16.3% (NBA) / +2.3% (NFL) with no skill. Same root cause as D-01: fix the live model, not the symptom. | Yes (code) |
| 3 | D-04 = L-02 | High | Close bet floors dying legs at 1% and stays open after live markets suspend: a dead 1,000-coin 10-leg parlay closes for 9,728. | — |
| 4 | L-03 ≈ D-07, L-04 | High | Price caps (live ML clamp 0.98, 90% pregame cap) and pregame drift give riskless +3–8% edges, compounding with Close bet. | — |
| 5 | S-02 | High | `/admin/beta` is granted to any session whose email is in `ADMIN_EMAILS`, but emails are never verified. If the owner has not registered that address yet (and the gate is off, the default), anyone can, and gets beta codes plus the waitlist. Fix: register the owner first; check against a user-ID allowlist or require verified email for admin. | Yes |
| 6 | S-03 | High | `POST /api/auth/update-user` accepts `displayName` and `ageAttestedAt`; validation exists only in the `user.create` hook (`apps/web/src/server/auth.ts:91-100`). Users can impersonate (homoglyphs, RTL, case collisions) or clear their 18+ attestation. Fix: `input: false` on those fields or an `update.before` hook with the same rules. | Yes |
| 6a | **PG-01** | High | **Beta-code sign-up throws on real Postgres** (`packages/db/src/repo/beta.ts:72`: a `Date` in a raw `sql` template fails in postgres-js; PGlite accepts it, so all tests and e2e pass). The owner's bootstrap works, but every invitee who enters a code gets a server error. **Fixed 2026-12-18** with `or(isNull(expiresAt), gt(expiresAt, now))`, verified on Postgres 16. | Yes (ran on Postgres 16) |
| 6b | **PG-02 = L-07** | Medium | Daily bet limit 1: **10 of 10** parallel bets placed on real Postgres. | Yes (experiment) |
| 7 | T-13 = W-12 = S-08 | Medium | The seed has no production guard and creates `password123` accounts plus a beta code `BETA-DEV1`. | Yes |
| 8 | W-11 | Medium | Missing `DATABASE_URL` silently falls back to on-disk PGlite, even in production (`server/db.ts:18`). | Yes |

### Fix before a public launch
| # | ID(s) | Sev | Finding |
|---|---|---|---|
| 9 | A-01 = W-01/W-02 = S-07 | Medium→High | Tick runs inside page renders and OG requests; measured 2 ticks per Board render and 40 ticks for 20 concurrent requests, each writing. Not a latency problem at seed scale; a write-load, cost and failure-isolation problem at scale. |
| 10 | W-03, W-13 | High/Low | No `error.tsx` / `global-error.tsx` / `loading.tsx`; no error tracking or instrumentation. |
| 11 | S-04, S-05 | Medium | Rate limits fail open to per-process memory; no per-account sign-in limit; push sends to any user-supplied https URL (blind SSRF) with no subscription cap. |
| 13 | L-06 | Medium | Futures settle into an ended season's wallet, changing past standings. |
| 14 | W-08 | Medium | Round robins are placed as several client-driven action calls (`components/bet-slip.tsx:161`) and can end up half-placed. |
| 15 | P-02–P-05, P-07, D-08 | Medium | Calibration (105k simulated games): naive live ML holds 20–45%; teaser table fits only NFL totals (NFL spreads −17–41%, NBA totals −20–36%); prop-heavy SGPs hold 18–48% (2-leg score SGPs are fine, narrowing D-05); futures hold 27% vs 20% configured and sell eliminated teams at +9900; NBA big underdogs +5.3% to anyone. League standings ignore uneven bye weeks (D-08). |
| 16 | L-13 | Low/Med | Nothing voids bets on games that never resolve, so contests, brackets and leagues can stall. |

### Competitive integrity under the owner's multi-account policy (third pass, [10](10-abuse-and-farming.md))
Policy: several accounts are fine; colluding accounts must not raise any single account's win chance against a single-account player.
| # | ID | Sev | Finding | Verified |
|---|---|---|---|---|
| C1 | **F-02** | High | **Duel forfeits feed rating.** A side with no bets loses (`packages/core/src/contests.ts:120`) and Elo is zero-sum (`contests.ts:126-130`), so a main can farm rating from alts that accept and never bet. Diamond takes about 34 fed wins (about a day). Rating sets bracket seeds and byes, so fed rating is a real edge over single-account players. This **violates the policy**. Fix: duels where a side never bets don't change rating (void instead of forfeit), cap rating gain from repeated opponents, and give no rating change for duels between accounts linked by collusion signals. | Yes (code) |
| C2 | F-03 | Medium (High once prizes exist) | Opposite-side hedging across alts inside one tournament or pool guarantees a top finish (16 alts guarantee a score of about 13,300). **Violates the policy.** Fix: per-person entry caps in prize competitions, plus detection of correlated opposite-side entries. | — |
| C3 | F-04 | Medium | Alts can deliberately lose in group brackets and leagues; four accounts are enough to earn finish XP. Violates the policy where finishes carry ranking or XP-board weight. | — |
| C4 | F-01, F-06 | Critical as game design | The prize board ranks raw profit with no cap on how much one bet can count. 400 ten-leg 100-coin parlays give a skill-free account a 32% chance to beat the honest #1 (about 11,300 profit). **Strictly, this is level per account**, so it doesn't break the policy as written. But the prize then rewards luck over skill, and a person's chance rises with the number of accounts (2 for 50%, 6 for 90%). Fix: cap how much one bet can count toward the board (e.g. 5,000), rank by a consistency-weighted metric, and make prize eligibility one account per person with an identity check at prize time. | — (model) |
| C5 | F-05, F-07, F-08 | Low | XP uncapped via alts (affects the XP board); no per-recipient challenge cap and no block or mute; the daily bet limit can be removed instantly. | — |

### Accessibility (third pass, [09](09-accessibility.md))
68 axe scans (17 routes × signed out/in × desktop/mobile) are nearly clean: yellow-on-purple text at 4.16:1 (needs 4.5:1) and broken list markup in shared picks. Reduced motion, focus outlines, touch targets and token contrast are mostly solid. The problems are in flows axe can't see:
| # | ID | Sev | Finding | Verified |
|---|---|---|---|---|
| X1 | **X-01** | High | Keyboard betting is impractical on desktop: after picking odds the stake field is ~245 Tab presses away, past all 204 odds buttons, and there is no skip link (the root layout has a bare `<main>` and no skip target, `apps/web/src/app/layout.tsx:41`). Fix: a skip link plus a "Go to bet slip" shortcut announced after each pick, and roving tabindex on each game's odds grid. | Yes (code) |
| X2 | X-07 | High | At 200% zoom the sticky header plus the slip bar cover 57% of the screen, and focused odds buttons hide under the slip bar (WCAG 2.4.11). | — |
| X3 | X-02 (+ W-15) | Medium | Focus jumps to the top after placing a bet. On mobile the slip sheet drops focus, ignores Escape and lets Tab escape. | — |
| X4 | X-03, X-09, X-13 | Medium | Stake errors aren't tied to the field, and an over-balance stake is only rejected after submit. `/feed` scrolls sideways at 320 px. Live odds refresh every 10 s with no pause control, and some status messages may not be announced. | — |

### Guardrails, player protection and privacy (fourth pass, [11](11-guardrails-and-privacy.md))
The three binding rules hold in code: nothing converts coins or XP into real value, there is no payment code and no deposit or withdrawal ledger kind, and referrals give recognition and XP only.
| # | ID | Sev | Finding | Verified |
|---|---|---|---|---|
| G1 | **G-01**, G-11 | High | The season prize ("tickets to a game") is advertised with no official rules, and there are no privacy policy or terms pages. Questions for counsel, not answered here: whether a future subscription counts as payment for entry, whether F-01 makes the prize mostly chance, whether resellable tickets are a cash equivalent, and who is eligible. | — |
| G2 | **G-05** | Medium (bug) | A self-set break isn't honoured in brackets or leagues: contest actions check `PlayLimitError` (`apps/web/src/app/contest-actions.ts:32`) but bracket actions don't, and auto-created match duels during a break become forfeits that cost rating. The F-02 fix (rating-neutral forfeits) removes the rating loss; matches should also be skipped or paused during a break. | Yes (code) |
| G3 | G-06, G-08, G-07 | Medium/Low | The daily push cap can be exceeded by concurrent sends; streak-at-risk pushes fire even when a freeze protects the streak; quiet hours are fixed to New York time. | — |
| G4 | G-12, G-13, G-14, G-15 | Medium | No account deletion or export (the schema blocks deleting anyone with bets, T-08); only notifications are pruned; profiles are public and indexable; raw IPs go to Upstash and emails can reach error logs. | — |
| G5 | G-02, G-03, G-04, G-09 | Low | "Top 10/100" prize lines imply prizes that don't exist; the entitlements table ARCHITECTURE describes doesn't exist; the Pro proposal makes your own data export a paid perk; ADR 0010 still says wellbeing always wins, contradicting the current PRINCIPLES. | — |
| G6 | G-10 | Info | Inventory of engagement mechanics, each presented as a trade-off for the owner (per CLAUDE.md, none pre-rejected). | — |
, [12](12-operations.md))
| # | ID | Sev | Finding | Verified |
|---|---|---|---|---|
| O1 | **O-09** | High | Rotating `ODDS_SEED` changes every fixture, but event IDs (`sim-{league}-{day}-{index}`, `packages/odds/src/simulated.ts:230`) don't encode the seed, so open bets, futures and picks get graded against different matchups. Constrains how the D-02 fix is rolled out. | Yes (code) |
| O2 | **O-01** | High | The migration runner skips any migration with a timestamp at or below the newest one applied (`packages/db/src/client.ts:119`). An out-of-order merge or a diverged Neon preview branch silently misses a migration. Fix: compare by hash or tag, not "newer than last". | Yes (code) |
| O3 | O-02, O-10 | High | No down migrations or expand/contract rule (the build migrates before promotion, so old instances meet the new schema); backups, point-in-time restore and a restore drill are undocumented. | — |
| O4 | O-04, O-05, O-07, O-11 | High/Medium | No cron (settlement, finalizing and pushes wait for traffic); the cron route returns 200 even when steps fail; no health endpoint, error tracking or alerting; 46 unstructured `console.*` calls that can include emails or SQL parameters; `checkLedgerIntegrity` runs only in tests. | — |
| O5 | O-13 | Medium | One Upstash database serves all environments, and preview branches copy production data. | — |

### Engineering hygiene (schedule)
| # | ID(s) | Finding |
|---|---|---|
| 17 | T-01 | CI check that `schema.ts` and migrations agree (`drizzle-kit generate` produces no diff). |
| 18 | L-10, T-07, T-08 | DB-level guarantees: unique payout per bet, ledger append-only (no cascade from wallets, trigger or revoke UPDATE/DELETE), sign/kind CHECKs, consistent ON DELETE. |
| 19 | T-06, A-05, W-06 | Indexes for hot `bets` queries; N+1s; full-leaderboard-for-one-rank. |
| 20 | PG-03, L-12, T-05, D-14 | Tests: run concurrency tests on real Postgres in CI; add property tests and simulated-EV checks for every bet type (would have caught #2–#4). |
| 21 | T-02, T-03, T-17, T-18 | Lint all packages, add a formatter, align TypeScript versions, pin Node, split CI jobs, validate env at startup. |
| 22 | A-03, A-06, W-07 (W-17 bundle bloat checked: not an issue) | Layering rule (`no-restricted-imports`), split `lib/data.ts`, move raw Drizzle out of read models and actions. |
| 23 | T-19 | Doc drift (ARCHITECTURE says "not deployed"; migration ranges stale). |

## Cross-references
Found independently by two or more auditors (raises confidence): P-01 ⊂ D-01 root cause; P calibration confirms D-01, D-04, D-06 (NFL totals only), L-04, narrows D-05, weakens D-07 (+1.3%, CI spans 0); D-01 = L-01; D-02 = S-01; D-04 = L-02; D-07 ≈ L-03; D-03 = L-05; T-13 = W-12 = S-08; A-01 = W-01/W-02 = S-07; A-05 ≈ W-06.

## Method
- Five parallel auditors (ledger/concurrency, security, domain logic, web app, schema/tests/tooling) plus the lead's architecture review. Every Critical and High finding in this summary marked "Verified" was re-checked by the lead in code.
- Exploit numbers (ROI figures, Close-bet values) come from scratch scripts that run against the real `packages/core` and `packages/odds` code. None of them were committed.
- Tick measurements came from an instrumented copy (a separate worktree) running a production build with seed data.
- No source code was changed by the audit.
