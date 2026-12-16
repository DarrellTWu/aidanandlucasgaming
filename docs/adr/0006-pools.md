# ADR 0006 — Pools (survivor, pick'em, prop pick'em)

**Context:** FEATURES.md adopts three pick-based formats: survivor/eliminator, pick'em (with optional confidence) and player-prop "more/less". Unlike contests (ADR 0005) nothing is staked: no coins move, no wallet is touched. They are free, social, and cannot affect the season game or leaderboards.

## Decision
A **pool** is a league-scoped, time-boxed set of rounds in which entrants make picks and are ranked.

- `pools`: id, kind (`survivor` | `pickem` | `prop_pickem`), name, league (`NFL` | `NBA`), createdBy (null = system), groupId (nullable), visibility (`public` | `group`), startsAt, endsAt, status (`open` -> `live` -> `final` | `cancelled`), options (`{confidence?: boolean}`), systemKey (idempotency), plus final results on entries.
- `pool_entries`: (poolId, userId), joinedAt, finalRank / finalScore / won, written once at finalization.
- `pool_picks`: one row per pick: poolId, userId, roundKey, eventId, marketType, side, **line locked at pick time**, prop fields, team, confidence, `slotKey` (unique per pool+user: `round:<key>` survivor, `event:<id>` pick'em, `market:<id>` props), `result` (cached grade).
- **Rounds** are derived, not stored: NFL = a Monday-Sunday week in New York; NBA = a New York calendar day. A round holds the pool league's events inside the pool window.
- **Grading** reuses `gradeLeg`; the pure rules live in `packages/core/src/pools.ts`. The tick persists `pool_picks.result` and finalizes pools; it is idempotent. Everything displayed is re-derivable from events + picks.

### Survivor
Each round, an alive entrant picks one team to win (moneyline outcome; no spread). A team cannot be reused by that entrant. Loss or tie eliminates; a cancelled game survives (and does not consume the team). **No pick by the round's first kickoff = eliminated** — the rule is stated up front on the pool page and next to the pick form, as a plain rule, never a countdown nag. A pick locks at its own game's start; before that it can be changed. Entry closes at the first kickoff of the first round. Last survivor wins; if every remaining entrant is eliminated in the same round they co-win; if the pool's rounds run out, remaining entrants co-win.

### Pick'em
A slate = all games of the league in a round. Pick a winner against the spread using the line shown at pick time (stored per pick; re-picking the same side keeps the original line). Each pick locks at its game start. Optional confidence mode: unique points 1..N (N = games in the slate); score = sum of points on correct picks, otherwise a count of correct picks. Pushes and cancelled games score 0. Standings per round and cumulative; ties share rank.

### Prop pick'em
An entry = 2-6 player over/unders on a round's board. Fixed points table (all picks must hit, any miss = 0): 2 picks = 3, 3 = 5, 4 = 10, 5 = 20, 6 = 40. A push (or void: DNP/cancelled) drops that pick and the entry pays at the smaller size's tier; fewer than 2 remaining = 0. The entry's size freezes when its first game starts. Ranked by total points over the pool.

### Operations
- System pools, created idempotently by tick: "NFL Survivor" per season-month (`nfl-survivor:YYYY-MM`) and a weekly "NBA Pick'em" (`nba-pickem:<monday>`). Groups can create pools of any kind (members only, max 5 active per user).
- Others' picks stay hidden until their game starts (same rule as contests).
- No dark patterns: no streak pressure, no re-entry nags; a pool only ever shows rules and results. Prizes, if any, follow the Phase 3 experience program.

## Consequences
- Pools never touch wallets, so they need no ledger and cannot create bankroll inflation.
- Knockout brackets / playoff bracket challenges can reuse `pool_picks` with a new kind later.
