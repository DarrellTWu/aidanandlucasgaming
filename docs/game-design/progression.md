# Progression: XP, levels, NPE, unlocks, achievements, streaks, missions

Decision record: [ADR 0011](../adr/0011-xp-and-progression.md). **Status: draft numbers for owner review (2026-12-18).** Built parts are marked ✅ as they land. **Phase 1 built 2026-12-18:** sections 1, 3 and 4, plus the XP sources marked built in section 2. **Phase 2b built 2026-12-18:** achievements (§7), board-finish XP, XP boards (§11), the remaining competition UI (§8). Knobs go in [tuning.md](tuning.md) §progression.

**The one rule:** XP and cosmetics are the engagement currency. Nothing in this doc pays, multiplies or discounts **coins**, odds or ranking.

## 1. XP and levels ✅
- XP is an integer ledger per user (`xp_entries`: user, amount, reason, ref, dedupe key). The total and level are derived from it. Like coins, XP changes only through ledger entries, inside a transaction, and each award is idempotent by its dedupe key.
- **Level curve:** XP from level L to L+1 = `50 × (L + 1)`. So L1→2 = 100, L4→5 = 250, L19→20 = 1,000. Totals: L5 = 700 XP, L10 = 2,700, L20 = 10,450, L50 = 63,700. **No level cap** (owner, 2026-12-18); the same formula continues forever.
- Target pace for an engaged player (about 115 XP a day plus missions): L5 in the first session, L10 in week 1, L20 in about 2 months, L50 in about a year.

## 2. XP sources (Balanced package) (✅ built: NPE quests, first action of the day, settled bets, duel win, tournament or pool finish, achievements, weekly and season board finishes, streak, missions, main-sport 2x and the +5 won bonus)
| Source | XP | Limit / note |
|---|---|---|
| NPE quests | 50–150 each, 800 total | Once each (§3) |
| First bet or pick of the day | 25 | Once per NY day |
| Each settled bet | 5, +5 if it won | First 10 settled bets a day (anti-grind cap) |
| **Main sport bonus** | ×2 on the two rows above for bets whose legs are all in your main sport | §10 |
| Play streak bonus | 10 × streak day, max 70 | Per day with activity (§5) |
| Daily mission | 100 each | Up to 3 held at once, each rerollable once a day, per mission (§6) |
| Achievement unlocked ✅ | 50 / 100 / 250 / 500 / 1,000 by tier | Once each (§7); earlier badges backfill on the next refresh |
| Referral ✅ | 100 to the referrer | Once per referred player (group invite or `?ref=` share link), when that player completes the Rookie quests (§3). XP only, never coins |
| Duel win | 50 | |
| Tournament / pool finish | top 10%: 200, winner: 500 | Per competition |
| Weekly board finish ✅ | top 10: 300 | Per week, global weekly coin board (min 5 settled bets); paid by the tick when the week closes |
| Season board finish ✅ | top 100: 1,000, top 10: 2,500, champion: 5,000 | Per season, global season coin board (min 10 settled bets); paid by the tick when the month closes |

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
- **Streak at risk (push, opt-in):** from 8 PM New York time, a player who opted in to push, has a live streak of 3 or more days (last visit was yesterday), has not visited today and is not on a break gets one "streak at risk" notification a day (deduped), delivered as a push subject to quiet hours (11 PM to 8 AM) and the daily push cap (4). It never sends during a break. Copy states there is only XP at stake.

## 6. Daily missions (replaces the weekly draft) ✅ (phase 2a)
- A player **holds up to 3 missions**. Missions don't expire.
- **Dealing:** at the start of each NY day, one new mission is dealt into each empty slot. A full hand gets nothing new, so finishing missions is how you get new ones (confirmed by the owner, 2026-12-18).
- **Reroll:** **each held mission can be rerolled once per NY day** (owner, 2026-12-18), matching the one new mission a day you would otherwise get. Tracked per slot via `user_missions.rerolled_at`; a slot already rerolled today shows no Reroll button.
- 100 XP each (×2 main-sport bonus does not apply to missions).
- Pool mix: variety ("win a player prop", "bet both leagues"), competition ("win a duel", "enter a tournament"), social ("react to 3 friends' bets") and volume ("place 3 parlays"). Draws are personal and weighted toward the player's main sport.

