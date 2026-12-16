# Healthy play

Optional tools that let players see and bound their own play. Decision record: [ADR 0010](../adr/0010-healthy-play.md). Nothing here changes odds, bankroll, scoring or ranking. Guardrail: calm copy, no countdowns, never a prompt to bet.

## What players get (all on /me, plus two small surfaces elsewhere)

| Tool | Where | Rule |
|---|---|---|
| **Your play** | /me | This week (Mon-Sun, New York): approx. time on site, time today, bets placed (round robin = 1), coins staked, realized net of settled/closed bets. Season bets only. |
| **Daily bet limit** | /me "Limits and breaks" | Optional, 1 to 500 placements per New York day, counted across every bet path (contest bets and tails included, round robin = 1). At the limit the next placement is refused until the next day. Can be changed or removed any time. |
| **Daily time reminder** | /me "Limits and breaks"; banner on all pages | Optional (10 to 720 min; form offers 30, 45, 60, 90, 120, 180, 240). Once today's time reaches it: one calm, dismissible banner per day. |
| **Take a break** | /me "Limits and breaks" | 24 h, 7 d or 30 d. Refuses bets, contest entries (tournament join, duel create/accept), pool joins and pool picks server-side. Browsing, open bets settling and closing a bet still work. **Cannot be shortened or lifted; can be extended** (a longer option counts from now). |
| **Reality check** | Board (/) | If realized net of season bets settled today is a loss of at least 50% of the season start bankroll (5,000 coins), one calm card per day with the week summary and a link to limits. |

## How time on site is measured
A client ping about once a minute while the tab is visible hits `POST /api/activity/ping`; the database accepts at most one per minute per user and credits the gap since the last accepted ping if it was within 5 minutes, otherwise one minute for a new visit. Stored per user per New York day (`user_activity_days`: first seen, last seen, active seconds). First-party only, shown to the player first, never sent to a third party. It is an estimate and is labelled approximate.

## Where it is enforced
- Bets: `betPlacementRefusal` first in `placeBetForUser`, `placeSgpForUser`, `placeTeaserForUser`, `placeRoundRobinForUser`, `placeLiveBetForUser`, `placeFutureForUser` (`apps/web/src/server/`).
- Contest and pool paths: `assertNotOnBreak` inside `joinContest`, `createDuel`, `acceptDuel`, `joinPool`, `saveSurvivorPick`, `savePickemPicks`, `savePropPicks` (`packages/db/src/repo/`).
- Not blocked: closing a bet, declining a duel, browsing.

## Tuning
All numbers are in [tuning.md](tuning.md) section 13.
