# Feature catalog: what makes betting & fantasy platforms fun

What conventional sportsbooks, DFS (daily fantasy) and season-long fantasy/pick'em platforms use to drive engagement, and what we do with each. Verdicts: **Adopt** (as-is), **Adapt** (keep the fun, remove the harm), **Reject** (conflicts with PRINCIPLES.md).

Owner direction (2026-12-16): include every compelling structure these platforms use — duels, tournaments, etc. Owner direction (2026-12-18): earlier "Reject" verdicts made on wellbeing grounds are reopened; the owner decides the engagement/wellbeing balance case by case. Only the hard rules in PRINCIPLES.md (no real money, no cash-out, no pay-to-win) remain fixed.

## Competition formats (the big structural layer)

| Feature | Where it comes from | Verdict | Our version |
|---|---|---|---|
| **Head-to-head duels** | DFS H2H contests, "challenge a friend" | **Adopt (done)** | Challenge a friend or take an open challenge. Both get an identical contest bankroll for a window (tonight, the weekend, a week); best final bankroll wins. Duel rating (Elo) + record. ADR 0005. |
| **Tournaments / GPPs** | DFS guaranteed prize pools, sportsbook "bet contests" | **Adopt (done)** | Many entrants, same contest bankroll, fixed window, ranked. Free entry. Prize = recognition/badges; top finishes in flagship tournaments feed the experience-prize program (Phase 3). |
| **Knockout brackets** | Bracket tournaments, March-Madness style | **Adopt** (built, ADR 0009) | Tournament of daily/weekly duel rounds; winners advance. |
| **Leagues with weekly matchups** | Season-long fantasy | **Adopt** (built, ADR 0009) | A group runs a month of weekly duels with standings + playoffs. Built from duels + groups. |
| **Survivor / eliminator pools** | NFL survivor pools | **Adopt (done, ADR 0006)** | Pick one team to win each week, can't reuse a team; one loss and you're out. Last one standing. |
| **Pick'em / confidence pools** | Office pools, ESPN pick'em | **Adopt (done, ADR 0006)** | Pick every game of the slate; optionally rank picks by confidence. Calibration-friendly. |
| **Player-prop pick'em ("more/less")** | PrizePicks/Underdog-style | **Adopt (done, ADR 0006)** | Pick 2–6 player over/unders as one entry; fixed multipliers. Fits our props work. |
| **Bracket challenges** | Playoff brackets | **Adopt (seasonal)** | For playoffs/tournaments in-season. |
| **Squares** | Super Bowl squares | **Adopt (event)** | Free group squares for big games. Pure luck, framed as a party game, not ranked. |
| Salary-cap DFS lineups / best ball / drafts | DFS, fantasy | **Later** | Big build (player pools, salaries, scoring). Revisit after props data matures. |

## Bet types & mechanics

| Feature | Verdict | Notes |
|---|---|---|
| Moneyline / spread / total / parlays | Done | |
| Player props | Done (ADR 0004) | |
| **Same-game parlays / bet builder** | **Adopt (engine done, ADR 0008)** | Correlation-aware closed-form pricing + margin; contradictory combos refused. UI pending. |
| **Live / in-play betting** | **Adopt (engine done, ADR 0008)** | Live moneyline/total from simulated score + clock; server re-derives price at placement. UI pending. |
| **Futures** (champion, MVP, win totals) | **Adopt (engine done: monthly most wins, ADR 0008)** | Long-horizon; good for calibration track. UI pending. |
| **Teasers, round robins, if-bets** | **Adopt (teasers + round robins engine done, ADR 0008; if-bets later)** | Cheap to add once parlays are solid. |
| **Cash out (early settlement)** | **Adapt (engine done, ADR 0008)** | Play-money only: close a position at fair value minus a margin. No real cash, ever — call it "Close bet" to avoid the word cash. |
| **Odds boosts / "price boosts"** | **Adapt** | Same boost for everyone, free, never purchasable. Daily "boosted pick". |
| Parlay insurance / bet credits / deposit matches | **Reject** | Exist to bait loss-chasing; no deposits here anyway. |
| "Bet again" prompts after losses, loss-chasing nudges | **Reject** | Dark pattern. |

## Social

| Feature | Verdict | Notes |
|---|---|---|
| Groups / private leagues, invites | Done | |
| **Tail / fade a bet** (copy a friend's slip, or bet the opposite) | **Adopt (done)** | Huge social loop; credit the original bettor ("12 people tailed"). |
| **Activity feed** (friends' big hits, duel results) | **Adopt (done)** | Settled bets only, so picks aren't leaked before games. |
| **Group chat / trash talk** | **Adopt (later)** | Needs moderation tooling. |
| **Reactions on bets** | **Adopt (done)** | Lightweight. |
| Public track records / profiles | Done | Add calibration stats (Phase 4). |
| **Follow sharps** | **Adopt (done)** | Follow top-ranked players' settled bets. |

## Progression & recognition

| Feature | Verdict | Notes |
|---|---|---|
| **Achievements / badges** | **Adopt (done: 12 badges)** | Skill and variety-based ("Hit a 5-leg parlay", "Won 3 duels in a row", "Top 10% calibration"). |
| **Seasons & season recap** ("Wrapped") | **Adopt (done)** | Shareable monthly recap card. |
| **Ranks / tiers / divisions** (Bronze→Diamond by duel rating) | **Adopt (tiers done)** | Tiers and rating-proximity matchmaking done; promotion/relegation per season not built. |
| **Daily/weekly missions** | **Adapt** | Optional, variety-based ("bet a game you've never bet"), never "place N bets" volume grinds, no punishment for skipping. |
| **Login streaks** | **Reject** | Loss-aversion mechanic that punishes breaks; conflicts with healthy-play. (Daily +1,000 coins already accrue regardless.) |
| Cosmetics (avatars, slip themes, flair) | **Adopt** | Natural subscription perk — not pay-to-win. |
| Loot boxes, spins, mystery rewards | **Reject** | Gambling-within-gambling. |

## Content & tools

| Feature | Verdict | Notes |
|---|---|---|
| Stats, trends, injury notes, matchup previews | **Adopt** | Subscription-eligible analytics (doesn't change odds or bankroll). |
| Notifications (bet settled, duel challenged, duel result) | **Adapt** | Opt-in, informational only; no "come back and bet" pushes. |
| Healthy-play tools (time summaries, break reminders) | **Adopt (built, ADR 0010)** | "Your play" summary, daily bet limit, time reminder, 24 h/7 d/30 d breaks (extend-only), calm reality check; own-data only. |

## Build order (see ROADMAP.md)

Steps 1-4 are built (2026-12-16); step 5 has its engine built (UI pending, ADR 0008); 6 is not.

1. **Contests engine** (ADR 0005) → **Duels** → **Tournaments** (incl. group tournaments).
2. Tail/fade + activity feed + reactions.
3. Achievements + duel rating tiers + season recap.
4. Survivor and pick'em (incl. prop pick'em).
5. Same-game parlays, live betting, futures, teasers/round robins, close-bet.
6. Knockout brackets, group leagues with weekly matchups and playoffs (done, ADR 0009).
