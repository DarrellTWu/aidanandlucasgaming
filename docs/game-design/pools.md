# Pools (survivor, pick'em, prop pick'em)

Source of truth: `packages/core/src/pools.ts` (pure rules), `packages/db/src/repo/pools.ts` (storage, validation, tick), `apps/web/src/server/services.ts` (`ensureSystemPools`, `tick`), `apps/web/src/app/pool-actions.ts`, `docs/adr/0006-pools.md`. Tunables are in [tuning.md](tuning.md) section 10.

## What they are

Free, social pick formats. Unlike contests, **nothing is staked**: no coins move and no wallet or ledger is touched, so pools cannot affect the season game, season boards or bankroll inflation. There are no prizes and no coin rewards; a finished pool records a rank, a score and a won flag per entrant (`pool_entries.final_rank / final_score / won`) and nothing else.

A pool is a league-scoped (NFL or NBA), time-boxed set of **rounds** in which entrants make picks and are ranked.

| Property | Value |
|---|---|
| Kinds | `survivor`, `pickem`, `prop_pickem` |
| League | One of NFL or NBA per pool |
| Visibility | `public` (system pools) or `group` (members of that group only; also hidden from non-members' lobby and detail pages) |
| Status | `open` (before `startsAt`) -> `live` (from `startsAt`) -> `final`. `cancelled` exists in the type and is treated as over everywhere, but **no code sets it today** |
| Rounds | Derived from events, not stored. NFL: a Monday-Sunday New York week (key = the Monday, e.g. `2026-12-14`). NBA: a New York calendar day (key = the day). A round holds the pool league's events whose start falls inside the pool window. Label: "Week of Dec 14" (NFL) or "Mon, Dec 14" (NBA) |
| Grading | Reuses `gradeLeg` (same push/void rules as bets, see [betting.md](betting.md)). The tick stores `pool_picks.result` once the game is final or cancelled; everything shown can be recomputed from events plus picks |
| Pick privacy | Another entrant's pick is hidden until its game has started (or the pick is graded). Your own picks are always visible. Survivor "used teams" and history are masked the same way |
| Create | System pools by the tick; group pools by any member of the group from the group page. Creator is auto-joined if entry is still open |
| Limits | Name 1-60 characters; a user can have at most 5 open/live pools they created (system pools exempt); the window must end after it starts |
| Dark patterns | None by design: no streak pressure, no re-entry nags, no countdown prompts; a pool only shows rules and results |

### Joining (all kinds)

You must be able to see the pool (public, or a member of its group). Joining is idempotent. Refused when the pool is `final`/`cancelled` ("This pool is over."), when `now >= endsAt` ("This pool has ended."), and for survivor when `now >=` the first kickoff of the first playable round ("Survivor entry closed at the first kickoff."). Pick'em and prop pick'em accept entrants until the pool ends; earlier rounds simply score 0 for a late joiner.

## Survivor

| Rule | Value |
|---|---|
| Pick | One team to win per round: a **moneyline** pick on any not-yet-started game of the current round. Stored with market `moneyline`, side home/away, and the team name |
| Active round | The first round not yet resolved for every entrant still alive. Picks can only be made for it. Rounds with every game cancelled are skipped |
| Reuse | A team already used in an earlier round cannot be picked again. A cancelled game does not consume its team |
| Lock | A pick can be changed until **its own game** starts; after that it is locked. You may change to another unstarted game of the same round |
| Outcome of a round | Win: survive. Loss: eliminated ("Lost"). Tie (moneyline push): eliminated ("Tied (ties are out)"). Cancelled/void game: survive, team not consumed. Pending until the game is graded |
| No pick | No pick by the round's first kickoff (earliest non-cancelled game) = eliminated ("No pick before the first kickoff"). This is stated on the pool page and next to the pick form as a plain rule |
| Entry | Closes at the first kickoff of the first playable round |
| Winner | When one entrant is left (and there were at least two entrants) they win. If everyone still alive is eliminated in the same round they **co-win**. If the pool's rounds run out (`now >= endsAt` and every round resolved) the remaining entrants co-win. A lone entrant therefore wins only by outlasting every round |
| Finalization | When the state is finished, or the pool has ended and every event is final/cancelled with zero entrants. Rank = 1 + number of entrants who lasted strictly longer (winners tie at 1; equal elimination round shares a rank). Score = rounds survived (cancelled rounds count). `won` = winner |
| Display order | Winners, alive, then eliminated latest-first, then user id |

## Pick'em

| Rule | Value |
|---|---|
| Slate | All games of the league in a round (an NBA day, or an NFL week) |
| Pick | Home or away **against the spread**. The line is the spread selection's line at the time of the pick, stored on the pick. Re-saving the same side keeps the original line; switching sides takes the current line. Needs an open spread market, otherwise the save fails |
| Saving | One form per round replaces the entrant's picks for the unstarted games. Started games keep whatever pick they had; unpicked games score nothing. Each game can be picked once |
| Lock | Per game, at its start (or if it is no longer `scheduled`) |
| Confidence mode | Optional, chosen when a **group** pool is created (system NBA Pick'em has it off). Every pick in a save needs a unique whole number from 1 to N, N = number of games in that round (all games, including started ones). Score = sum of the confidence of correct picks. Without it, score = count of correct picks |
| Pushes, voids, cancelled games | Score 0 (a push still counts as a graded pick but not a correct one) |
| Standings | Cumulative across rounds, and per round. Order: score, then correct count; equal on both shares a rank (1,1,3). Entrants with no picks rank at 0 |
| Finalization | After the pool has ended, every event in the window is final/cancelled and every pick has a stored result. `won` = rank 1 with score above 0 |

## Prop pick'em

| Rule | Value |
|---|---|
| Entry | One entry per entrant per round: 2 to 6 player over/unders from that round's player-prop board (fewer can be saved as a draft). One side per player prop; prop markets must be open and the game not started |
| Points (every counting pick must hit; any loss = 0) | 2 picks = 3, 3 = 5, 4 = 10, 5 = 20, 6 = 40 |
| Push / void | A pushed or void pick (DNP, cancelled game) drops out and the entry pays at the smaller size's tier. Fewer than 2 remaining = void entry, 0 points |
| Freeze | The entry locks when **any** of its games has started; afterwards it cannot change (re-saving the identical entry is a harmless no-op). A draft under 2 picks that has locked is void |
| Standings | Total points over the pool; ties on points, then on entries won, share a rank. "Entries" counts won or lost entries (void and pending excluded) |
| Finalization | Same as pick'em. `won` = rank 1 with score above 0 |

Balance note: from 3 picks up the points double per extra pick while the chance of hitting every pick at roughly 50% each halves, so expected points per entry at a fair coin are 0.75 (2 picks), 0.625 (3-6 picks). Larger entries are a variance choice, not a free edge.

## Windows and system pools

| Item | Rule |
|---|---|
| System NFL Survivor | One per season-month, key `nfl-survivor:YYYY-MM`, named "NFL Survivor - <Month>". Created when an NFL game that is not cancelled starts after now and before month end. Starts at the beginning of the first such round; ends at the later of month end and that round's end (so the last NFL week finishes) |
| System NBA Pick'em | One per New York week (Mon-Sun) for this week and next, key `nba-pickem:<monday>`, named "NBA Pick'em - week of Dec 14", when an NBA game exists in that week (not earlier than 24 hours before now). Window = the whole week |
| Idempotency | Keyed by `systemKey`; the tick looks at events from 1 day back to 9 days ahead |
| Group pool windows | Preset `week` = from the start of today (NY) for 7 days; `month` = from the start of today to the end of the NY month. Survivor pools instead start at the first round that has not kicked off (entry open) and end at the later of the preset end and that round's end. If no game is available the form says to try later |
| Lobby | Featured = open/live system pools (up to 50), Group = open/live pools of your groups (50), Mine = pools you entered, any status (50). A group page lists its latest 30 pools |
| Tick order | Sync odds, settle bets, flagship tournaments, contests, system pools, refresh stats of started events, then `tickPools`: grade picks, open -> live, finalize. Safe to repeat |

## Design notes for review

| Topic | Note |
|---|---|
| Skill vs luck | Pick'em and prop pick'em reward picking, not price. Survivor is a long-tail elimination format and is luck-heavy, with a real strategy of saving strong teams |
| Volume | No stake, so no volume incentive. Confidence mode is the only place the amount of choice matters |
| Coins | Zero coin flow, so zero economy risk. Rewards are recognition only |
| Not done | No survivor re-buy, no pool invites outside groups, in-app notifications only (no push or email), no pool-based badges or ratings, nothing from pools feeds the activity feed or achievements |
| Open questions | How pools show on profiles; whether pool finishes feed any rating; whether `cancelled` should ever be set (for example when nobody entered) |
