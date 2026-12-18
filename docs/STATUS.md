# Status

_Last updated: 2026-12-18 (evening) by the project-lead agent. For how to continue the work, read [HANDOFF.md](HANDOFF.md)._

## Where we are
**Staging is live on Vercel preview deploys; production is not launched** (owner's decision on 2026-12-18: stay on preview for now). About 600 unit and PGlite integration tests plus an 8-flow Playwright smoke suite run in GitHub Actions CI on every push.

## Environments
| | Where | State |
|---|---|---|
| **Staging** | Vercel **Preview** deploys of any non-`main` branch (project `aidanandlucasgaming-web`, team `dtjwnbas-projects`) | Working. The owner verified sign-up and bet placement on 2026-12-18. Behind Vercel Deployment Protection (Vercel login required). Each preview gets its own Neon database branch. |
| **Production** | Vercel Production = branch **`main`** → `https://aidanandlucasgaming-web.vercel.app` | **Not launched.** `main` is still at `7dd349d` (before the deploy fixes), so that URL currently shows a server error (`Can't find meta/_journal.json`). Merging the work branch into `main` fixes it and makes the site **public** (protection covers previews only). |
| Database | Neon (via Vercel's Neon integration), us-east-1, preview branching on | Migrated by the build step. |
| Rate limits | Upstash Redis (regional, us-east-1), REST vars in Vercel for Production + Preview | Wired; not yet load-tested on staging. |
| Cron | none yet | Pages tick lazily. Set up a pinger when production launches (HANDOFF §3). |

| Area | State | Spec |
|---|---|---|
| Accounts | Email + password (Better Auth), 18+ attestation, display names | ADR 0001 |
| Economy | Monthly seasons, 10,000 start, fixed +1,000/day (backfilled), no stake/payout caps | ADR 0002, `game-design/economy.md` |
| Odds | Deterministic **simulated** NBA/NFL league with fictional teams/players; live in-play state; monthly futures | ADR 0003, 0008 |
| Bet types | Moneyline, spread, total, player props, parlays, same-game parlays, teasers, round robins, futures, live (singles), Close bet | ADR 0004, 0008 |
| Leaderboards | One hub: Profit / Skill ("Sharpness") × Week / Month / Year × All / NBA / NFL / Following / Group | ADR 0007 |
| Competitions | Duels (Elo, tiers, open challenges), tournaments (system + group), knockout brackets, group leagues, pools (survivor, pick'em, prop pick'em) | ADR 0005, 0006, 0009 |
| Social | Groups + invites + referral counts, profiles, shareable bets, feed, reactions, follows, tail/fade (opt-in sharing), 12 achievements, monthly recap | `game-design/social-and-progression.md` |
| Healthy play | "Your play" summary, daily bet limit, time reminder, extend-only breaks (enforced on every entry path), "tougher day" card | ADR 0010 |
| Design | **Arcade League** look, 5-destination nav (Board, Play, Leaderboards, Social, Me) | `design/DECISIONS.md` |

## Known gaps (in rough priority)
1. **Only a smoke e2e suite.** `apps/web/e2e` covers 8 core flows (sign-up, sign-in/out, single bet, parlay, leaderboards, break refusal, mobile nav, cron tick) and runs in CI; the broader flows (same-game parlay, teaser, round robin, futures, duels, pools, groups, tail) are still untested end to end (see HANDOFF.md section 5).
2. **Production hardening:**
   - There is no email verification and no CAPTCHA. **This is why production is not launched yet.**
   - No error monitoring (e.g. Sentry) yet.
   - Shared Upstash rate limits are wired and configured on Vercel (in-memory fallback when the env vars are absent or Redis errors).
3. **Background work runs lazily.**
   - Odds sync, settlement and contest/pool ticks run on page loads (throttled).
   - Production needs `/api/cron/tick` hit every 1–2 minutes (planned: cron-job.org; Vercel Hobby cron is daily only).
4. **Deploy follow-ups:**
   - Multi-instance database safety is done and works on Neon staging: the `pnpm db:migrate` build step, the locked runtime auto-migrate fallback (`SKIP_RUNTIME_MIGRATIONS=1` on Vercel), migration SQL traced into server bundles, pooled vs direct URLs, and a cross-instance tick lease.
   - Staging has no demo data (the seed has only run locally). Options are in HANDOFF §3.
   - The smoke suite has not yet been run against staging. It needs a Vercel protection-bypass token, and sign-up's 5/hour/IP limit trips at the suite's ~6 sign-ups.
   - Vercel also received unused Neon integration vars (`NEON_AUTH_*`, `NEON_AI_GATEWAY_*`, `AWS_*`, `VITE_NEON_AUTH_URL`). They are harmless but could be tidied.
5. **Skill board needs real odds.** With simulated odds, "Sharpness" scores cluster near 0, because the simulation has little exploitable edge (see `game-design/README.md` → design tensions).
6. **Feature gaps:**
   - No notifications of any kind (challenges, settlements).
   - No group chat.
   - No achievements yet for pools, brackets, leagues or the new bet kinds.
   - Live bets are singles only.
   - No survivor second-chance.
7. **Minor UI leftovers:**
   - The group page offers "Start a league" while a league is already running.
   - The used-team state on survivor picks has never been seen with real data.
   - Some screens were only checked by screenshot at one size.
8. **Docs vs code:** open discrepancies are listed at the bottom of `game-design/tuning.md`.

## Open owner decisions
- Should the **daily bet limit** be harder to loosen, for example taking effect the next day? Breaks are already extend-only.
- Should a **pool `cancelled` status** be implemented (creator cancels before start)? It is reserved and currently unused.
- **Brand name:** "Aidan & Lucas Gaming" is a placeholder.

## Needs the owner (blocks launch, not development)
Done on 2026-12-18: Neon, Vercel (Hobby), Upstash; all env vars set; build command set.
1. **Decide when to launch production** (merge to `main`). Probably after email verification.
2. **Cron pinger** (cron-job.org) once production is up. The production `CRON_SECRET` is in the owner's password manager.
3. **Real odds feed.** Recommended: The Odds API, about $30–120/mo. Needs spend approval, an API key and a licensing check for displaying odds. The host must also be added to the cloud environment's network allowlist.
4. **Email provider** (password reset, verification). Recommended: Resend, with a verified domain.
5. **Legal review:** prizes/sweepstakes law, age gating, terms. Needed before prizes or a public launch.
