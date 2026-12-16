# Status & owner decisions needed

_Last updated: 2026-12-16 by the project-lead agent._

## Where we are
- Phase 0: stack chosen (ADR 0001), bankroll/ranking model (ADR 0002, revised per owner: no caps, fixed +1,000/day), odds strategy (ADR 0003).
- Everything below works locally; nothing is deployed yet.
- **Phase 1 (MVP) working locally:** sign up (18+ attestation), simulated NBA/NFL board, singles + parlays, automatic settlement, My Bets, monthly leaderboard. ~100 tests (unit + PGlite integration) and a Playwright click-through.
- **Contests (ADR 0005) implemented:** 1v1 duels (invite or open challenge, window presets, Elo rating + Bronze..Diamond tiers), tournaments (flagship "NBA Night" / "NFL Sunday Open" created by the tick job, plus group tournaments), contest wallets isolated from the season game, hidden opponent picks until games start, bet-slip wallet selector, `/contests` pages, profile rating + finishes.
- **Pools (ADR 0006) implemented:** survivor, pick'em (optional confidence, spread locked per pick) and prop pick'em (2-6 picks, fixed points table); system "NFL Survivor" (monthly) and weekly "NBA Pick'em" created by the tick job, group pools from group pages, `/pools` lobby + `/pools/[id]` with per-game lock state, standings and hidden-until-kickoff pick history. No coins at stake.
- **Phase 2 so far:** player props (ADR 0004), weekly and per-league leaderboard views (ADR 0002 addendum); groups/private leagues with invite links + referral tracking, public profiles, shareable bet pages; mobile tab bar; dev seed data.

- **Social loops implemented:** tail / fade (opt-in "share my open picks with group members", default off; server-verified legs, current prices, `N tailed · M faded`), settled-only activity feed `/feed` + board panel (`activity` table, idempotent keys, cursor pagination), reactions (fire/clap/laugh/ice SVG icons, one per user per item), follows, 12 skill/variety achievements (`user_achievements`, granted idempotently on settlement / contest finalize / tail / sign-up) shown as profile badges and feed items, shareable season recap `/u/[name]/recap/[season]`. Migration 0005 (`social_loops`).

- **Advanced bet types engine (ADR 0008):** same-game parlays, teasers, round robins, monthly futures, live betting, Close bet are built and tested in core/odds/db/server (`apps/web/src/server/bet-services.ts`, actions in `app/bet-actions-v2.ts`). **UI is not built.** Migration 0006. Gaps: no feed items/achievements for the new kinds or closed bets; live bets are singles only; no if-bets.

- **Healthy-play tools (ADR 0010):** "Your play" summary and "Limits and breaks" on /me, daily bet limit, time reminder banner, extend-only breaks enforced in every bet/contest/pool path, one-per-day reality check card on the board, own-data activity pings (`/api/activity/ping`). Migration 0007 (`healthy_play`; renumber if another branch also adds 0007). Gaps: no coin/loss limits, no email/push, time is an estimate.

## Known gaps
- Social: tail/fade only applies to bets whose games have not started, so in practice only shared open bets; no notifications; feed items are written at settlement/finalize time (a crash between the two loses that item, achievements self-heal on the next evaluation). Podium requires 4+ entrants.
- Rate limiting is in-memory token buckets (`apps/web/src/server/rate-limit.ts`): **per process**, so on serverless/multi-instance hosting limits are looser and reset on cold start. Swap in a Redis/Upstash `RateLimiter` before scaling out. No email verification.
- Lazy in-request odds sync/settlement; production should hit `/api/cron/tick` every minute or two (Vercel cron).
- Migrations folder path assumes the web app runs with cwd `apps/web` (override with `MIGRATIONS_DIR`) — verify on first deploy.

- Contests gaps: knockout brackets and monthly group leagues are built (ADR 0009; achievements for them not yet); no notifications for challenges; duel/contest names are auto-generated; flagship tournament prizes await the Phase 3 prize program; a contest finalizes at `endsAt` once its bets settle (it never waits on games nobody bet on; ADR 0005).
- Pools gaps: no survivor re-buy/second-chance, no pool invites outside groups, no notifications, prop entries are one per round and freeze at the first game, no pool-based badges yet. Migration 0004 (`pools`).

## Design
- Mockup canvas (private to the owner): https://claude.ai/artifact/V7fDTU4415q4xrTZai3gTB — three visual directions (A Night Game, B Arcade League, C Sports Section) + Competitions page. **Awaiting owner pick/comments**; the built app now uses direction B (Arcade League), see docs/design/DECISIONS.md.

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
