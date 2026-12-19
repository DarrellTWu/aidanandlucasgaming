# Architecture

Status: Phase 1 (MVP) and Phase 2b (contests, pools, social loops) deployed: production on Vercel + Neon since 2026-12-19 (see `docs/STATUS.md`). Decisions are recorded in [`docs/adr/`](adr/). Game rules, economy, scoring and the tuning knob registry are documented in [`docs/game-design/`](game-design/README.md).

## Stack

| Concern | Choice | Why |
|---|---|---|
| Language | TypeScript (strict) everywhere | One language across domain, server, UI |
| Monorepo | pnpm workspaces | Light, fast, no build orchestrator needed yet |
| Web app | Next.js (App Router) + React + Tailwind | Server components + server actions keep the API surface small; easy Vercel deploy |
| Database | PostgreSQL via Drizzle ORM | Relational ledger needs transactions + constraints; Drizzle is typed and SQL-shaped |
| Local/test DB | PGlite (in-process Postgres) | Tests and local dev run with zero infrastructure; real Postgres in prod. CI also runs the db and web suites on Postgres 16 (`TEST_DATABASE_URL`, `createTestDb`) |
| Auth | Better Auth (email + password first, OAuth later) | Self-hosted, stores users in our Postgres via Drizzle, no vendor needed for MVP |
| Tests | Vitest | Fast, TS-native |
| Odds | `OddsProvider` interface; a deterministic **simulated** provider for now | Fully playable without a paid data licence (see ADR 0003) |
| Hosting (proposed) | Vercel + Neon Postgres | Needs owner accounts — not yet provisioned |

## Layout

```
apps/
  web/            Next.js app: UI, server actions, auth, cron route for settlement
packages/
  core/           Pure domain logic. No I/O, no deps. Odds math, slip pricing,
                  settlement grading, bankroll/season rules, leaderboard scoring,
                  contests, pools, social (tail/fade, feed rules), achievements,
                  and tuning.ts (centralized game tunables).
  db/             Drizzle schema, migrations, repositories, PGlite test harness.
  odds/           OddsProvider interface + SimulatedOddsProvider (fixtures, odds,
                  and results for fictional-but-realistic games).
docs/             Vision, principles, roadmap, ADRs.
```

Dependency direction: `web → db, odds, core`; `db → core` (types only); `odds → core`. `core` depends on nothing.

## Domain model (summary)

