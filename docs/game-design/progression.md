# Progression: XP, levels, NPE, unlocks, achievements, streaks, missions

Decision record: [ADR 0011](../adr/0011-xp-and-progression.md). **Status: draft numbers for owner review (2026-12-18).** Built parts are marked ✅ as they land. **Phase 1 built 2026-12-18:** sections 1, 3 and 4, plus the XP sources marked built in section 2. Knobs go in [tuning.md](tuning.md) §progression.

**The one rule:** XP and cosmetics are the engagement currency. Nothing in this doc pays, multiplies or discounts **coins**, odds or ranking.

## 1. XP and levels ✅
- XP is an integer ledger per user (`xp_entries`: user, amount, reason, ref, dedupe key). The total and level are derived from it. Like coins, XP changes only through ledger entries, inside a transaction, and each award is idempotent by its dedupe key.
- **Level curve:** XP from level L to L+1 = `50 × (L + 1)`. So L1→2 = 100, L4→5 = 250, L19→20 = 1,000. Totals: L5 = 700 XP, L10 = 2,700, L20 = 10,450, L50 = 63,700. **No level cap** (owner, 2026-12-18); the same formula continues forever.
- Target pace for an engaged player (about 115 XP a day plus missions): L5 in the first session, L10 in week 1, L20 in about 2 months, L50 in about a year.

## 2. XP sources (Balanced package) (✅ built: NPE quests, first action of the day, settled bets, duel win, tournament or pool finish; phase 2a built: streak, missions, main-sport 2x and the +5 won bonus; not built: achievements, weekly and season boards)
| Source | XP | Limit / note |
|---|---|---|
| NPE quests | 50–150 each, 800 total | Once each (§3) |
| First bet or pick of the day | 25 | Once per NY day |
| Each settled bet | 5, +5 if it won | First 10 settled bets a day (anti-grind cap) |
| **Main sport bonus** | ×2 on the two rows above for bets whose legs are all in your main sport | §10 |
| Play streak bonus | 10 × streak day, max 70 | Per day with activity (§5) |
| Daily mission | 100 each | Up to 3 held at once, 1 reroll a day (§6) |
| Achievement unlocked | 50 / 100 / 250 / 500 / 1,000 by tier | Once each (§7) |
| Duel win | 50 | |
| Tournament / pool finish | top 10%: 200, winner: 500 | Per competition |
| Weekly board finish | top 10: 300 | Per week, per coin board |
| Season board finish | top 100: 1,000, top 10: 2,500, champion: 5,000 | Per season |

Coins earned have **no** effect on XP, beyond the finishes above.

## 3. New-player experience (NPE) ✅ (replaces the v1 checklist; the Rookie badge needs all 7 quests)
A **Rookie quest line** of 7 steps, any order, shown as a card on the Board and on `/welcome`. About 10 minutes in total; finishing it lands the player at level 5.

| # | Quest | XP | Teaches |
|---|---|---|---|
| 1 | Pick your **main sport** and teams | 100 | Identity: main sport (§10) and fandom badge |
| 2 | Learn how odds work (`/learn/odds`) | 100 | Odds, parlays |
| 3 | Place your first bet | 150 | Core loop |
| 4 | Build a parlay (2+ legs) | 150 | The fun bet |
| 5 | Check your season rank (Leaderboards) | 50 | **Competition is the point** |
| 6 | Enter a competition (tournament, duel or pool) | 150 | Competitive modes |
| 7 | Join or start a group | 100 | Friends |
| | **Total** | **800** | Rookie achievement on completion |

**No progressive reveal** (owner, 2026-12-18): every bet type and mode is visible from day one. Advanced sections may be collapsible for legibility, but anyone can expand everything.

## 4. Unlocks (cosmetic) ✅ avatars, frames, titles, fandom badges and the Locker are built; emotes and profile themes are not, and slip skins are stubs
| Level | Unlock |
|---|---|
| 1 | 8 starter avatars |
| 2 | Fandom badge: show one favourite team on your name everywhere |
| 3 | Avatar pack "Arcade" (8) |
| 4 | Frame: Rookie |
| 5 | Title: "Rookie", second fandom badge slot (one per league) |
| 6–9 | One per level: avatar, emote, slip skin, frame |
| 10, 15, 20 … | Milestone: animated frame, profile theme, rare title |

