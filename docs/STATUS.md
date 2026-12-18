# Status

_Last updated: 2026-12-18 by the project-lead agent. For how to continue the work, read [HANDOFF.md](HANDOFF.md)._

## Where we are
Everything runs **locally only; nothing is deployed.** All of it is covered by unit and PGlite integration tests (~480 tests). Flows were checked in a browser by the agent that built them, but the committed end-to-end suite is only a smoke test so far.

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
   - Rate limits fall back to in-memory per process (`apps/web/src/server/rate-limit.ts`) unless you set `UPSTASH_REDIS_REST_URL`/`_TOKEN` (or Vercel `KV_REST_API_*`) to use the shared Upstash limiter (`lib/rate-limit-redis.ts`); required before running more than one instance.
   - There is no email verification and no CAPTCHA.
3. **Background work runs lazily.**
   - Odds sync, settlement and contest/pool ticks run on page loads (throttled).
   - Production needs `/api/cron/tick` hit every 1–2 minutes.
4. **Deploy checks still to do:**
   - Multi-instance database safety is done: `pnpm db:migrate` deploy step, locked runtime auto-migrate fallback (`SKIP_RUNTIME_MIGRATIONS=1` turns it off), migration SQL traced into server bundles, pooled vs direct URLs, and a cross-instance tick lease. It was checked against a local Postgres 16, not yet against Neon or PgBouncer. Verify on the first deploy (see HANDOFF.md section 3).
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
1. **Hosted Postgres.** Recommended: Neon. Provide `DATABASE_URL`.
2. **Hosting.** Recommended: Vercel, linked to this repo.
   - Needs the env vars in `.env.example`.
   - Needs a cron (or external scheduler) for `/api/cron/tick`. Vercel Hobby cron is daily only, so use Pro or an external pinger.
3. **Real odds feed.** Recommended: The Odds API, about $30–120/mo. Needs spend approval, an API key and a licensing check for displaying odds. The host must also be added to the cloud environment's network allowlist.
4. **Shared rate-limit store.** Upstash Redis; code done, just needs the env vars (see `.env.example`).
5. **Email provider** (password reset, verification). Recommended: Resend, with a verified domain.
6. **Legal review:** prizes/sweepstakes law, age gating, terms. Needed before prizes or a public launch.
