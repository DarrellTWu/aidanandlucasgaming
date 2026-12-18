# Architecture

Status: Phase 1 (MVP) and Phase 2b (contests, pools, social loops) working locally; not deployed. Decisions are recorded in [`docs/adr/`](adr/). Game rules, economy, scoring and the tuning knob registry are documented in [`docs/game-design/`](game-design/README.md).

## Stack

| Concern | Choice | Why |
|---|---|---|
| Language | TypeScript (strict) everywhere | One language across domain, server, UI |
| Monorepo | pnpm workspaces | Light, fast, no build orchestrator needed yet |
| Web app | Next.js (App Router) + React + Tailwind | Server components + server actions keep the API surface small; easy Vercel deploy |
| Database | PostgreSQL via Drizzle ORM | Relational ledger needs transactions + constraints; Drizzle is typed and SQL-shaped |
| Local/test DB | PGlite (in-process Postgres) | Tests and local dev run with zero infrastructure; real Postgres in prod |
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
6. **Tick concurrency** (several server instances share one database): `tick()` takes a non-blocking lease in `job_leases` (3 min TTL, released when done), so one instance ticks at a time and the rest skip; the 2-minute odds-sync throttle lives on the same row. The lease only saves load. Correctness does not depend on it: every write the tick makes is idempotent on its own (bets settle via `UPDATE ... WHERE status = 'open'`; futures markets, contests, brackets, leagues and pools finalize under a row lock with a status check; system tournaments/pools are unique by `systemKey`; feed items and achievements have unique keys). Migrations run in one transaction behind `pg_advisory_xact_lock`, which also works through a transaction-mode pooler.
7. **Leaderboard**: SQL aggregate + `core` ranking rules; profit (month, weekly Mon–Sun ET, calendar year) and skill boards, each by league / following / group scope (ADR 0002 addendum, ADR 0007).

## Rate limits (Upstash)

`getLimiter()` (`server/rate-limit.ts`) returns an in-memory token bucket by default (dev/tests, per process). If `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` (or `KV_REST_API_URL` + `KV_REST_API_TOKEN`) are set it uses `lib/rate-limit-redis.ts`: the same bucket semantics in one atomic Lua script, using Redis `TIME` as the clock, keys `${prefix}:rl:${policy}:${key}` with a TTL of the time to refill. Prefix is `RATE_LIMIT_PREFIX` or `alg-${VERCEL_ENV ?? NODE_ENV}`, so staging and prod can share one database. Redis errors fail open to the in-memory limiter (logged). The Lua is tested against a real Redis when `REDIS_TEST_URL` is set.

## Guardrails in code

- No table, column or API represents real money, deposits, or withdrawals of coins.
- Subscription (later) touches only cosmetic/social/analytics entitlements — never wallet, odds or ranking. Enforced by keeping entitlements in a separate table that `core` betting/ranking functions never read.
- Healthy-play tooling (Phase 3) hooks into the place-bet flow.
