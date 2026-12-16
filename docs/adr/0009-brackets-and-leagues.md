# ADR 0009: Knockout brackets and group leagues

**Context:** ADR 0005 promised that knockout brackets and "fantasy-style" group leagues would compose duels. This ADR fixes the data model, scheduling and tie rules. Rules and knobs live in `docs/game-design/brackets-and-leagues.md` and `tuning.md`.

## Decision

**Matches are duels.** Every bracket match and league matchup is an ordinary duel contest (ADR 0005) created by the tick with both players already entered, status `open`/`live` (never `pending`; nobody has to accept). `contests` gains nullable `bracket_id` and `league_id` links so a match can be recognised and shown with its bracket or league. Duel outcome rules (`duelOutcome`), contest bankroll, isolation, pick privacy and Elo all apply unchanged; bracket and league matches therefore move duel ratings.

### Knockout brackets
- Table `brackets` (league NBA or NFL, cadence derived from it: NBA daily, NFL weekly; max entrants 4, 8 or 16; `first_round_starts_at`; status `open` -> `live` -> `final`, or `cancelled`), `bracket_entries` (seed written at start) and `bracket_matches` (one row per slot of the whole tree, created at start; round, slot, both users and seeds, window, `contest_id`, winner, `decided_by` = `score` | `seed` | `bye`).
- **Entry:** group-only (members of the group) or invite link (`?invite=<code>`). The creator is entered automatically. The creator can start the bracket (needs 3+ entrants) any time before the first round begins; if they do not, the tick starts it at `first_round_starts_at` (cancelling it with fewer than 3). Joins close at start.
- **Seeding:** duel rating (Elo), highest first; equal ratings are ordered by a deterministic hash of (bracket id, user id), a stable "random" tiebreak. The field is rounded up to the next power of two; the top seeds get the byes. Standard bracket order (1v8, 4v5, 2v7, 3v6 for eight) so seeds 1 and 2 can only meet in the final.
- **Rounds:** each round is one duel window (a New York calendar day for NBA, a Monday-Sunday week for NFL). Round r nominally runs in period `first + r`. The tick creates a match's duel once both players are known and its window has begun. If the previous round settled so late that a window has already ended, the match moves to the next period that has not ended (later rounds shift with it).
- **Advancement:** a match is decided when its duel finalizes: the duel winner advances. A draw (equal score, or neither bet) sends the **higher seed** forward. Byes advance at start. The last match's winner is champion; a `bracket_champion` feed item is recorded.

### Group leagues
- Table `leagues` (belongs to a group; league filter all/NBA/NFL; `month_id`; `starts_at` = first Monday of the schedule; status `open` -> `live` -> `final`, or `cancelled`), `league_members`, `league_matches` (stage `regular` | `semi` | `final`).
- **Calendar month:** the schedule is the Mondays (New York) of the chosen month that are still in the future. At least 2 are needed. Group members opt in until the first Monday; the roster locks then (2+ members, else cancelled).
- **Regular season:** each week (Mon-Sun NY) members are paired by the circle-method round robin over a deterministically shuffled roster, so each pair meets once per cycle. With an odd roster one member has a bye each week and the byes rotate (each member gets one per cycle). Byes count as nothing in the standings.
- **Standings:** wins, then fewer losses, then draws, then total contest profit (sum of final score minus bankroll over the player's league duels), then a deterministic hash.
- **Playoffs:** with 4+ members the last Monday's week is the playoff week; otherwise it is another regular week and the standings leader is champion. Top four: semifinals 1v4 and 2v3 run Monday to Wednesday, the final runs Thursday to Sunday. A drawn playoff duel goes to the higher seed. Semis are created once the regular season is fully decided; the final once both semis are.
- **Feed:** `league_champion` item for the winner.

### Operational
- `tickBrackets` and `tickLeagues` run in `tick` after `tickContests`, one transaction (row lock on the bracket/league) per run, idempotent.
- Limits: 3 active brackets per creator, 1 active league per group, leagues cap at 16 members.

## Consequences
- Contest and duel lists now include bracket/league matches for their players; the contest page links back to the parent.
- A late-settling previous round can delay the next round's duel; its window still starts on the calendar boundary, so games before creation are the only ones lost (the tick runs on every page load).
- Achievements ("Bracket champion", "League champion") are candidates only, not built here.
