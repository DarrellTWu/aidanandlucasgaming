# Status

_Last updated: 2026-12-18 by the project-lead agent. For how to continue the work, read [HANDOFF.md](HANDOFF.md)._

## Where we are
Everything runs **locally only; nothing is deployed.** All of it is covered by unit and PGlite integration tests (~480 tests). A committed Playwright end-to-end suite (`apps/web/e2e`, 16 tests; see HANDOFF.md section 5) covers the main flows and runs in CI.

| Area | State | Spec |
|---|---|---|
| Accounts | Email + password (Better Auth), 18+ attestation, display names | ADR 0001 |
| Economy | Monthly seasons, 10,000 start, fixed +1,000/day (backfilled), no stake/payout caps | ADR 0002, `game-design/economy.md` |
| Odds | Deterministic **simulated** NBA/NFL league with fictional teams/players; live in-play state; monthly futures | ADR 0003, 0008 |
| Bet types | Moneyline, spread, total, player props, parlays, same-game parlays, teasers, round robins, futures, live (singles), Close bet | ADR 0004, 0008 |
| Leaderboards | One hub: Profit / Skill ("Sharpness") × Week / Month / Year × All / NBA / NFL / Following / Group | ADR 0007 |
| Competitions | Duels (Elo, tiers, open challenges), tournaments (system + group), knockout brackets, group leagues, pools (survivor, pick'em, prop pick'em) | ADR 0005, 0006, 0009 |
| Social | Groups + invites + referral counts, profiles, shareable bets, feed, reactions, follows, tail/fade (opt-in sharing), 43 achievements (five categories, five tiers, XP on unlock, rarity, profile showcase at `/me/achievements`), monthly recap | `game-design/social-and-progression.md` |
| Share cards | 1200x630 Open Graph images (bet, profile, achievement, season recap "Wrapped", leaderboard podium) with large-card metadata; `ShareButton` on settled bets, level-up, profile, achievements, recap, leaderboard; `?ref=` links credit the sharer at sign-up (100 XP when the friend finishes the Rookie quests) | `game-design/social-and-progression.md` |
| Notifications | In-app bell and `/notifications` (bets, competitions, social, achievements; per-category toggles on `/me`); opt-in web push on top (quiet hours, daily cap, streak-at-risk; needs VAPID keys); no email yet | `game-design/social-and-progression.md` |
| Healthy play | "Your play" summary, daily bet limit, time reminder, extend-only breaks (enforced on every entry path), "tougher day" card | ADR 0010 |
| Onboarding | `/welcome` after sign-up, `/learn/odds` explainer, dismissible 7-quest Rookie card on the Board (XP per quest), Rookie badge | `design/onboarding-and-metagame.md`, `game-design/progression.md` |
| Progression (phase 1) | XP ledger and levels (uncapped), Rookie quests, daily / settled-bet / duel / finish XP, avatars, frames, titles and fandom badges, Locker (`/me/locker`), Pick your teams (`/me/teams`), nav XP bar, level-up sheet and notification. Phase 2a adds play streaks, 3 daily missions and main sport (Today panel on `/me` and the Board). Polish adds the sport-board marker, profile trophy case, a 60 s progress-refresh throttle (migration 0014) and a compact mobile Board. Phase 2b adds 43 achievements (XP on unlock, rarity, showcase at `/me/achievements`), board-finish XP, XP leaderboards and award cosmetics | ADR 0011, `game-design/progression.md` |
| Competition | Placeholder season-prize banner, Board "Your standing" card, Leaderboards hero (podium, prize lines at 10 and 100, pinned own row) | `game-design/progression.md` section 8 |
| Design | **Arcade League** look, 5-destination nav (Board, Play, Leaderboards, Social, Me) | `design/DECISIONS.md` |

## Known gaps (in rough priority)
1. **e2e coverage gaps.** The suite does not yet cover futures, survivor picks (the seeded survivor pool is under way, so it cannot be joined), brackets, leagues or live bets.
2. **Production hardening:**
   - Rate limits are in-memory per process (`apps/web/src/server/rate-limit.ts`). They need a Redis/Upstash `RateLimiter` before running more than one instance.
   - There is no email verification and no CAPTCHA.
3. **Background work runs lazily.**
   - Odds sync, settlement and contest/pool ticks run on page loads (throttled).
   - Production needs `/api/cron/tick` hit every 1–2 minutes.
4. **Deploy checks still to do:**
   - Migrations are found via `process.cwd()/../../packages/db/drizzle`. Set `MIGRATIONS_DIR` if the deploy's working directory differs. Verify on the first deploy.
   - Migrations run automatically on first DB use.
5. **Skill board needs real odds.** With simulated odds, "Sharpness" scores cluster near 0, because the simulation has little exploitable edge (see `game-design/README.md` → design tensions).
6. **Feature gaps:**
   - No group chat.
   - No achievements yet for pools, brackets, leagues or the new bet kinds.
   - Live bets are singles only.
   - No survivor second-chance.
7. **Minor UI leftovers:**
   - The used-team state on survivor picks has never been seen with real data (the seeded survivor pool is under way and cannot be joined).
   - The skill board's unranked table has a blank rank column header.
8. **Docs vs code:** open discrepancies are listed at the bottom of `game-design/tuning.md`.

## Open owner decisions
- **Metagame:** owner chose Balanced with Coins/XP split (ADR 0011). Open questions in `game-design/progression.md` §12.
- **Mystery rewards and countdown/urgency styling:** tools we use, or a line we hold?
- Should the **daily bet limit** be harder to loosen, for example taking effect the next day? Breaks are already extend-only.
- Should a **pool `cancelled` status** be implemented (creator cancels before start)? It is reserved and currently unused.
- **Brand name:** "Aidan & Lucas Gaming" is a placeholder.

## Needs the owner (blocks launch, not development)
1. **Hosted Postgres.** Recommended: Neon. Provide `DATABASE_URL`.
2. **Hosting.** Recommended: Vercel, linked to this repo.
   - Needs the env vars in `.env.example`.
   - Needs a cron (or external scheduler) for `/api/cron/tick`. Vercel Hobby cron is daily only, so use Pro or an external pinger.
3. **Real odds feed.** Recommended: The Odds API, about $30–120/mo. Needs spend approval, an API key and a licensing check for displaying odds. The host must also be added to the cloud environment's network allowlist.
4. **Shared rate-limit store.** Recommended: Upstash Redis.
5. **Email provider** (password reset, verification). Recommended: Resend, with a verified domain.
6. **Web push VAPID keys.** Generate a production pair once (`npx web-push generate-vapid-keys`) and set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` (a `mailto:`) on the host. Without them push stays off in production (nothing breaks). The tick should run at least hourly so the evening streak nudge and held pushes go out.
7. **Legal review:** prizes/sweepstakes law, age gating, terms. Needed before prizes or a public launch.