## 7. Achievements ✅ (cosmetic, bragging rights)
- **43 achievements** in five categories: **Betting**, **Competition**, **Social**, **Mastery**, **Milestones**. Definitions and thresholds: `packages/core/src/achievements.ts` and `tuning.ts`. All 13 original ids are kept.
- **Tiers:** bronze, silver, gold, platinum, diamond. An unlock pays XP once: **50 / 100 / 250 / 500 / 1,000** by tier (`ACHIEVEMENT_XP`), deduped by achievement id (`ach:<id>`). Badges earned before XP existed pay on the player's next refresh (`backfillAchievementXp`). Never coins.
- **Rarity:** the share of **active players** holding each badge. Active = at least one non-contest bet placed in the current season (`RARITY_ACTIVE_MIN_BETS` = 1). Holders are counted among active players only, so it never exceeds 100%. Computed by one query pair (`getAchievementRarity`), cached per request. Shown as "12.4% of players" (or "<0.1%").
- **Page** `/me/achievements`: category tabs (All plus five), tier styling, rarity, XP, earned date; locked badges are greyed with "How: ..."; pin or unpin earned ones. Linked from `/me` and the profile.
- **Showcase:** pin up to 3 earned achievements (`SHOWCASE_MAX`; table `user_showcase`, limit enforced in the repo). The profile shows them with rarity. A pinned **diamond** shows as a small medal on leaderboard rows (`PlayerFlair.diamond`).
- **Streak milestones** (`streak_7`, `streak_30`) are earned from the longest play streak recorded in `user_streaks` (§5).
- Checks run whenever bets settle, contests and brackets finish, board finishes are paid, a signed-in page renders (throttled) and on `/me/achievements`. Level milestones chain: unlock XP can lift the level and unlock the next milestone.
- Facts come only from existing data: bets (kind, live, round robin, profit), futures, duels, tournaments, pools (survivor), brackets and leagues (champion), groups owned, followers, reactions given, referrals, XP level, and board finishes from the XP ledger.

**Betting**

| Id | Name | Tier | XP | Criterion |
|---|---|---|---|---|
| `first_win` | First Win | bronze | 50 | Any season bet won |
| `three_leg_club` | Three-Leg Club | silver | 100 | A won bet with 3+ legs |
| `long_shot` | Long Shot | silver | 100 | A won single at +500 or longer |
| `sgp_hit` | Same-Game Hit | silver | 100 | A won same-game parlay |
| `teaser_sweep` | Teaser Sweep | silver | 100 | A won teaser |
| `round_robin_hit` | Robin's Nest | silver | 100 | A won parlay inside a round robin |
| `live_win` | Right Now | bronze | 50 | A won bet placed live |
| `five_leg_club` | Five-Leg Club | gold | 250 | A won bet with 5+ legs |
| `futures_hit` | Called It | gold | 250 | A won futures bet |
| `big_score` | Big Score | gold | 250 | Profit of 5,000+ coins on one won bet |
| `hot_hand` | Hot Hand | gold | 250 | 5 wins in a row in settlement order (pushes and voids skipped) |
| `moonshot` | Moonshot | platinum | 500 | A won single at +1000 or longer |

**Competition**

