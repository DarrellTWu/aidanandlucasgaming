# Brackets and leagues

Source of truth: `packages/core/src/brackets.ts`, `packages/core/src/leagues.ts`, `packages/db/src/repo/brackets.ts`, `packages/db/src/repo/leagues.ts`, `apps/web/src/server/services.ts` (`tick`), ADR 0009. Every match is a duel contest ([contests.md](contests.md)): same 1,000-coin isolated bankroll, same outcome rules (higher final bankroll wins; a bettor beats a non-bettor; equal or neither bet is a draw), same pick privacy. Matches move duel ratings (Elo). Free, no prizes.

## Knockout brackets

| Rule | Value |
|---|---|
| Size | Up to 4, 8 or 16 players (`BRACKET_SIZES`); starts with 3 or more (`BRACKET_MIN_ENTRANTS`) |
| League and cadence | NBA: a round per New York day. NFL: a round per 7-day span (offered start Mondays) |
| First round start | Creator picks from the next 3 days (NBA, from tomorrow) or next 3 Mondays (NFL) |
| Entry | Group-only (members of the group) or invite link (`?invite=code`). Creator is entered. Joins close at start |
| Start | Creator can start any time before the first round with 3+ players; otherwise the tick starts it when the first round begins (cancelled with fewer than 3) |
| Seeding | By duel rating, highest = seed 1; equal ratings ordered by a hash of (bracket id, user id) |
| Byes | Field rounds up to a power of two; the top seeds get the byes. Standard order (8: 1v8, 4v5, 2v7, 3v6) |
| Match | A duel over the round's window (games that **start** in it count), created by the tick once both players are known and the window has begun |
| Advancement | Duel winner advances. A draw sends the **higher seed** through. Late-settling earlier rounds push later rounds to the next window that has not ended |
| Champion | Winner of the last match; feed item `bracket_champion` |
| Limit | 3 open/live brackets per creator (`MAX_ACTIVE_BRACKETS_PER_USER`) |

## Group leagues

| Rule | Value |
|---|---|
| Season | A calendar month (New York); the schedule is that month's Mondays still in the future at creation (30 minutes lead), at least 2 (`LEAGUE_MIN_WEEKS`). Create for this or next month |
| Roster | Group members opt in until the first Monday; creator is in. 2 to 16 members (`LEAGUE_MIN_MEMBERS`, `LEAGUE_MAX_MEMBERS`); locks at the first Monday (cancelled below 2) |
| Regular season | Mon to Sun weeks. Circle-method round robin over a hash-shuffled roster: each pair meets once per cycle; odd roster: one bye per week, rotating (one each per cycle). Cycle repeats if there are more weeks than a cycle |
| Standings | Wins, then fewer losses, then draws, then total contest profit (final score minus bankroll over league duels), then a stable hash. Byes count for nothing. Regular season only |
| Playoffs | With 4+ members (`LEAGUE_PLAYOFF_MIN_MEMBERS`) the last Monday's week is playoffs: top 4, semifinals 1v4 and 2v3 Monday to Wednesday (`LEAGUE_SEMI_DAYS` = 3), final Thursday to Sunday. Draw: higher seed. Fewer than 4 members: that week is regular season and the standings leader is champion |
| Champion | Final winner (or standings leader); feed item `league_champion` |
| Limit | 1 open/live league per group (`MAX_ACTIVE_LEAGUES_PER_GROUP`) |

## Achievement candidates (not built)

Bracket Champion, League Champion, Undefeated Regular Season, Giant Killer (win a bracket match as a 5+ seed underdog on score).
