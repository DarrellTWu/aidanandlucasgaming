# Contests: duels and tournaments

Source of truth: `packages/core/src/contests.ts`, `packages/db/src/repo/contests.ts`, `apps/web/src/server/services.ts` (`ensureSystemTournaments`, `tick`), `apps/web/src/app/contest-actions.ts`, ADR 0005.

A **contest** is a time-boxed competition in which every entrant gets the same isolated bankroll and the best final score wins. Free to enter, no prizes yet (badges and profile history only; flagship prizes wait on the Phase 3 prize program).

## Shared rules

| Rule | Value |
|---|---|
| Bankroll | 1,000 coins per entrant, separate contest wallet (ledger `contest_grant`) |
| Isolation | Contest coins never touch the season wallet; every season query excludes contest wallets and bets |
| Stake rules | Same slip rules and `MIN_STAKE` (10); no allowance, no top-up |
| Eligible bets | Every leg's game must **start inside [startsAt, endsAt)** and match the league filter (NBA, NFL or all). Errors: `ineligible_leg`, `contest_closed`, `not_entered`, `contest_not_found` |
| Score | `balance + open stakes at cost` (the final balance once everything settles) |
| Played | Must have placed at least one bet (any status). Non-bettors are "did not play" and rank last with no rank |
| Ties | Share a rank (1, 2, 2, 4); display order only breaks by name then id |
| Pick privacy | Your picks are always visible to you. Others' picks are visible once the bet is settled or the game has started; open picks on unstarted games are masked server-side |
| Status flow | `pending` (duel awaiting acceptance) -> `open` -> `live` -> `final`, or `cancelled` |
| Finalization | Once `now >= endsAt` **and** no entrant has an open bet, in one transaction: record each entry's final rank/score/played flag; for duels also the winner and Elo. Idempotent. The tick does not wait on games nobody bet on |
| Season id of a contest wallet | The season containing `startsAt` (informational) |

Status transitions on the tick (`nextContestStatus`): a `pending` duel whose `startsAt` has passed is cancelled (expired); `open` becomes `live` at `startsAt`; `live` becomes `final` after `endsAt` with nothing open.

## Time windows

Presets used by the challenge and group-tournament forms (`contestWindowFor`, all New York time; only games that **start** in the window count):

| Preset | startsAt | endsAt |
|---|---|---|
| Tonight | 6 PM today, or now + 30 minutes if that is later | 6 AM tomorrow |
| This weekend | Saturday 12 AM (or now + 30 min if already under way) | Monday 12 AM |
| Next 7 days ("week") | now + 30 minutes | 7 x 24 hours later |

`CONTEST_LEAD_MS` = 30 minutes: the minimum lead time so an invited or open duel can still be accepted. A duel must start in the future.

## Duels (1 v 1)

### Lifecycle

| Step | What happens | Who | Failure |
|---|---|---|---|
| Create | Challenger picks a window and league, optionally names an opponent by display name. Status `pending`; challenger is entered and gets 1,000 | Challenger | Cannot challenge yourself; unknown opponent; window not in the future; max 10 unanswered challenges |
| Visibility | Named opponent -> `invite` (only they may accept). No opponent -> `public` open challenge (anyone but the challenger) | | |
| Accept | Opponent enters, gets 1,000; duel becomes `open` | Invited player (or anyone, for open) | Not accepted after `startsAt`; own challenge; someone else's invite; already full (`full`) |
| Decline / withdraw | Invited player declines, or challenger withdraws, a pending duel -> `cancelled` | | |
| Expire | Still `pending` at `startsAt`: cancelled by the tick (sets `finalizedAt`). A declined duel is also cancelled with `finalizedAt` set (fixed 2026-12-16) | System | |
| Live | `open` -> `live` at `startsAt`; both bet within the window | | |
| Final | After `endsAt` with no open bets: winner, ranks, Elo | System | |

Max entrants is 2. Names are auto-generated (`"Tonight NBA duel"`, `"This weekend duel"`, `"Next 7 days duel"`).

### Outcome rules (`duelOutcome`)

| Case | Result |
|---|---|
| Both played, different final scores | Higher score wins |
| Both played, equal scores | Draw |
| Exactly one played | The one who bet wins, **even if they lost money** and the other kept all 1,000 |
| Neither played | Draw |

A draw leaves `winner_user_id` null with status `final`. A duel that somehow finalizes without exactly two entrants is cancelled.

A consequence worth knowing: placing one 10-coin bet and sitting on about 990 is a valid low-variance duel strategy; it can only lose to an opponent who finishes higher.

