# ADR 0010 — Healthy-play tools: own-data activity summary, self-set limits, breaks, reminders, reality check

Status: accepted (built 2026-12-16). Implements the "healthy-play" commitment in `docs/PRINCIPLES.md` (wellbeing wins any
conflict with engagement) and the FEATURES.md "Healthy-play tools" row (Phase 3). Play money only; none of this changes odds,
bankroll or ranking, and no tool here is ever a prompt to bet more.

## Context
The product's mission is to out-compete real-money gambling on engagement, which only holds if it is a healthier
place to spend time. People should be able to see how they spend that time and set their own guardrails without
having to ask. We also have an open principle question: how do we measure engagement without dark patterns?

## Decisions

### Principles for every tool here
- **Opt-in and self-directed.** Limits and breaks are things the player chooses. We set no limits on anyone by default (the
  existing +1,000/day allowance already means nobody is out for good), and nothing here is a quota.
- **Calm copy.** No guilt, no countdowns, no streak language, no red alarms, no "you're about to lose". A refusal says what
  happened and when it ends. Every message is plain and kind.
- **Never a nudge to bet.** The reality check and the reminder link only to the player's own limits/break controls.
- **Own data only.** Time on site is measured by our own throttled ping into our own database, shown to the player. No
  third-party analytics, no tracking pixels, no data sent anywhere else.
- **Enforced on the server.** UI is a convenience; every placement path checks before it writes.

### 1. Activity (`user_activity_days`)
- One row per (user, New York day): `first_seen_at`, `last_seen_at`, `active_seconds`. Migration `0007_healthy_play`.
- A client component pings `POST /api/activity/ping` about once a minute while the tab is visible. The server **throttles to one
  counted ping a minute** (pings under ~59 s after the last accepted one are dropped; the guard is in the database transaction, not the
  client). Credit per accepted ping: the gap since the previous one if it is at most 5 minutes (`ACTIVITY_IDLE_GAP_SECONDS`), otherwise a
  new visit and one minute (`ACTIVITY_VISIT_CREDIT_SECONDS`). So a tab left open and idle stops counting after the first missed minute, and
  a quick visit counts as about a minute. This is an estimate and is labelled "approx." everywhere.
- Signed-out visitors are not tracked.

### 2. "Your play" summary (on /me)
This week (Monday to Sunday, New York time): time on site (approx.), today's time, bets placed (a round robin counts as one), coins staked
and realized net of settled/closed bets (payout minus stake, bets that settled this week). **Season bets only**; contest bets use their own
wallets and are not mixed into a season summary. Plain stats, no colour judgement, no comparison to other players.

### 3. Self-set limits (`user_play_settings`)
- **Daily bet limit** (`DAILY_BET_LIMIT_MIN..MAX`, 1 to 500) per New York day. Counts **every** placement including contest-wallet bets
  and tails/fades; a round robin counts as one. Reaching it refuses the next placement until the next New York day. It can be changed
  or removed at any time (a limit is a tool for the player, not a lock; only breaks are irreversible, see below).
- **Daily time reminder** in minutes (`REMINDER_MINUTES_MIN..MAX`, form offers 30..240). See 5.
- **Take a break**: 24 hours, 7 days or 30 days (`BREAK_OPTIONS_HOURS`). While on a break, **placing any bet, entering a contest (tournament join, duel
  create/accept), joining a pool and saving pool picks are refused server-side** with a kind message naming the end time. Browsing is untouched,
  open bets keep playing out and settling, and **closing a bet is allowed** (it reduces exposure, it is not a placement).
  A break **cannot be shortened or lifted once set**; it can be **extended** (choose a longer option: the new end is that long from now). Asking for
  something that would end earlier is refused and the existing end time is kept. Rationale: a break the player can cancel in a bad moment is not a break.
  Saving limits never alters a break.

Enforcement points (all server-side):
- Bets: `betPlacementRefusal` (`apps/web/src/server/health-services.ts`) is the first check in `placeBetForUser` (season, contest wallet, tail/fade),
  `placeSgpForUser`, `placeTeaserForUser`, `placeRoundRobinForUser`, `placeLiveBetForUser`, `placeFutureForUser`. Refusal codes `on_break` / `daily_limit`
  surface through the existing result shape and show in the slip.
- Contest entry and pools: `assertNotOnBreak` in `packages/db/src/repo/health.ts`, called inside `joinContest`, `createDuel`, `acceptDuel`, `joinPool`,
  `saveSurvivorPick`, `savePickemPicks`, `savePropPicks`; throws `PlayLimitError` (mapped to the player's message by the actions). It lives in the
  db layer so any current or future caller of those functions is covered.
- Declining a duel, leaving a group, closing a bet and browsing are never blocked.

### 4. Time reminder banner
If a reminder is set and today's time on site has reached it, a calm banner shows on every page: "You've played about N minutes today. Want to take a break?"
with "Take a break" (to the limits section on /me) and "Dismiss". Dismissal is stored per New York day (`reminder_dismissed_day`), so it appears **at most
once a day**. Changing the reminder setting re-arms it for the day. No countdown, no repeated nagging.

### 5. Reality check after a big loss
If the player's realized net on season bets that settled **today** (New York) is a loss of at least `REALITY_CHECK_LOSS_FRACTION` (0.5) of
`SEASON_START_BANKROLL` (so 5,000 coins), a calm card shows on the board once (dismissed per day: `reality_check_day`) with the week summary and a link
to limits. It does not mention odds, today's slate, or any way to win it back. Thresholds are tunables in `packages/core/src/tuning.ts`.

### 6. Slip polish
Placeholders in the slip summaries ("-") are replaced with plain text ("6 parlays x stake", "Enter a stake", "Add picks to price").

## Consequences
- New tables `user_play_settings`, `user_activity_days`; one 1/min write per active user (cheap; one row per day).
- Limits and breaks apply to all wallets; a break is the only irreversible setting by design.
- Time-on-site is a rough estimate (tab visible and recent activity), not a stopwatch. We say so in the UI.
- PRINCIPLES "How do we measure engagement" is partly answered: we measure time and bets with our own first-party pings, never third-party trackers,
  and we show the numbers to the player first.

## Alternatives considered
- Cooling-off that the player can cancel after a delay: rejected; defeats the purpose.
- Limits on coins staked or losses per day: the +1,000/day economy already bounds spend; a bet-count limit is the clearest self-control for a play-money game.
  Left for later if owners want it.
- Third-party analytics for time on site: rejected by principle.
