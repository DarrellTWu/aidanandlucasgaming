# Pools (survivor, pick'em, prop pick'em)

> **IN PROGRESS - verify against code after merge.** This page is written from `docs/FEATURES.md` and the draft `docs/adr/0006-pools.md` (read from another engineer's working branch; not present on this branch when written, 2026-12-16). No pool code was reviewed. Every number below is from the draft ADR and may change. Once pools merge, re-derive each value from the code and move constants into [tuning.md](tuning.md).

## What they are

Free, social pick formats from the feature catalog (FEATURES.md, verdict **Adopt**). Unlike contests, **nothing is staked**: no coins move, no wallet or ledger is touched, so pools cannot affect the season game, season leaderboards or bankroll inflation.

A pool is a league-scoped (NFL or NBA), time-boxed set of **rounds** in which entrants make picks and are ranked.

| Property | Draft value |
|---|---|
| Kinds | `survivor`, `pickem`, `prop_pickem` |
| League | One of NFL or NBA per pool |
| Visibility | `public` or `group` |
| Status | `open` -> `live` -> `final` (or `cancelled`) |
| Rounds | Derived, not stored. NFL: a Monday-Sunday New York week. NBA: a New York calendar day |
| Pick privacy | Others' picks hidden until their game starts (same rule as contests) |
| Grading | Reuses the bet grading rules (`gradeLeg`); pure rules in `packages/core/src/pools.ts` |
| Prizes | None; any later prize follows the Phase 3 experience program |
| Dark patterns | None by design: no streak pressure, no re-entry nags; a pool only shows rules and results |

## Formats (draft rules)

### Survivor

| Rule | Draft |
|---|---|
| Pick | One team to win per round (moneyline outcome, no spread) |
| Reuse | A team cannot be used twice by the same entrant |
| Elimination | A loss or a tie eliminates. A cancelled game survives and does not consume the team |
| No pick | No pick by the round's first kickoff = eliminated (stated up front on the pool page and next to the pick form) |
| Lock | A pick locks at its own game's start; editable before |
| Entry | Closes at the first kickoff of the first round |
| Winner | Last survivor. If everyone left is eliminated in the same round they co-win. If rounds run out, remaining entrants co-win |

### Pick'em

| Rule | Draft |
|---|---|
| Slate | All games of the league in a round |
| Pick | Winner against the spread, using the line shown at pick time (stored per pick; re-picking the same side keeps the original line) |
| Lock | Each pick locks at its game's start |
| Confidence mode (optional) | Unique points 1..N, N = games in the slate; score = sum of points on correct picks. Without it, score = number of correct picks |
| Pushes and cancelled games | Score 0 |
| Standings | Per round and cumulative; ties share rank |

### Prop pick'em

| Rule | Draft |
|---|---|
| Entry | 2 to 6 player over/unders from a round's board |
| Points (all picks must hit; any miss = 0) | 2 picks = 3, 3 = 5, 4 = 10, 5 = 20, 6 = 40 |
| Push or void (did not play, cancelled) | That pick drops out and the entry pays at the smaller size's tier; fewer than 2 remaining = 0 |
| Entry size | Frozen when its first game starts |
| Ranking | Total points over the pool |

## Operations (draft)

| Item | Draft |
|---|---|
| System pools | Created idempotently by the tick: "NFL Survivor" per season-month (`nfl-survivor:YYYY-MM`) and a weekly "NBA Pick'em" (`nba-pickem:<monday>`) |
| Group pools | Groups can create pools of any kind (members only), at most 5 active per user |
| Storage | `pools`, `pool_entries`, `pool_picks` (line locked at pick time, `slotKey` uniqueness, cached `result`) |

## Design notes for review

| Topic | Note |
|---|---|
| Skill vs luck | Pick'em and prop pick'em reward picking (calibration-friendly) rather than price; survivor is a long-tail elimination format and is luck-heavy |
| Volume | No stake, so no volume incentive. Confidence mode is the only place choice quantity matters |
| Coins | Zero coin flow, so zero economy risk. Rewards are recognition only |
| Tuning | Prop pick'em points table (3/5/10/20/40) is the main balance knob: from 3 picks up it doubles per extra pick (5, 10, 20, 40) while the chance of hitting every pick at about 50% each halves (1/8, 1/16, 1/32, 1/64), so expected points per entry shrink from 0.75 (2 picks) to 0.625 for 3 to 6 picks |
| Open questions | How pools show on profiles; whether pool finishes feed any rating; tie handling for survivor co-wins |