- **User** — account; age-gated (18+ attestation at sign-up for MVP).
- **Season** — a calendar month. Every user gets a fresh **wallet** per season.
- **Wallet** — play-money balance for one (user, season). Balance changes only through **ledger entries** (append-only): `season_grant`, `contest_grant` (contest wallets, ADR 0005), `bet_stake`, `bet_payout`, `bet_refund`, `daily_topup`. The wallet also stores `granted` (total coins granted this season) and `lastTopUpDay`; `getWalletForDay` credits the fixed daily allowance (1,000/day, New York days; missed days accrue; mid-season joiners are backfilled) as `daily_topup` entries. The balance is a cached sum and must always equal the ledger sum.
- **Event** — a sporting fixture (league, home/away, start time, status, final score).
- **Market** — a priced proposition on an event: `moneyline`, `spread`, `total` (MVP) and `player_prop` (over/under on a player's stat, ADR 0004). Has **selections** with American odds and (for spread/total/props) a line.
- **Bet** — a slip of one or more **legs** (each leg = a selection at locked odds/line). Single = 1 leg, parlay = 2+ legs. Status: `open → won | lost | push | void`.
- **Contest** (ADR 0005) — `duel` or `tournament` with its own window, league filter and bankroll (1,000). Each entrant has a **contest wallet** (`wallets.contestId` set; ledger kind `contest_grant`) plus a `contest_entries` row; contest bets carry `bets.contestId`. Season wallets/bets have `contestId = null` and **every season query (wallet lookup, leaderboards incl. weekly/league/group, My Bets, record, profile) filters on it**, so contest play never changes season standings. Duel results feed `duel_ratings` (Elo, start 1200, K=32; tier derived). Pure rules (status transitions, eligibility, ranking, Elo, window presets, system-tournament planning, pick visibility) live in `core/contests.ts`; repo functions in `db/repo/contests.ts`.
- **Pool** (ADR 0006) — `survivor`, `pickem` or `prop_pickem` over derived rounds (NFL week, NBA day) for one league. Tables `pools`, `pool_entries` (final rank, score, won), `pool_picks` (line locked at pick time, unique `slotKey`, cached `result`). No wallet or ledger involvement. Graded with `gradeLeg`; the tick grades picks and finalizes pools idempotently. Rules in `core/pools.ts`; storage in `db/repo/pools.ts`; system pools created by `ensureSystemPools`.
- **Social** — `follows`, `activity` (settled-only feed items with unique idempotency keys), `reactions` (one per user per target), `user_achievements` (unique per user and badge), `user.share_open_picks` (default off), and `bets.tailedFromBetId` / `tailMode` for tail/fade attribution (server-verified in `social-services.ts`). Pure rules in `core/social.ts` and `core/achievements.ts`; queries in `db/repo/social.ts` and `db/repo/achievements.ts`. Feed items and badge grants are written as side effects of settlement, contest finalization, group joins and sign-up.
- **Tunables** — numeric game parameters are centralized in `core/tuning.ts` (registry: `docs/game-design/tuning.md`).
- **Leaderboard hub** — `/leaderboard?metric=&period=&scope=` (ADR 0007), computed live from wallets + bets: profit (month/week/year) and skill (Sharpness, from `bet_legs`), scoped to all / league / following / group. Pure scoring and ranking in `core/leaderboard.ts`; SQL aggregates in `db/repo/leaderboard.ts`; URL contract in `web/lib/leaderboard-params.ts`.

All money amounts are **integer coins** (no fractions). Payouts round down.

## Key flows

1. **Place bet** (server action): validate slip with `core` (odds still current, event not started, stake ≥ min and ≤ balance) → in one DB transaction: insert bet + legs, insert `bet_stake` ledger entry, decrement wallet with a `CHECK (balance >= 0)` guard.
2. **Sync odds** (cron/route): provider → upsert events/markets/selections.
3. **Settle** (cron/route): provider results → `core.gradeLeg` / `core.settleBet` → in one transaction per bet: update status, insert `bet_payout`/`bet_refund`, credit wallet. Idempotent (a bet settles once).
4. **Contest tick** (part of the tick job): create flagship tournaments idempotently by `systemKey` ("NBA Night" nightly from that NY day's 6 PM+ NBA games; "NFL Sunday Open" weekly from Sunday's NFL games), expire unaccepted duels at `startsAt`, move `open -> live`, finalize contests whose window closed (`endsAt`) with no open bets (rank, duel winner and Elo in one transaction; idempotent). Contest bets reuse the normal place/settle code; `placeBetForUser(..., contestId)` additionally requires an entry, an open/live contest and every leg's game inside the window/leagues. Other players' open contest picks are masked server-side until each game starts.
5. **Pools and social tick**: after contests, create system pools, refresh stats of started events, grade pool picks, move pools `open -> live` and finalize decided ones. Finalized contests trigger feed items and achievement checks.
6. **Tick concurrency** (several server instances share one database): `tick()` takes a non-blocking lease in `job_leases` (3 min TTL, released when done), so one instance ticks at a time and the rest skip; the 2-minute odds-sync throttle lives on the same row. Everything after settlement runs inside the same lease, including the progression/notification steps: pool/bracket notifications, pool-finish and board-finish XP with achievement grants, recap notices, notification pruning, streak-at-risk pushes and the quiet-hours push flush (all idempotent by dedupe key). The lease only saves load. Correctness does not depend on it: every write the tick makes is idempotent on its own (bets settle via `UPDATE ... WHERE status = 'open'`; futures markets, contests, brackets, leagues and pools finalize under a row lock with a status check; system tournaments/pools are unique by `systemKey`; feed items and achievements have unique keys). Migrations run in one transaction behind `pg_advisory_xact_lock`, which also works through a transaction-mode pooler.
7. **Leaderboard**: SQL aggregate + `core` ranking rules; profit (month, weekly Mon–Sun ET, calendar year) and skill boards, each by league / following / group scope (ADR 0002 addendum, ADR 0007).

## Private beta gate
Off by default (`BETA_GATE`). When on, `signUpAction` calls `claimBetaAccess` (`apps/web/src/server/beta-access.ts`, wired in `beta.ts`) after validation and before Better Auth creates the account: a per-IP rate limit (`betaCode` policy), then either a beta code (`reserveBetaUse` in `packages/db/src/repo/beta.ts`: one conditional `UPDATE ... uses = uses + 1 WHERE not revoked AND not expired AND uses < max_uses RETURNING`, so concurrent sign-ups cannot exceed `max_uses`) or a valid group invite (unless `BETA_ALLOW_GROUP_INVITES=off`). If account creation then fails the use is released; on success `beta_redemptions` records the user. `?ref=` share links never grant access. An email in `ADMIN_EMAILS` passes the gate only together with the secret `BETA_BOOTSTRAP_CODE` (owner bootstrap); `ADMIN_EMAILS` grants no admin rights. The raw Better Auth endpoint `POST /api/auth/sign-up/*` always returns 403 (see "Auth endpoints" below), so it cannot bypass the check; sign-in is untouched. Tables: `beta_codes`, `beta_redemptions`, `beta_waitlist` (migration 0012). Pure rules (code normalisation, status, env parsing) are in `packages/core/src/beta.ts`. `/admin/beta` (`getBetaAdmin` in `apps/web/src/server/beta.ts`: the session's **user ID** must be in `ADMIN_USER_IDS`, else `notFound()`) manages codes and the waitlist. Admin is never granted by email: emails are not verified, so anyone could register an `ADMIN_EMAILS` address the owner has not claimed yet (audit S-02). The owner reads their ID on `/me` ("Account ID") after signing up and adds it to `ADMIN_USER_IDS`; the signed-out waitlist form (`joinWaitlistAction`) stores emails only, nothing is sent.

## Auth endpoints
Better Auth is configured in `apps/web/src/server/auth-config.ts` (`buildAuth`, testable against PGlite) and instantiated by `getAuth()` in `auth.ts`. The app calls it in-process from server actions (sign-up, sign-in, sign-out) and server components (session); the public route `/api/auth/*` serves only `GET /get-session`, `POST /sign-in/email` and `POST /sign-out` (`apps/web/src/server/auth-routes.ts`). Every other endpoint returns 404, including `update-user`, `change-password`, `change-email` and `delete-user`, and raw `sign-up/*` returns 403 (audit S-03). Behind that, the user database hooks enforce the sign-up rules on any create or update: display name regex plus case-insensitive uniqueness, and `ageAttestedAt` is `input: false`, stamped server-side on create only when the sign-up body carries `ageAttested: true` (which `signUpAction` sends after checking the 18+ box), and cannot be cleared or back-dated. There is no rename feature; one would go through an app action and the same update hook.

## Rate limits (Upstash)

`getLimiter()` (`server/rate-limit.ts`) returns an in-memory token bucket by default (dev/tests, per process). If `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` (or `KV_REST_API_URL` + `KV_REST_API_TOKEN`) are set it uses `lib/rate-limit-redis.ts`: the same bucket semantics in one atomic Lua script, using Redis `TIME` as the clock, keys `${prefix}:rl:${policy}:${key}` with a TTL of the time to refill. Prefix is `RATE_LIMIT_PREFIX` or `alg-${VERCEL_ENV ?? NODE_ENV}`, so staging and prod can share one database. Redis errors fail open to the in-memory limiter (logged). The Lua is tested against a real Redis when `REDIS_TEST_URL` is set.

## Progression (XP ledger)
- **Storage:** `xp_entries` (user, amount > 0, reason, ref, NY day, dedupe_key; unique `(user_id, dedupe_key)`) is the append-only XP ledger, like coins: level and total are derived from the sum. `user_profile_cosmetics` holds equipped avatar/frame/title/skin, `user_fandom` one favourite team per league, and `user_onboarding` gained `leaderboard_visited_at` and `level_seen`. Repo: `packages/db/src/repo/progression.ts` (`awardXp` is transactional and idempotent and emits a `level_up` notification when a level is crossed).
- **Rules:** `packages/core/src/progression.ts` (level curve, quests, cosmetic catalog, unlocks, fandom slots) and the XP constants in `tuning.ts`.
- **Awards:** `apps/web/src/server/progression-services.ts`: `refreshProgress` (quests and the first action of the day, run from the layout), `awardSettledBets`, `awardContestOutcomes`, `awardPoolFinals` (hooked from settlement and the tick). All swallow errors: XP never fails the action behind it. No XP path touches coins.

## Notifications

- **Storage:** `notifications` (id, user_id, kind, payload jsonb, href, dedupe_key, created_at, read_at), unique `(user_id, dedupe_key)` and indexed `(user_id, created_at desc)`; `notification_prefs` holds per-category opt-outs (no row = all on). Repo: `packages/db/src/repo/notifications.ts` (`createNotification`, `notify`, `listNotifications`, `countUnreadNotifications`, `markNotificationRead`, `markAllNotificationsRead`, `pruneNotifications`).
- **Kinds:** `packages/core/src/notifications.ts` is the pure registry: kind to category and payload to title/body. Payloads store facts, not copy, so wording can change and other channels (push, email) can reuse it.
- **Emission:** `apps/web/src/server/notification-services.ts`, called after the action it reports (settlement, tick, duel and follow actions, group join, tail, achievement grant). Each emit is idempotent by dedupe key, skips muted categories, and swallows errors, so a notification never fails or undoes the main action. The tick also grades pool/bracket notifications, queues last season's recaps and prunes rows older than 60 days.
- **UI:** the layout reads the unread count (`getUnreadNotificationCount`) for the bell in the header, so it refreshes on every navigation or action (no polling). `/notifications` is server-rendered; each row is a form that marks it read and redirects (same-site paths only).

### Web push (opt-in)

- **Opt-in:** a player has opted in iff they have a row in `push_subscriptions` (user, unique endpoint, p256dh/auth keys, user agent, `last_success_at`, `failure_count`). The browser permission prompt only appears from a button click (`PushOptIn` card on `/notifications` and, after the first settled bet, `/bets`; toggle plus per-category choices on `/me`). The service worker `apps/web/public/sw.js` is registered only then; it shows the notification and focuses or opens its href on click.
- **Preferences:** `notification_prefs` gained `push_bets/competitions/social/achievements` (default on, but they only apply once the player has a subscription). The in-app prefs are unchanged; a push needs the in-app category on too (a muted category creates no notification).
- **Delivery:** `createNotification` calls a registered hook (`setNotificationCreatedHook`, installed by `server/db.ts`) after inserting a row; `apps/web/src/server/push-services.ts` `deliverPush` checks subscriptions and push prefs, then `decidePush` (core): over the daily cap = drop, quiet hours = mark `push_pending` and wait, else send. The hook is bounded by a timeout and swallows errors. The tick flushes pending pushes once quiet hours end (dropping ones older than 12 h) and sends the evening "streak at risk" notification. `notifications.pushed_at` is the log the daily cap counts. The sender is injectable (`setPushSender`, `deliverPush({ sender })`) for tests; a 404/410 removes the subscription, other failures increment `failure_count` and drop it at the limit.
- **Keys:** `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`. Outside production, missing keys are generated per process with a warning; in production, missing keys disable push (the opt-in UI is hidden, nothing crashes).

## Guardrails in code

- No table, column or API represents real money, deposits, or withdrawals of coins.
- Subscription (later) touches only cosmetic/social/analytics entitlements — never wallet, odds or ranking. Enforced by keeping entitlements in a separate table that `core` betting/ranking functions never read.
- Healthy-play tooling (Phase 3) hooks into the place-bet flow.