### Elo and tiers

| Parameter | Value | Code |
|---|---|---|
| Starting rating | 1,200 | `ELO_START` |
| K factor | 32 | `ELO_K` |
| Expected score | `1 / (1 + 10^((opp - me) / 400))` | `eloUpdate` |
| Update | `delta = round(32 x (S - expected))`, applied with opposite signs (zero-sum). S: win 1, draw 0.5, loss 0 | |
| Stored | `duel_ratings`: rating, wins, losses, draws. A player with no duels reads as 1,200 | |

Examples: equal 1,200 v 1,200: winner +16, loser -16; a draw between equals changes nothing. 1,200 beats 1,400: +24 / -24. 1,400 beats 1,200: +8 / -8. Four straight wins over 1,200-rated opponents takes a new player to 1,260.

| Tier | Rating |
|---|---|
| Bronze | below 1,150 |
| Silver | 1,150 to 1,249 (new players start here at 1,200) |
| Gold | 1,250 to 1,349 |
| Platinum | 1,350 to 1,499 |
| Diamond | 1,500 and above |

Tier is derived from rating, never stored. Four straight losses from 1,200 against equals drops a player to Bronze; four straight wins reaches Gold. There is no promotion/relegation or seasonal rating reset yet (FEATURES.md lists it for later).

### Matchmaking

| Mechanism | Detail |
|---|---|
| Incoming | Challenges addressed to you that are still pending and in the future |
| Open challenges | Pending, no invited user, not yours, starting in the future. Sorted by **rating distance to you** (ascending), then earliest start, then id. No cap on list size, no rating gate on acceptance |
| Direct | Challenge anyone by exact display name (case-insensitive) |

### Limits

| Limit | Value |
|---|---|
| Unanswered (pending, future) challenges per creator | 10 |
| Create rate | 10 burst, refill 10 per hour per user (`contestCreate`) |
| Accept / decline rate | 20 burst, 20 per 10 minutes (`contestAccept`) |
| Contest name | 1 to 60 characters |

## Tournaments

### System (flagship) schedule

Created by the tick (`planSystemTournaments`, `ensureSystemTournaments`), public, idempotent by `systemKey`, free entry, no entrant cap, bankroll 1,000.

| Tournament | Games included | Window | Key | Horizon |
|---|---|---|---|---|
| **NBA Night** | NBA games starting 6 PM or later (New York) on a calendar day | First start to **last start + 3 hours** | `nba-night:YYYY-MM-DD` | Today and the next 2 days |
| **NFL Sunday Open** | All NFL games starting on that New York Sunday | First start to **last start + 3.5 hours** | `nfl-sunday:YYYY-MM-DD` | This week's and next week's Sunday |

A tournament is only created while its first game is still in the future, so a missed tick can mean a missed tournament. Events are read from the database for the next 9 days (`ensureSystemTournaments`), and events are synced up to 7 days ahead.

In the simulated schedule: NBA Night every night (four games), NFL Sunday Open each Sunday (five games: noon x2, 3:25 PM x2 and 7:15 PM, winter time). Thursday-night NFL has no flagship tournament. Because a tournament's `startsAt` is its first game, entry effectively closes at first kickoff.

### Entry

| Rule | Detail |
|---|---|
| Open to | Public tournaments: everyone. Group tournaments: members only. `invite` visibility: not enterable |
| Window for entry | While `open` or `live` and before `endsAt`. **Late entry** is allowed after `startsAt` until the first eligible game starts; then closed |
| Capacity | `maxEntrants` null for tournaments (unlimited); `full` error if ever set |
| Idempotent | Joining twice returns the existing entry |
| Rate | 30 burst, 30 per 10 minutes (`contestJoin`) |

### Ranking and results

Rank by final score as in Shared rules. Each entry stores `final_rank`, `final_score`, `played`. The profile shows the latest 8 finishes (rank of N entrants, or "did not play"). No rating is attached to tournaments.

### Group tournaments

Any group member can create one for their group with a window preset and league filter: visibility `group`, entry restricted to members, same 1,000 bankroll. Limit: **5 active (open or live) tournaments per creator**. Shares the `contestCreate` rate limit. The group page lists the group's 30 most recent tournaments. Public lobby shows up to 100 open/live tournaments, flagship first.

## Not built yet

Knockout brackets and group weekly-matchup leagues (compose duels; ADR 0005 consequences); notifications for challenges; flagship prizes; seasonal rating resets or promotion/relegation; contest rematches.
