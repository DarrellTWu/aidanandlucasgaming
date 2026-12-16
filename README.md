# Aidan & Lucas Gaming

> **Note:** "Aidan & Lucas Gaming" is a **placeholder name**. Once the product is further along, we'll develop a proper brand designed to maximize engagement.

**A play-money sportsbook that is so fun it makes real-money gambling unnecessary.**

Named for Aidan and Lucas, who we want to grow up in a world with fewer hostile money and psychological traps.

## Mission

**Maximize player engagement.** Every bet someone places on our platform is a bet that is not gambled away for real money. The more people we pull into a game they love, the more harm we displace.

Success is measured by:
- the number of **engaged users** on the platform,
- how much **time** they spend on it,
- how many **new people they bring into the circle**.

It is **not** measured primarily by subscriptions or revenue. Revenue exists to keep the mission sustainable, not to be the goal.

## The problem

Legalized, hyper-accessible online sports betting has been optimized for engagement and extraction. It costs young men — especially vulnerable young adults — enormous amounts of money and does real psychological damage. The thrill people are chasing (stakes, rivalry, wild parlays, prop bets, being *right* about a game) is legitimate. The cost structure is not.

## The idea

Take everything that makes modern sportsbooks compelling and rebuild it as a conventional **online game** with conventional **game economics**:

- **No real money is ever wagered.** Play money only, with no cash-out and no real-money deposits.
- **It is possible to win.** Success is measured in standing, not in dollars lost.
- **It's cheap or free.** There will be a **free tier** to maximize reach, plus an optional simple, flat subscription — never thousands of dollars. The business model is not aligned with players losing.
- **Prizes feel better than money**: sports experiences, meeting players, and other things money can't easily buy, awarded to leaderboard leaders.

The product bet: the excitement of sports betting comes from stakes, social proof, and skill expression — not from the money itself. Give people those things without the financial ruin.

## Core product pillars

1. **Full-fidelity betting experience** — moneyline, spreads, totals, props, live betting, parlays, same-game parlays, teasers, and the wild long-shot bets, with realistic odds and slips.
2. **Leaderboards** — monthly season, weekly, sport-specific (NBA/NFL) and friends/groups boards today; an all-time board is not built. Rankings are the primary reward loop, alongside duels, tournaments, pools and badges (see the loops below).
3. **Real prizes for leaders** — experiences and access, not cash.
4. **Honest economics** — a free tier plus one simple subscription, with no pay-to-win. Play-money bankroll rules are designed so skill (calibration, price discovery, "skin in the game" in the sense of reputation and standing) is rewarded over luck and over spending.

## Philosophy

The creator is rationalist-adjacent and values what prediction markets get right: opinions are judged by how much someone will stake on them, prices aggregate information, and calibration beats confidence. This project keeps that — scoring and leaderboards should reward being *well-calibrated and right*, not merely lucky. At the same time, it takes seriously what hyper-accessible gambling has done in practice, and refuses to replicate its harms.

## Scope

- **Now:** core sports betting (play money, leaderboards, free tier + subscription).
- **Later:** broader prediction-market activities (politics, economics, culture, etc.).

## Status

A working MVP plus the Phase 2b features (duels and tournaments, survivor / pick'em / prop pick'em pools, tail/fade, activity feed, reactions, follows, badges, season recap) runs **locally**; it is **not deployed** yet (no hosted database, hosting, real odds feed or legal review; odds are simulated). See [`docs/STATUS.md`](docs/STATUS.md), [`docs/ROADMAP.md`](docs/ROADMAP.md) and [`docs/PRINCIPLES.md`](docs/PRINCIPLES.md). How the game works (economy, betting, ranking, contests, tuning knobs): [`docs/game-design/README.md`](docs/game-design/README.md).

## How the game loops fit together

Coins only flow in the season game (daily allowance in, bets out and back). Everything else is isolated from the season wallet, so nothing earned elsewhere can inflate standings.

```mermaid
flowchart LR
    A[Daily coins] --> B[Season betting] --> C[Boards: season, week, league, group]
    B -->|settled bets| F[Activity feed + badges]
    D[Contests: duels, tournaments<br/>own 1,000 bankroll] --> E[Duel rating, finishes]
    P[Pools: picks only, no coins] --> S
    C --> S[Social: groups, follows, profiles, recap]
    E --> S
    F --> S
    S -->|tail / fade, invites, challenges| B
    S --> D
```

Details, numbers and tuning knobs: [`docs/game-design/README.md`](docs/game-design/README.md).

## Local demo

```sh
pnpm install
pnpm --filter web seed   # demo players and backdated bets; stop `pnpm dev` first
pnpm dev                 # then open http://localhost:3000
```

Go to `/sign-in` and sign in as **SharpShooter22** with email `sharpshooter22@seed.test` and password `password123`
(sign-in uses email; the other demo players use `<displayname>@seed.test`, lowercased). Then check `/leaderboard`.

Re-running the seed is safe: existing demo players are skipped. To start over, delete `apps/web/.data`.
