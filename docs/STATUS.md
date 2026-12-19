_Latest work: `claude/modest-franklin-7uukdj` (merges the four 2026-12-19 fix branches: `awesome-heisenberg-x3ikxd`, `optimistic-lamport-2jg808`, `eloquent-brown-q4y0qo`, `pensive-ramanujan-dxocan`, plus the audit in `docs/audit/`) @ 2026-12-19._

# Status

_Last updated: 2026-12-19 by the coordinating agent (audit session). For how to continue the work, read [HANDOFF.md](HANDOFF.md)._

## Where we are
**Production deployed (2026-12-19, owner request):** `main` was fast-forwarded to `b03ad6d` (this branch's merge commit) and Vercel built it (deployment completed 06:49 UTC). `https://aidanandlucasgaming-web.vercel.app` is now public: Deployment Protection covers previews only. Not yet verified from the running site: pages load with the new Production `ODDS_SEED`, the beta gate is on, and the owner can bootstrap their account and set `ADMIN_USER_IDS`. Still open from the audit before inviting players: Close bet pricing, duel forfeits feeding rating, the daily-limit race, prize rules and privacy pages (`docs/audit/FIX-PLAN.md`).

**Coordinated merge (2026-12-19):** the audit (`docs/audit/`, start at `00-summary.md`, fix order in `FIX-PLAN.md`) and five audit fixes are merged on `claude/modest-franklin-7uukdj`: PG-01 + Postgres CI (PG-03), migration ordering and rollback rules (O-01/O-02), auth (S-02/S-03), and the odds-leak fix (D-01/D-02/L-01/P-01/S-01/O-09). Verified on the merged tree: typecheck, lint, 714 unit/integration tests on PGlite, the db (149) and web (214) suites on real Postgres 16, a production build, the full e2e suite (34 passed) and the beta-gate e2e suite (3 passed). The e2e server now runs on a clock fixed at noon New York time (`apps/web/e2e/fixed-clock.cjs`): 7 specs used to fail whenever CI ran during evening NBA games (live games are listed first, tonight's pools lock), which is what failed CI on three of the four fix branches.

**Owner actions before the preview works again (in order):**
1. **Replace `ODDS_SEED` on Vercel, Preview and Production**, with a different secret per environment (`openssl rand -hex 32`, mark it Sensitive). Since the odds fix, the app refuses to serve any page on Vercel (previews run with `NODE_ENV=production`) while the seed is missing, public (`alpha`) or short. The build still succeeds, so Vercel shows the deploy as Ready, but every page errors until the seed is set. Then redeploy the preview.
2. Expect a one-time reset of open exposure on that preview: deploying the new id format counts as a seed rotation, so open bets on unplayed games and open futures are voided and refunded through the ledger; games already final still settle (HANDOFF "Odds seed").
3. After you sign up on a preview or production, set `ADMIN_USER_IDS` to your Account ID from `/me` (the beta admin page no longer uses `ADMIN_EMAILS`).
4. **Before production launch (owner decision 2026-12-19):** move results off the seed (drawn at kickoff and stored; ADR 0003 addendum, option B). The secret seed is the interim model.

**Auth fixes (2026-12-19):** audit S-03 and S-02 are fixed. Better Auth's HTTP route now serves only session, sign-in and sign-out (so `update-user` and raw sign-up are closed), a user update hook applies the sign-up display-name rules, and the 18+ attestation is server-stamped and cannot be cleared. `/admin/beta` is now granted by user ID (`ADMIN_USER_IDS`), not by email: **owner action:** add your Account ID from `/me` to `ADMIN_USER_IDS` (see "Owner steps" below), or the admin page will 404 for you. Seeded demo players now have IDs `demo_<lowercase name>`.

**Beta gate fix (2026-12-18):** audit finding PG-01 is fixed. Beta-code sign-up used to throw on real Postgres (postgres-js) because of a `Date` in a raw `sql` template; it now uses typed operators and was verified on Postgres 16. CI now also runs the db and web suites on real Postgres 16 (job `postgres`, audit PG-03 fixed); tests get databases via `createTestDb()` from `@alg/db/testing`.

**Staging is live on Vercel preview deploys; production is not launched** (owner's decision on 2026-12-18: stay on preview for now). About 630 unit and PGlite integration tests plus the Playwright e2e suite (full seeded suite and a staging-safe smoke suite, see HANDOFF.md section 5) run in GitHub Actions CI on every push. The progression, notification, push and share-card work (kind-curie-upyntl) was merged with the deploy work (jolly-hopper-5i8m5k) on 2026-12-18; previews of that merged branch are the first staging builds with it.

## Environments
| | Where | State |
|---|---|---|
| **Staging** | Vercel **Preview** deploys of any non-`main` branch (project `aidanandlucasgaming-web`, team `dtjwnbas-projects`) | Working. The owner verified sign-up and bet placement on 2026-12-18. Behind Vercel Deployment Protection (Vercel login required). Each preview gets its own Neon database branch. Preview branches created for kind-curie-upyntl's earlier pushes may hold its old, since-replaced migrations 0009-0015 and must be deleted/reset (HANDOFF §4). |
| **Production** | Vercel Production = branch **`main`** → `https://aidanandlucasgaming-web.vercel.app` | **Deployed 2026-12-19** at `b03ad6d` (public). Runtime not yet verified; see "Where we are". |
| Database | Neon (via Vercel's Neon integration), us-east-1, preview branching on | Migrated by the build step. |
| Rate limits | Upstash Redis (regional, us-east-1), REST vars in Vercel for Production + Preview | Wired; not yet load-tested on staging. |
| Cron | none yet | Pages tick lazily. Set up a pinger when production launches (HANDOFF §3). |

| Area | State | Spec |
|---|---|---|
| Accounts | Email + password (Better Auth), 18+ attestation, display names | ADR 0001 |
| Economy | Monthly seasons, 10,000 start, fixed +1,000/day (backfilled), no stake/payout caps | ADR 0002, `game-design/economy.md` |
| Odds | Deterministic **simulated** NBA/NFL league with fictional teams/players; games generated forward, live prices from the same process (calibration test in CI); monthly futures. `ODDS_SEED` is a production secret (server refuses a missing/public/short seed; **staging's `alpha` must be replaced before the next deploy**); ids carry a seed fingerprint and a rotation voids open exposure on unplayed games (2026-12-19, audit D-01/D-02/L-01/P-01/S-01/O-09) | ADR 0003, 0008 |
| Bet types | Moneyline, spread, total, player props, parlays, same-game parlays, teasers, round robins, futures, live (singles), Close bet | ADR 0004, 0008 |
| Leaderboards | One hub: Profit / Skill ("Sharpness") × Week / Month / Year × All / NBA / NFL / Following / Group | ADR 0007 |
| Competitions | Duels (Elo, tiers, open challenges), tournaments (system + group), knockout brackets, group leagues, pools (survivor, pick'em, prop pick'em) | ADR 0005, 0006, 0009 |
| Social | Groups + invites + referral counts, profiles, shareable bets, feed, reactions, follows, tail/fade (opt-in sharing), 43 achievements (five categories, five tiers, XP on unlock, rarity, profile showcase at `/me/achievements`), monthly recap | `game-design/social-and-progression.md` |
| Share cards | 1200x630 Open Graph images (bet, profile, achievement, season recap "Wrapped", leaderboard podium) with large-card metadata; `ShareButton` on settled bets, level-up, profile, achievements, recap, leaderboard; `?ref=` links credit the sharer at sign-up (100 XP when the friend finishes the Rookie quests) | `game-design/social-and-progression.md` |
| Notifications | In-app bell and `/notifications` (bets, competitions, social, achievements; per-category toggles on `/me`); opt-in web push on top (quiet hours, daily cap, streak-at-risk; needs VAPID keys); no email yet | `game-design/social-and-progression.md` |
| Healthy play | "Your play" summary, daily bet limit, time reminder, extend-only breaks (enforced on every entry path), "tougher day" card | ADR 0010 |
| Onboarding | `/welcome` after sign-up, `/learn/odds` explainer, dismissible 7-quest Rookie card on the Board (XP per quest), Rookie badge | `design/onboarding-and-metagame.md`, `game-design/progression.md` |
| Progression (phase 1) | XP ledger and levels (uncapped), Rookie quests, daily / settled-bet / duel / finish XP, avatars, frames, titles and fandom badges, Locker (`/me/locker`), Pick your teams (`/me/teams`), nav XP bar, level-up sheet and notification. Phase 2a adds play streaks, 3 daily missions and main sport (Today panel on `/me` and the Board). Polish adds the sport-board marker, profile trophy case, a 60 s progress-refresh throttle and a compact mobile Board. Phase 2b adds 43 achievements (XP on unlock, rarity, showcase at `/me/achievements`), board-finish XP, XP leaderboards and award cosmetics | ADR 0011, `game-design/progression.md` |
| Competition | Placeholder season-prize banner, Board "Your standing" card, Leaderboards hero (podium, prize lines at 10 and 100, pinned own row) | `game-design/progression.md` section 8 |
| Design | **Arcade League** look, 5-destination nav (Board, Play, Leaderboards, Social, Me) | `design/DECISIONS.md` |

## Private beta readiness
**Built (2026-12-18, migration `0012_beta_gate`):** an invite-only sign-up gate, off by default. With `BETA_GATE=on`, sign-up needs a beta code (admin-created, optional max uses/expiry, revocable, redeemed atomically and rate-limited per IP) or a valid group invite from an existing member (`BETA_ALLOW_GROUP_INVITES`, default on); `?ref=` share links alone do not grant access; existing accounts and sign-in are never gated; the raw auth sign-up endpoint is closed while the gate is on. Gated `/sign-up` explains the private beta, prefills the code from `/sign-up?beta=CODE` and has a waitlist form (email + optional note, deduped, nothing emailed). `/admin/beta` (only user IDs in `ADMIN_USER_IDS`, 404 for everyone else) creates/revokes codes, copies invite links and lists the waitlist with a "create a 1-use code" shortcut. Tests: core + PGlite unit/integration, and `pnpm --filter web e2e:beta`. Design: ARCHITECTURE "Private beta gate", tuning.md section 16.

**Owner steps to open the beta:**
1. In Vercel, **Production** env vars: `BETA_GATE=on`, `ADMIN_EMAILS=<your sign-in email(s)>` and `BETA_BOOTSTRAP_CODE=<a long random secret>` (e.g. `openssl rand -hex 12`; keep it in your password manager). Optional: `BETA_ALLOW_GROUP_INVITES=off`.
2. Merge to `main`, then sign up with your `ADMIN_EMAILS` address and enter the `BETA_BOOTSTRAP_CODE` as the invite code. Both are required: an admin email alone does not pass the gate, because there is no email verification yet. You can remove `BETA_BOOTSTRAP_CODE` once your account exists.
3. Open `/me` and copy your **Account ID** (near the bottom, under Settings). In Vercel set `ADMIN_USER_IDS=<that ID>` (comma-separate several) for Production and redeploy. Admin rights come only from `ADMIN_USER_IDS`; `ADMIN_EMAILS` no longer opens `/admin/beta` (audit S-02). Each preview database has its own accounts and IDs, so set Preview's `ADMIN_USER_IDS` separately if you need the admin page there.
4. Open `/admin/beta`, create codes and send the links (`/sign-up?beta=CODE`); check the waitlist from time to time.
Still true for launch: no email verification and no cron pinger yet (see below).

## Known gaps (in rough priority)
1. **E2E against staging not yet run.** The full Playwright suite (`apps/web/e2e`, ~33 flows incl. bet kinds, competitions, social, progression, push, share cards) runs in CI against a seeded local build; only the smoke subset can target a deployed preview (see HANDOFF.md section 5).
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
   - No email notifications (in-app and opt-in web push only).
   - No group chat.
   - No achievements yet for pools, brackets, leagues or the new bet kinds.
   - Live bets are singles only.
   - No survivor second-chance.
6. **Minor UI leftovers:**
   - The used-team state on survivor picks has never been seen with real data (e2e covers pick and persistence only; rounds do not advance in a test).
7. **Docs vs code:** open discrepancies are listed at the bottom of `game-design/tuning.md`.

## Open owner decisions
- **Metagame:** owner chose Balanced with Coins/XP split (ADR 0011). Open questions in `game-design/progression.md` §12.
- **Mystery rewards and countdown/urgency styling:** tools we use, or a line we hold?
- Should the **daily bet limit** be harder to loosen, for example taking effect the next day? Breaks are already extend-only.
- Should a **pool `cancelled` status** be implemented (creator cancels before start)? It is reserved and currently unused.
- **Brand name:** "Aidan & Lucas Gaming" is a placeholder.

## Needs the owner (blocks launch, not development)
Done on 2026-12-18: Neon, Vercel (Hobby), Upstash; all env vars set; build command set.
1. **Decide when to launch production** (merge to `main`). Probably after email verification.
2. **Cron pinger** (cron-job.org) once production is up. The production `CRON_SECRET` is in the owner's password manager.
3. **Real odds feed.** Recommended: The Odds API, about $30–120/mo. Needs spend approval, an API key and a licensing check for displaying odds. The host must also be added to the cloud environment's network allowlist.
4. **Web push VAPID keys.** Generate a pair once (`npx web-push generate-vapid-keys`) and set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` (a `mailto:`) in Vercel env for **Production and Preview**. Without them push stays off on Vercel (`NODE_ENV=production`); nothing breaks. The tick should run at least hourly so the evening streak nudge and held pushes go out.
5. **Delete/reset stale Neon preview branches** for `claude/kind-curie-upyntl` (created by its pushes before the merge): they may carry the old migrations 0009-0015, which conflict with the collapsed `0009_job_leases` + `0010_progression_and_social` and would make that preview's `pnpm db:migrate` fail.
6. **Email provider** (password reset, verification). Recommended: Resend, with a verified domain.
7. **Legal review:** prizes/sweepstakes law, age gating, terms. Needed before prizes or a public launch.
