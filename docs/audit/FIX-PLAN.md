# Fix plan (from the audit)

Each item was queued as a standalone task with its own prompt, which names the files, the findings and what "done" means. Order is by risk; items in the same wave can run in parallel. Dependencies are noted.

## Wave 1: before inviting beta players
| # | Task | Findings | Depends on | Notes |
|---|---|---|---|---|
| 1 | Fix beta-code redemption crash on Postgres | PG-01 | — | One-line query fix; blocks every invitee with a code |
| 2 | Stop simulated odds from leaking results | D-01, D-02/S-01, L-01, P-01 | — | **Owner action now:** set a long random `ODDS_SEED` on Vercel preview + production. Rotation changes future results; check open bets first |
| 3 | Fix Close bet pricing exploits | D-04/L-02, L-04, P-09 | best after 2 | |
| 4 | Close auth holes: update-user and admin email | S-03, S-02 | — | **Owner action now:** register the `ADMIN_EMAILS` address yourself before anyone else can |
| 5 | Guard seed script and production DB config | T-13/W-12/S-08, W-11, T-18 | — | |
| 6 | Enforce daily bet limit inside the transaction | PG-02/L-07 | 7 helps (real-Postgres test) | |

## Wave 2: competitive integrity and safety net
| # | Task | Findings | Depends on | Notes |
|---|---|---|---|---|
| 7 | Add Postgres CI job and schema-drift check | PG-03, PG-04, T-01, T-17 | 1 | Catches PG-01-class bugs going forward |
| 8 | Stop duel forfeits from feeding rating | F-02 (F-03/F-04 noted) | — | Needs owner decision: forfeit counts in record? |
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
- Findings from the fourth pass (11-guardrails-and-privacy, 12-operations) will be added when they land.
