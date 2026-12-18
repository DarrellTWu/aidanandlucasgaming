# Onboarding and metagame: proposal

_Status: **proposal for owner review** (2026-12-18). **Built so far (2026-12-18, onboarding v1):** O2 redirect to a welcome screen, O4 as the `/learn/odds` page (single page, not swipe cards; no implied-probability display toggle yet), O6 Starter checklist card (item 1 "Pick a team" replaced by "Read how odds work") with the **Rookie badge** instead of an avatar frame. **Not built:** O1 richer invite landing, O3 team picking, O5 pre-filled first slip, Rookie Cup, missions, Season Track, Locker. Mockups are on the design canvas: pages "Onboarding" and "Metagame". Research basis: [../research/engagement-tactics.md](../research/engagement-tactics.md)._

## Problem
Today a new player signs up and lands on the Board with 10,000 coins and no guidance. They have no team, no friends, no idea what +150 means, and nothing that tells them what to do first. Real-money apps solve this with welcome bonuses, deposit matches and boosted first bets. We can't use those (PRINCIPLES), so we need to give people **identity, competence and company** instead.

## Design goals
1. **Time to first fun under 2 minutes.** First slip placed, with understanding, inside the first session.
2. **Friends first.** An invite link is the strongest path in, so it should get the best landing page.
3. **Teach the odds honestly.** Leaving understanding why parlays pay more and hit less is part of the healthy-alternative mission.
4. **Progress that rewards variety and learning.** (Written under the earlier wellbeing guardrails; being revised after the 2026-12-18 principles change — see the revised research.)

## Onboarding flow (O1–O6)

| Step | Screen | What it does | Skippable |
|---|---|---|---|
| O1 | **Invite landing** (`/join/<code>`, signed out) | Shows the group: name, member faces, its current top 3 and one recent shared slip. One button: "Join <group>". | n/a |
| O2 | **Sign-up** (one screen) | Display name, email, password, 18+ attestation. Unchanged fields, warmer copy. | No |
| O3 | **Pick your teams** | Multi-select team grid per league (NBA/NFL). Drives the default board order, a team badge on your profile and suggested games. | Yes |
| O4 | **Odds in 60 seconds** | 3 swipe cards: (1) what the number means (stake slider shows payout and implied chance); (2) singles vs. parlays ("each leg multiplies the payout *and* the chance of missing"); (3) "Your play" tools: set your own pace. | Yes |
| O5 | **Your first slip** | Pre-filled single on your team's next game, with coach marks on stake, payout and place. Optional "add a leg" step showing a 2-leg parlay. Places a real (coin) bet. | Yes |
| O6 | **Welcome home** | The Board with a **Starter checklist** card (5 things, any order, no timer) and a **Rookie Cup** card. | Card can be dismissed |

**Starter checklist** (cosmetic reward on completion: "Rookie" avatar frame):
1. Pick a team · 2. Place a single · 3. Build a parlay · 4. Join or start a group · 5. React to a friend's bet (or follow a player).

**Rookie Cup:** a free, picks-scored pool (ADR 0006 rules) open to players in their first 14 days. Everyone gets the same slate, so new players compete against equals. Reward: a cosmetic and a mention on the cup page.

## Metagame (M1–M5)

| Loop | Cadence | Existing pieces | New pieces |
|---|---|---|---|
| Session | whenever | Board, slip, live, feed, reactions | Team-first board order |
| Week | weekly | Weekly board, duels, pick'em rounds, leagues | **3 weekly missions** (variety/learning), group rivalry week |
| Season | monthly | Season bankroll reset, season board, recap, achievements | **Season Track** (free, 10 tiers, cosmetic) |
| Year | annual | Annual board | Trophy case on profile |

**Season Track (free for everyone):** 10 tiers per monthly season. Tiers are earned by weekly missions and one-off learning moments, never by bet count. The whole track should be completable in roughly 20 bets across the month. Rewards: slip skins, avatar frames, reaction emotes, profile titles. Past tracks stay visible on your profile. A future subscription may add **more cosmetic slots**, never extra tiers, coins or speed.

**Mission rules (binding if adopted):**
- At most 3 per week. No daily missions.
- They never ask for more than one bet. They ask for variety ("call an underdog", "try a prop", "bet both leagues this season") or social/learning ("read the parlay card", "react to a friend").
- No mission rewards losing, a minimum stake, or a time on site.
- Unfinished missions just quietly expire at week's end: no countdown styling and no "last chance" copy.

**Locker (cosmetics):** a profile tab to equip one frame, one slip skin, one title. Shown on profile, feed and share cards.

## Open questions for the owner
1. Season Track: approve the idea of a free, cosmetic-only track? It is the most "game-like" addition and the closest to the volume loops we reject.
2. Rookie Cup: a standing new-player pool, or a weekly one?
3. Should odds display offer an **implied-probability** toggle (direction C's idea) as part of O4?
4. Teams: the simulated league uses fictional teams. Build team picking now, or wait for real odds and real teams?
