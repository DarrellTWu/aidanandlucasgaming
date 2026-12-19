# Fix plan (from the audit)

Each item was queued as a standalone task with its own prompt, which names the files, the findings and what "done" means. Order is by risk; items in the same wave can run in parallel. Dependencies are noted.

## Wave 1: before inviting beta players
| # | Task | Findings | Depends on | Notes |
|---|---|---|---|---|
| 1 | Fix beta-code redemption crash on Postgres | PG-01 | — | One-line query fix; blocks every invitee with a code |
| 2 | Stop simulated odds from leaking results | D-01, D-02/S-01, L-01, P-01, O-09 | — | **Owner action, with care:** do NOT rotate `ODDS_SEED` on a database with open bets. Event IDs don't encode the seed (O-09, `simulated.ts:230`), so a rotation regrades open bets against different matchups. Set a long random seed on **production before launch** (empty DB). On staging, rotate only together with a preview-DB reset, or after this task lands. |
| 3 | Fix Close bet pricing exploits | D-04/L-02, L-04, P-09 | best after 2 | |
| 4 | Close auth holes: update-user and admin email (**done 2026-12-19**) | S-03, S-02 | — | **Owner action:** set `ADMIN_USER_IDS` to your Account ID from `/me` |
| 5 | Guard seed script and production DB config | T-13/W-12/S-08, W-11, T-18 | — | |
| 6 | Enforce daily bet limit inside the transaction | PG-02/L-07 | 7 helps (real-Postgres test) | |
| 2b | Make migrations safe: ordering and rollback | O-01, O-02 | — | The runner silently skips migrations older than the newest recorded (`packages/db/src/client.ts:119`); no down-migrations or expand/contract rule. |

## Wave 2: competitive integrity and safety net
| # | Task | Findings | Depends on | Notes |
|---|---|---|---|---|
| 7 | Add Postgres CI job and schema-drift check | PG-03, PG-04, T-01, T-17 | 1 | Catches PG-01-class bugs going forward |
| 8 | Stop duel forfeits from feeding rating | F-02, G-05 (F-03/F-04 noted) | — | Needs owner decision: forfeit counts in record? Also fixes the rating loss for players on a break (G-05); bracket/league matches during a break should still be skipped or paused. |
| 9 | Add error boundaries and error tracking | W-03, W-13, W-14 | — | Vendor choice (e.g. Sentry) is the owner's |
| 10 | Calibrate market holds and add EV tests | P-02..P-12, D-03/L-05, D-05..D-07 | 2, 3 | Owner approves target holds first |

## Wave 3: before a public launch
| # | Task | Findings | Depends on | Notes |
|---|---|---|---|---|
| 11 | Move the tick out of page renders | A-01, A-04, W-01/W-02, S-07 | cron pinger set up | |
| 12 | Make betting usable by keyboard and at zoom | X-01, X-07, X-02, X-03, X-09, X-13, W-15 | — | |

## Not yet queued (schedule later)
- Prize-board design (F-01/F-06): cap how much one bet can count toward the board, a consistency-weighted ranking, and one prize-eligible account per person. Product decision for the owner.
- Cross-alt hedging and collusion detection in tournaments and pools (F-03/F-04).
- Futures settling into ended seasons (L-06); stuck bets on games that never resolve (L-13).
- DB-level guarantees: unique payout per bet, append-only ledger, ON DELETE policy (L-10, T-07, T-08). Indexes (T-06).
- Layering rule and splitting `lib/data.ts` (A-03, A-06, W-07); lint for all packages, a formatter, aligned TypeScript versions (T-02, T-03).
- Rate-limit fail-open, push SSRF and subscription cap (S-04, S-05). Round robins placed as one atomic request (W-08).
- Doc drift (T-19).
- Operations (12-operations.md): health endpoint and alerting (O-07); a cron route that reports failure instead of always 200 (O-05); scheduled `checkLedgerIntegrity` (O-11); documented Neon backups and a restore drill (O-10); separate Upstash databases per environment (O-13). See that file's launch checklist.
- Guardrails and privacy (11-guardrails-and-privacy.md): official prize rules, privacy policy and terms pages (G-01, G-11; needs counsel); account deletion and export (G-12); retention (G-13); profile indexing (G-14); IPs and emails in third-party and logs (G-15); push cap race and streak-at-risk with a freeze (G-06, G-08); doc fixes (G-02, G-03, G-09).
