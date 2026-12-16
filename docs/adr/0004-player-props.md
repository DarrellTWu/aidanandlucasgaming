# ADR 0004 — Player props

Status: accepted (Phase 2). Extends the domain contract in `packages/core/src/types.ts`.

## Decision: one generic `player_prop` market type

We add a single `MarketType` value, `player_prop`, plus two fields on a market and on a bet leg:
`propType` (`points` | `pass_yds` | `rush_yds`) and `playerName`. Selections are `over` / `under` with a `line`,
exactly like `total`.

Alternatives considered: one market type per stat (`player_points`, `player_pass_yds`, `player_rush_yds`). That
needs a Postgres enum migration, a `gradeLeg` case and UI label per stat, and still needs a player name field.
With the generic type a new stat (rebounds, receptions) is one entry in `PropType`, the per-league table in
`core/props.ts`, and the provider; no new enum value, grading branch or schema change (`prop_type` is `text`,
typed in TypeScript).

## Model
- **Market**: `type = player_prop`, `propType`, `playerName`. One market per (event, stat, player).
- **Leg**: the prop and player are copied onto the leg at placement, like odds and line, so grading and display do
  not depend on the market row surviving.
- **Results**: `SportEvent.playerStats?: PlayerStatLine[] | null`, where a line is
  `{ playerName, team: "home" | "away", stats: Partial<Record<PropType, number>> }`. The provider fills it only
  when the event is final. Stored as `events.player_stats` (jsonb): it is always read and written whole with the
  event, never queried by player, so a table would add joins for nothing. A later snapshot without stats never
  overwrites stored stats.
- **Grading** (`gradeLeg`): over/under against the player's final stat, equal to the line is a push.
  Event cancelled: `void`. Event final but `playerStats` not yet available: `null` (bet stays open). Stats
  available but the player or stat is missing (did not play): `void` (stake refunded). A malformed prop leg is `void`.

## Schema (migration `0002_player_props`)
- `market_type` enum gains `player_prop`; `markets` gains `prop_type`, `player_name` (both null or both set, by check).
- The old `unique(event_id, type)` could not allow several props per event. It is replaced by two partial unique
  indexes: `(event_id, type)` where `prop_type is null` (one of each game line) and `(event_id, prop_type,
  player_name)` where `prop_type is not null`. The predicates use `prop_type`, not the new enum value, because a
  value added with `ALTER TYPE ... ADD VALUE` cannot be used in the same migration transaction.
- `bet_legs` gains `prop_type`, `player_name`; `events` gains `player_stats`.

## Slip rules
No same-game parlays in the MVP, so `duplicate_event` applies to props too: a prop plus a game line (or two props)
on one event cannot be combined. A single prop bet is fine, and props on different events can be parlayed. The bet
slip UI already keeps one pick per event.

## Simulated provider
Fictional players only, deterministic from (seed, league, team). NBA: 3 players per team (`points`). NFL: a
quarterback (`pass_yds`) and a running back (`rush_yds`). The expected stat scales with the team's expected score;
the line is `floor(expected) + 0.5` (no pushes); prices are -110/-110, -115/-105 or -105/-115. Final stats follow
the team's simulated score (a blowout or shootout lifts its players) plus noise, and NBA teammates' points never
exceed the team's score. Props are listed with the other markets (open, suspended, settled with the event).
