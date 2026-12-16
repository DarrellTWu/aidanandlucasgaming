# Architecture

Status: Phase 1 (MVP: bet & climb) in progress. Decisions are recorded in [`docs/adr/`](adr/).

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
                  settlement grading, bankroll/season rules, leaderboard scoring.
  db/             Drizzle schema, migrations, repositories, PGlite test harness.
  odds/           OddsProvider interface + SimulatedOddsProvider (fixtures, odds,
                  and results for fictional-but-realistic games).
docs/             Vision, principles, roadmap, ADRs.
```

Dependency direction: `web → db, odds, core`; `db → core` (types only); `odds → core`. `core` depends on nothing.

## Domain model (summary)

- **User** — account; age-gated (18+ attestation at sign-up for MVP).
- **Season** — a calendar month. Every user gets a fresh **wallet** per season.
- **Wallet** — play-money balance for one (user, season). Balance changes only through **ledger entries** (append-only): `season_grant`, `bet_stake`, `bet_payout`, `bet_refund`, `daily_topup`. The wallet also stores `granted` (total coins granted this season) and `lastTopUpDay`; `getWalletForDay` credits the fixed daily allowance (1,000/day, New York days; missed days accrue; mid-season joiners are backfilled) as `daily_topup` entries. The balance is a cached sum and must always equal the ledger sum.
- **Event** — a sporting fixture (league, home/away, start time, status, final score).
- **Market** — a priced proposition on an event: `moneyline`, `spread`, `total` (MVP) and `player_prop` (over/under on a player's stat, ADR 0004). Has **selections** with American odds and (for spread/total/props) a line.
- **Bet** — a slip of one or more **legs** (each leg = a selection at locked odds/line). Single = 1 leg, parlay = 2+ legs. Status: `open → won | lost | push | void`.
- **Leaderboard** — computed per season from wallets + bets (see ADR 0002).

All money amounts are **integer coins** (no fractions). Payouts round down.

## Key flows

1. **Place bet** (server action): validate slip with `core` (odds still current, event not started, stake ≥ min and ≤ balance) → in one DB transaction: insert bet + legs, insert `bet_stake` ledger entry, decrement wallet with a `CHECK (balance >= 0)` guard.
2. **Sync odds** (cron/route): provider → upsert events/markets/selections.
3. **Settle** (cron/route): provider results → `core.gradeLeg` / `core.settleBet` → in one transaction per bet: update status, insert `bet_payout`/`bet_refund`, credit wallet. Idempotent (a bet settles once).
4. **Leaderboard**: SQL aggregate + `core` ranking rules; season, weekly (Mon–Sun ET) and per-league views (ADR 0002 addendum).

## Guardrails in code

- No table, column or API represents real money, deposits, or withdrawals of coins.
- Subscription (later) touches only cosmetic/social/analytics entitlements — never wallet, odds or ranking. Enforced by keeping entitlements in a separate table that `core` betting/ranking functions never read.
- Healthy-play tooling (Phase 3) hooks into the place-bet flow.
