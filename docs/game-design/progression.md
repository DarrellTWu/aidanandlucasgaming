# Progression: XP, levels, NPE, unlocks, achievements, streaks, missions

Decision record: [ADR 0011](../adr/0011-xp-and-progression.md). **Status: draft numbers for owner review (2026-12-18).** Built parts are marked ✅ as they land. **Phase 1 built 2026-12-18:** sections 1, 3 and 4, plus the XP sources marked built in section 2. Knobs go in [tuning.md](tuning.md) §progression.

**The one rule:** XP and cosmetics are the engagement currency. Nothing in this doc pays, multiplies or discounts **coins**, odds or ranking.

## 1. XP and levels ✅
- XP is an integer ledger per user (`xp_entries`: user, amount, reason, ref, dedupe key). The total and level are derived from it. Like coins, XP changes only through ledger entries, inside a transaction, and each award is idempotent by its dedupe key.
- **Level curve:** XP from level L to L+1 = `50 × (L + 1)`. So L1→2 = 100, L4→5 = 250, L19→20 = 1,000. Totals: L5 = 700 XP, L10 = 2,700, L20 = 10,450, L50 = 63,700 (no cap).
- Target pace for an engaged player (about 115 XP a day plus missions): L5 in the first session, L10 in week 1, L20 in about 2 months, L50 in about a year.

## 2. XP sources (Balanced package) (✅ built: NPE quests, first action of the day, settled bets, duel win, tournament or pool finish; not built: streak, missions, achievements, weekly and season boards)
| Source | XP | Limit / note |
|---|---|---|
| NPE quests | 50–150 each, 800 total | Once each (§3) |
| First bet or pick of the day | 25 | Once per NY day |
| Each settled bet | 5 | First 10 settled bets a day (anti-grind cap) |
| Play streak bonus | 10 × streak day, max 70 | Per day with activity (§5) |
| Weekly mission | 100 each | 3 per week (§6) |
| Achievement unlocked | 50 / 100 / 250 / 500 / 1,000 by tier | Once each (§7) |
| Duel win | 50 | |
| Tournament / pool finish | top 10%: 200, winner: 500 | Per competition |
| Weekly board finish | top 10: 300 | Per week, per board |
| Season board finish | top 100: 1,000, top 10: 2,500, champion: 5,000 | Per season |

Coins earned have **no** effect on XP, beyond the finishes above.

## 3. New-player experience (NPE) ✅ (replaces the v1 checklist; the Rookie badge needs all 7 quests)
A **Rookie quest line** of 7 steps, any order, shown as a card on the Board and on `/welcome`. About 10 minutes in total; finishing it lands the player at level 5.

| # | Quest | XP | Teaches |
|---|---|---|---|
| 1 | Pick your teams (fandom) | 100 | Identity; unlocks your fandom badge |
| 2 | Learn how odds work (`/learn/odds`) | 100 | Odds, parlays |
| 3 | Place your first bet | 150 | Core loop |
| 4 | Build a parlay (2+ legs) | 150 | The fun bet |
| 5 | Check your season rank (Leaderboards) | 50 | **Competition is the point** |
| 6 | Enter a competition (tournament, duel or pool) | 150 | Competitive modes |
| 7 | Join or start a group | 100 | Friends |
| | **Total** | **800** | Rookie achievement on completion |

**No progressive reveal (owner decision 2026-12-18):** the bet slip shows every bet type from day one. No competitive option is withheld or hidden.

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

## 5. Play streak
- A **streak day** is a NY day with at least one bet placed, pool pick made or competition entered.
- XP bonus per streak day: `10 × streak length`, capped at 70 (day 7 and after).
- **Freezes:** earn 1 per 7 consecutive days, hold at most 2. One is used automatically on a missed day.
- **Breaks pause the streak** (ADR 0010): a player on a self-chosen break never loses their streak for it.
- Streaks pay XP only, never coins.

## 6. Weekly missions
- 3 per week (Monday ET), drawn from a pool and the same for everyone. 100 XP each. Unfinished missions lapse at week's end.
- The pool mixes variety ("win a player prop", "bet both leagues"), competition ("finish top half in a tournament", "win a duel") and volume ("place 5 parlays"). Volume missions are capped at 1 of the 3.

## 7. Achievements (cosmetic, bragging rights)
- Today there are 13 badges. They grow to about 40 across categories: **Betting** (first win, long shot, 3-leg club, SGP hit, teaser sweep), **Competition** (duelist, giant slayer, podium, bracket champion, survivor, league champ, season top 100/10/champion), **Social** (recruiter, tastemaker, contrarian, group founder), **Mastery** (calibrated, two sport, prop star) and **Milestones** (levels 10/25/50, 30-day streak).
- Tiers: bronze, silver, gold, platinum, diamond. Each achievement page shows **rarity**: the % of active players who have it.
- **Showcase:** pin up to 3 achievements on your profile. A pinned diamond shows on leaderboard rows.
- Achievements pay XP (§2) and sometimes an exclusive cosmetic. Never coins.

## 8. Competition foregrounding (UI)
- **Season prize banner** on the Board, Leaderboards and `/welcome`: "Season champion wins tickets to a game." Placeholder; official rules to come, pending legal review.
- **Your standing card** at the top of the Board: season rank, coins, gap to the next line (top 100 / top 10 / #1), and the days left in the season.
- **Leaderboards hub hero:** prize, podium (top 3 with avatars and frames), your row pinned, and "season ends in N days".
- Season and weekly finishes pay XP and award permanent trophies on the profile trophy case.

## 9. Open questions for the owner
1. ~~Level cap~~ Decided: uncapped.
2. Should streak days count a visit, or (as drafted) only a bet, pick or entry?
3. Public boosted markets (identical for everyone): add later, or never?
4. Weekly and monthly prizes too, or the season champion only?
5. ~~Progressive reveal~~ Decided: show everything from day one.

## 10. Phase 1 implementation notes (2026-12-18)
- **Quest and daily XP are derived, not event-hooked.** `refreshProgress` runs on each signed-in page render (layout) and after the actions that matter (teams, odds guide, leaderboard visit). It reads what the player has done and awards anything missing; dedupe keys make it idempotent. Settled-bet, duel and finish XP are awarded by the tick and settlement hooks.
- **Fandom:** picks are free at any level (one team per league, fictional teams from the simulated provider), which makes the "Pick your teams" quest doable at level 1. The display slots are gated: first badge shown from L2, second from L5, in the order picked.
- **First action of the day** counts the latest bet, pool entry or competition entry. If a player skips the site for days, only the latest active day is credited.
- **Level-up:** each award that crosses a level writes a `level_up` notification (Achievements category), and the next page shows a once-only sheet (Equip, See leaderboard). Seeded demo players get plausible XP and cosmetics.
- **Rookie badge** now requires the seven quests. Players who finished the old five-item checklist keep the badge they earned.