**Fandom:** pick favourite teams (fictional simulated teams for now, real ones once the odds feed lands). They show as a badge next to your name on boards, feed and share cards, and sort your team's games first on the Board.

**Locker** (`/me/locker`): equip one avatar, frame, title, slip skin and up to 2 fandom badges. Everything equipped shows on profile, leaderboard rows, feed and share cards.

## 5. Play streak ✅ (phase 2a)
- A **streak day** is a NY day on which the player visits while signed in (owner, 2026-12-18: a visit counts for now; may tighten to a bet, pick or entry later).
- XP bonus per streak day: `10 × streak length`, capped at 70 (day 7 and after).
- **Freezes:** earn 1 per 7 consecutive days, hold at most 2. One is used automatically on a missed day.
- **Breaks pause the streak** (ADR 0010): a player on a self-chosen break never loses their streak for it.
- Streaks pay XP only, never coins.

## 6. Daily missions (replaces the weekly draft) ✅ (phase 2a)
- A player **holds up to 3 missions**. Missions don't expire.
- **Dealing:** at the start of each NY day, one new mission is dealt into each empty slot. **Interpretation to confirm:** a full hand gets nothing new, so finishing missions is how you get new ones.
- **Reroll:** one free reroll a day swaps one held mission for a fresh draw.
- 100 XP each (×2 main-sport bonus does not apply to missions).
- Pool mix: variety ("win a player prop", "bet both leagues"), competition ("win a duel", "enter a tournament"), social ("react to 3 friends' bets") and volume ("place 3 parlays"). Draws are personal and weighted toward the player's main sport.

## 7. Achievements (cosmetic, bragging rights)
- Today there are 13 badges. They grow to about 40 across categories: **Betting** (first win, long shot, 3-leg club, SGP hit, teaser sweep), **Competition** (duelist, giant slayer, podium, bracket champion, survivor, league champ, season top 100/10/champion), **Social** (recruiter, tastemaker, contrarian, group founder), **Mastery** (calibrated, two sport, prop star) and **Milestones** (levels 10/25/50, 30-day streak).
- Tiers: bronze, silver, gold, platinum, diamond. Each achievement page shows **rarity**: the % of active players who have it.
- **Showcase:** pin up to 3 achievements on your profile. A pinned diamond shows on leaderboard rows.
- Achievements pay XP (§2) and sometimes an exclusive cosmetic. Never coins.