| Id | Name | Tier | XP | Criterion |
|---|---|---|---|---|
| `duelist` | Duelist | bronze | 50 | Win a duel |
| `duel_regular` | Duel Regular | silver | 100 | Win 5 duels |
| `giant_slayer` | Giant Slayer | gold | 250 | Win a duel against an opponent rated 100+ above you |
| `duel_master` | Duel Master | platinum | 500 | Win 25 duels |
| `podium` | Podium | silver | 100 | Top 3 in a tournament of 4+ entrants, having played |
| `tournament_win` | Tournament Champion | gold | 250 | Win a tournament of 4+ entrants |
| `bracket_champion` | Bracket Champion | gold | 250 | Champion of a knockout bracket |
| `league_champion` | League Champion | gold | 250 | Champion of a group league |
| `survivor_win` | Last One Standing | gold | 250 | Win a survivor pool |
| `weekly_top10` | Weekly Top 10 | silver | 100 | Top 10 of a closed weekly coin board (from the XP ledger's board finishes) |
| `season_top100` | Season Top 100 | gold | 250 | Finish a closed season in the top 100 of the coin board |
| `season_top10` | Season Top 10 | platinum | 500 | Finish a closed season in the top 10 |
| `season_champion` | Season Champion | diamond | 1000 | Finish a closed season at #1 |

**Social**

| Id | Name | Tier | XP | Criterion |
|---|---|---|---|---|
| `recruiter` | Recruiter | bronze | 50 | A friend signed up through your group invite |
| `founder` | Founder | bronze | 50 | Own at least one group |
| `hype_squad` | Hype Squad | bronze | 50 | 10 reactions given |
| `contrarian` | Contrarian | silver | 100 | A won bet placed as a fade |
| `talent_scout` | Talent Scout | silver | 100 | 5 friends brought in through your invites |
| `influencer` | Influencer | silver | 100 | 10 followers |
| `tastemaker` | Tastemaker | gold | 250 | 5 different people tailed one bet |

**Mastery**

| Id | Name | Tier | XP | Criterion |
|---|---|---|---|---|
| `two_sport` | Two-Sport | silver | 100 | Won bets in NBA and NFL in the same Monday-Sunday week |
| `prop_star` | Prop Star | gold | 250 | A won parlay of 3+ legs, all player props |
| `calibrated` | Calibrated | gold | 250 | 20+ settled singles with win rate within 5 points of the no-vig average |
| `dog_pound` | Dog Pound | gold | 250 | A won parlay of 3+ legs, every leg plus-money |
| `full_menu` | Full Menu | gold | 250 | Settled (won or lost) a standard bet, an SGP, a teaser and a futures bet |

**Milestones**

| Id | Name | Tier | XP | Criterion |
|---|---|---|---|---|
| `rookie` | Rookie | bronze | 50 | All seven Rookie quests |
| `level_10` | Level 10 | silver | 100 | Reach level 10 |
| `level_25` | Level 25 | gold | 250 | Reach level 25 |
| `level_50` | Level 50 | diamond | 1000 | Reach level 50 |
| `streak_7` | Week Streak | silver | 100 | 7-day play streak |
| `streak_30` | Month Streak | gold | 250 | 30-day play streak |


## 8. Competition foregrounding (UI)
- ✅ (Board, Leaderboards, sign-up, join, `/welcome`) **Season prize banner** on the Board, Leaderboards and `/welcome`: "Season champion wins tickets to a game." Placeholder; official rules to come, pending legal review.
- ✅ **Your standing card** at the top of the Board: season rank, coins, gap to the next line (top 100 / top 10 / #1), and the days left in the season.
- ✅ **Leaderboards hub hero:** prize, "Season ends in N days", podium (top 3, not repeated in the desktop table), prize lines at 10 and 100, your row pinned.
- ✅ Season and weekly finishes pay XP (§2) and unlock the Weekly Top 10, Season Top 100, Top 10 and Champion achievements. ✅ **Profile trophy case** on `/u/<name>`: season (champion / top 10 / top 100) and weekly (top 10) board finishes read from the XP ledger refs, plus tournament (4+ entrants), bracket and league wins.

## 10. Main sport (working name for the "class") ✅ (phase 2a; sport-board UI marker built, sport prizes not decided)
- During the NPE (quest 1) a player picks a **main sport**: NBA or NFL today, more as sports are added. Working name **"Main"** ("Your main: NBA"), gamer slang for the character you play most. Alternatives: Home league, Allegiance, Specialty.
- **Double XP** on bet XP (first bet of the day, settled, won) when every leg is in your main sport.
- **Sport board prizes:** each sport has its own season coin board (the existing league-scoped boards). You are **prize-eligible on your main sport's board**. The cross-sport season board stays open to everyone.
- **Switching:** once per season. Prize eligibility for a sport board needs that sport to be your main by day 7 of the season and at the season's end, so nobody can switch onto a board they're already leading.
- **Subscription idea, flagged ⚠:** the owner suggested subscribers get access to every sport's board. Showing on and competing for bragging rights on all boards is fine as a perk. **Prize eligibility bought with a subscription conflicts with the no-pay-to-win hard rule** ("free players are never disadvantaged on … leaderboard eligibility in a way that money can fix"). It also likely turns a free sweepstakes into paid entry (legal risk). **Default until the owner decides:** subscribers can appear on and earn cosmetic rewards from every sport board; prize eligibility stays with your free main sport.

- ✅ **Sport board UI:** in the Leaderboards hub, the NBA/NFL scope of Profit / Month is the sport board: a "Your main" chip on the scope pill and note, a ticket mark on rows of players whose main makes them prize-eligible (`isSportPrizeEligible`; tooltip "Prize-eligible: NBA is their main"), and the note "Sport-board prizes: to be announced" (season champion only for now).

## 11. XP leaderboards ✅
- A new **XP** metric in the Leaderboards hub, next to Profit and Skill: XP earned this week / month / all time. **Period mapping:** the hub's `year` slot becomes **all time** for XP (URL `period=all`; `year` on the XP metric and `all` on other metrics map to each other). Scopes: all, following, group. There is **no league scope** (XP is earned across sports; a sport scope using main-sport players waits for main sport). Everyone with XP in the window is ranked (no minimum).
- **Rewards are for fun, never prizes**, granted by the tick when the period closes: weekly top 10 get the **"Grinder of the Week" title** for the next week (an expiring award cosmetic, auto-equipped once), monthly (= season) top 3 get the permanent **Marathon frame** (animated). Award cosmetics are equippable only while granted (`user_cosmetic_grants`). All-time ranks on the profile are not built.
- XP boards reward engagement, coin boards reward results. The hub labels them so nobody confuses them.

## 9. Owner answers (2026-12-18)
1. Level cap: **uncapped**.
2. Streak day: **a visit counts** for now.
3. Public boosted markets: **tabled**.
4. Prizes: **season champion only** for now. Prizing will be revisited regularly.
5. Bet types: **all visible from day one** (collapsible OK).

## 12. Open questions for the owner
1. ~~Daily missions~~ Decided: full hand gets nothing new; each mission rerollable once a day.
2. Name for the class: "Main", or another (Home league, Allegiance, Specialty)?
3. Subscription and sport boards: OK with the §10 default (cosmetic access to all boards, prize eligibility only on your free main)?
4. With a main sport, do sport-board prizes start now (NBA champion, NFL champion) or stay season-champion-only per answer 4?

## 13. Implementation notes
- **Quest and daily XP are derived, not event-hooked.** `refreshProgress` runs on each signed-in page render (layout) and after the actions that matter (teams, odds guide, leaderboard visit). It reads what the player has done and awards anything missing; dedupe keys make it idempotent. Settled-bet, duel and finish XP are awarded by the tick and settlement hooks.
- **Fandom:** picks are free at any level (one team per league, fictional teams from the simulated provider), which makes the "Pick your teams" quest doable at level 1. The display slots are gated: first badge shown from L2, second from L5, in the order picked.
- **First action of the day** counts the latest bet, pool entry or competition entry. If a player skips the site for days, only the latest active day is credited.
- **Level-up:** each award that crosses a level writes a `level_up` notification (Achievements category), and the next page shows a once-only sheet (Equip, See leaderboard). Seeded demo players get plausible XP and cosmetics.
- **Rookie badge** now requires the seven quests. Players who finished the old five-item checklist keep the badge they earned.

### Polish notes (2026-12-18)
- **Refresh throttle:** `refreshProgress` takes `{ force }`. Renders (layout) skip the full refresh when one ran for that player within `PROGRESS_REFRESH_THROTTLE_MS` (60 s); the stamp is `user_streaks.refreshed_at`, claimed by one atomic upsert (`claimProgressRefresh`), so it holds across instances. The explicit actions (teams, odds guide, leaderboard visit, dismiss) pass `force: true`. Effect: progress made through other paths (a bet, a mission) can show up to 60 s later. Migration `0010_progression_and_social` (originally 0014). A new bet, competition or pool entry, pool pick, group join, follow or reaction since the stamp lifts the throttle, so quest progress shows on the next render.
- **Board mobile:** the quest and Today cards sit in one collapsible "Your progress" strip below `sm` (`ProgressStrip`); the desktop slip column is not rendered on `/me`, `/u`, `/notifications`, `/learn`, `/welcome` (`SlipDock`).

### Phase 2b notes (2026-12-18)
- **Board finishes** are paid by `awardBoardFinishes` in the tick, looking back 2 closed weeks and 2 closed seasons so a missed tick or fresh deploy catches up. Dedupe `board:week:<weekId>` and `board:season:<seasonId>` per player; the XP row's `ref` is `<period>:<rank>`, which is also how the board-finish achievements read the player's history. Ranks use the same ordering and minimum settled bets as the hub's global profit boards (weekly: realized profit, 5 bets; season: month profit, 10 bets). A week that straddles two months is ranked in the month of its last day, like the hub.
- **Cosmetic grants:** `user_cosmetic_grants (user, kind, cosmetic, source, expires_at)`; a repeat of the same source is a no-op, a new source renews it. Auto-equip happens only when the grant is first created, so a player's own later choice is never overridden.
- Migration `0010_progression_and_social` (originally 0013) adds `user_showcase`, `user_cosmetic_grants` and an index on `xp_entries(created_at)` for the XP boards.
## 14. Phase 2a implementation notes (2026-12-18)
- **Streak:** recorded by `refreshProgress` on any signed-in render (`user_streaks`); XP per day via ledger key `streak:<day>`. Missed days are settled when the player returns: a break window (`break_from_day` set by `startBreak`, through the day of `breakUntil`) is skipped, then freezes, then the streak restarts. A freeze-covered day does not add to the length. A milestone notification fires every 7th day.
- **Missions:** the section 6 reading is implemented as written (a full hand gets nothing new; a completed mission's slot refills at the next NY day). Progress is derived from existing data since `dealt_at` (placements by placement time, wins and settles by settlement time). Seeds are `userId:dealCounter`, so draws are reproducible. A reroll replaces one held mission, never with a template already held. Completion pays 100 XP (key `mission:<id>`) and sends a `mission_complete` notification.
- **Main sport:** history table `user_main_sport` (a pick carries over to later seasons). Quest 1 (`pick_teams`, id kept for ledger compatibility) completes on picking a main. The 2x applies to the first bet of the NY day for the first-action award, and to each settled bet whose legs are all in the main. Not applied to missions.
- **Deviations:** the first-action 2x looks at the day's earliest bet; pool or competition entries never double.