## 8. Competition foregrounding (UI)
- ✅ (Board, Leaderboards, sign-up, join; `/welcome` pending) **Season prize banner** on the Board, Leaderboards and `/welcome`: "Season champion wins tickets to a game." Placeholder; official rules to come, pending legal review.
- ✅ **Your standing card** at the top of the Board: season rank, coins, gap to the next line (top 100 / top 10 / #1), and the days left in the season.
- ✅ (avatars/frames and the season-ends line pending cosmetics) **Leaderboards hub hero:** prize, podium (top 3), prize lines at 10 and 100, your row pinned.
- Season and weekly finishes pay XP and award permanent trophies on the profile trophy case.

## 10. Main sport (working name for the "class") ✅ (phase 2a; sport-board UI marker and prizes not built)
- During the NPE (quest 1) a player picks a **main sport**: NBA or NFL today, more as sports are added. Working name **"Main"** ("Your main: NBA"), gamer slang for the character you play most. Alternatives: Home league, Allegiance, Specialty.
- **Double XP** on bet XP (first bet of the day, settled, won) when every leg is in your main sport.
- **Sport board prizes:** each sport has its own season coin board (the existing league-scoped boards). You are **prize-eligible on your main sport's board**. The cross-sport season board stays open to everyone.
- **Switching:** once per season. Prize eligibility for a sport board needs that sport to be your main by day 7 of the season and at the season's end, so nobody can switch onto a board they're already leading.
- **Subscription idea, flagged ⚠:** the owner suggested subscribers get access to every sport's board. Showing on and competing for bragging rights on all boards is fine as a perk. **Prize eligibility bought with a subscription conflicts with the no-pay-to-win hard rule** ("free players are never disadvantaged on … leaderboard eligibility in a way that money can fix"). It also likely turns a free sweepstakes into paid entry (legal risk). **Default until the owner decides:** subscribers can appear on and earn cosmetic rewards from every sport board; prize eligibility stays with your free main sport.

## 11. XP leaderboards
- A new **XP** metric in the Leaderboards hub, next to Profit and Skill: XP earned this week / month / all time, with the usual scopes (all, following, group; sport scope uses main-sport players).
- **Rewards are for fun, never prizes:** weekly top 10 get a title for the next week ("Grinder of the Week"), monthly top 3 get an exclusive frame, all-time ranks show on the profile.
- XP boards reward engagement, coin boards reward results. The hub labels them so nobody confuses them.

## 9. Owner answers (2026-12-18)
1. Level cap: **uncapped**.
2. Streak day: **a visit counts** for now.
3. Public boosted markets: **tabled**.
4. Prizes: **season champion only** for now. Prizing will be revisited regularly.
5. Bet types: **all visible from day one** (collapsible OK).

## 12. Open questions for the owner
1. Daily missions: is the §6 reading right (full hand = no new deal), or should a completed mission be replaced immediately (still max 3 completions a day)?
2. Name for the class: "Main", or another (Home league, Allegiance, Specialty)?
3. Subscription and sport boards: OK with the §10 default (cosmetic access to all boards, prize eligibility only on your free main)?
4. With a main sport, do sport-board prizes start now (NBA champion, NFL champion) or stay season-champion-only per answer 4?

## 13. Phase 1 implementation notes (2026-12-18)
- **Quest and daily XP are derived, not event-hooked.** `refreshProgress` runs on each signed-in page render (layout) and after the actions that matter (teams, odds guide, leaderboard visit). It reads what the player has done and awards anything missing; dedupe keys make it idempotent. Settled-bet, duel and finish XP are awarded by the tick and settlement hooks.
- **Fandom:** picks are free at any level (one team per league, fictional teams from the simulated provider), which makes the "Pick your teams" quest doable at level 1. The display slots are gated: first badge shown from L2, second from L5, in the order picked.
- **First action of the day** counts the latest bet, pool entry or competition entry. If a player skips the site for days, only the latest active day is credited.
- **Level-up:** each award that crosses a level writes a `level_up` notification (Achievements category), and the next page shows a once-only sheet (Equip, See leaderboard). Seeded demo players get plausible XP and cosmetics.
- **Rookie badge** now requires the seven quests. Players who finished the old five-item checklist keep the badge they earned.

## 14. Phase 2a implementation notes (2026-12-18)
- **Streak:** recorded by `refreshProgress` on any signed-in render (`user_streaks`); XP per day via ledger key `streak:<day>`. Missed days are settled when the player returns: a break window (`break_from_day` set by `startBreak`, through the day of `breakUntil`) is skipped, then freezes, then the streak restarts. A freeze-covered day does not add to the length. A milestone notification fires every 7th day.
- **Missions:** the section 6 reading is implemented as written (a full hand gets nothing new; a completed mission's slot refills at the next NY day). Progress is derived from existing data since `dealt_at` (placements by placement time, wins and settles by settlement time). Seeds are `userId:dealCounter`, so draws are reproducible. A reroll replaces one held mission, never with a template already held. Completion pays 100 XP (key `mission:<id>`) and sends a `mission_complete` notification.
- **Main sport:** history table `user_main_sport` (a pick carries over to later seasons). Quest 1 (`pick_teams`, id kept for ledger compatibility) completes on picking a main. The 2x applies to the first bet of the NY day for the first-action award, and to each settled bet whose legs are all in the main. Not applied to missions.
- **Deviations:** the first-action 2x looks at the day's earliest bet; pool or competition entries never double.
