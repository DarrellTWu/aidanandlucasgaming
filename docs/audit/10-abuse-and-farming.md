# 10 — Abuse resistance and farming

_Audit date: 2026-12-18. Scope: XP/levels, achievements, missions, streaks, referrals, duels/Elo, leaderboards/Sharpness, pools/brackets/leagues/contests, social spam, coin sources, healthy-play tools. Read-only audit; numbers from code reading and scratch scripts (not committed). Already-logged items are referenced, not re-reported: D-01/P-01 result leaks, Close bet (D-04), price caps (L-03/L-04), S-02 admin by unverified email, S-03 `update-user` bypass, S-04 rate limits, S-12 group invites as permanent beta keys._

## Owner policy (binding for this report)

> "To some extent multi-boxing/multi-account is fine, if it allows users who love the game to pay for more than one account. It must not compromise competitive integrity: with multiple accounts someone could play in MORE tournaments, but each individual account's chance of winning a tournament or a leaderboard should be a level playing field against any other individual account. The key abuse to watch for is patterns like tournament collusion that let multi-accounts collude against single-account holders."

How findings are judged against it:
- Owning several accounts and entering more competitions is **not** a finding.
- A finding is a mechanism by which accounts controlled by one person (or colluding friends) raise **one** account's win probability above what that account would have alone: soft-play/deliberate losing, Elo feeding, coin or result transfer, opposite-side hedging inside one competition, alt-filled group boards or tournaments, covering all outcomes in one pool, referral/achievement rewards that convert into competitive advantage, shared hidden-pick visibility.
- XP and cosmetic farming that does not touch rankings is Low.

## Threat model
| Actor | Capability | Goal |
|---|---|---|
| Honest player | One account, plays normally | Fun, climb boards |
| Min-maxer | One account, reads rules and code, scripts within rate limits | Max XP/coins/rank per unit effort |
| Multi-accounter | N accounts (sign-up: email + password, no email verification, no CAPTCHA, 5/hour/IP; beta gate S-12) | Make one account win a board, duel ladder, contest or the season prize |
| Harasser | One or more accounts | Spam or intimidate other players via notifications, feed, duels, follows |

## Findings


Summary: there is **no way to move coins between accounts** (no transfers, gifts, wagers between players or coin rewards; duels and contests use separate fixed bankrolls), which closes the classic "chip dumping" route. The integrity problems come from (a) a season board that rewards a single lucky ticket, so the person with the most accounts is the favourite, and (b) head-to-head formats (duels, brackets, leagues, group tournaments, pools) where an alt can lose on purpose or cover the other side, with nothing that notices.

| ID | Sev | Title | Policy breach? |
|---|---|---|---|
| F-01 | **Critical** | Season (prize) board is a lottery; winner is decided by who runs the most accounts | Yes (prize) |
| F-02 | High | Duel Elo can be fed by an alt that never bets; rating seeds brackets | Yes |
| F-03 | Medium (High once prizes exist) | Covering both sides across alts in a tournament or pool guarantees a top finish | Yes |
| F-04 | Medium | Soft-play in group brackets and leagues; alt-filled group tournaments and pools | Yes (vs friends) |
| F-05 | Low | XP is unbounded with alts (duel wins, group tournaments, referrals) and ranks on the XP board | Touches XP board only |
| F-06 | Medium | Weekly and per-league boards have the same lottery shape (lower stakes, lower bars) | Yes |
| F-07 | Low | Harassment: no per-recipient cap on duel challenges; no block or mute | n/a |
| F-08 | Low | Healthy-play: daily bet limit can be raised or removed instantly; a break is per account | n/a |

---

### F-01 — Season prize board is a lottery; the winner is whoever runs the most accounts
**Severity:** Critical. **Status:** Confirmed (code) + quantified (Monte Carlo, `scratchpad/farm/lottery.py`, not committed).

**Evidence.**
- Season rank = `balance + openStakes - granted`, profit descending, eligible at 10 settled bets (`packages/core/src/leaderboard.ts:3-6,26-37`; `packages/core/src/types.ts:116`). The prize is for #1 of that board (`packages/core/src/tuning.ts` `SEASON_PRIZE`, `SEASON_PRIZE_LINES`).
- No maximum stake or payout by design (`docs/adr/0002-bankroll-and-ranking.md:17`); parlays up to 10 legs (`types.ts:115`); min stake 10 (`types.ts:114`). Each account gets 10,000 on day 1 plus 1,000 a day, about 40,000 per month (`season.ts:103-105`).
- A 10-leg parlay of -110 legs pays 643x at fair probability 1/1024.

**Numbers** (honest field = 100 players, 5 bets/day of 500 at -110 for a month):
| | |
|---|---|
| Honest #1 profit (median over 200 simulated seasons) | ~11,300 (p90 ~14,100) |
| One account buying 400 ten-leg tickets at 100 coins (each hit = ~64,000 profit) | **32%** chance to beat the honest #1 with zero skill |
| Accounts needed for one person to win with 50% / 90% (100-coin tickets) | **2 / 6** |
| Same with 1,000-coin tickets (hit = ~643,000, beats any honest score) | 18 / 59 |
| N accounts vs M single-account players also playing the lottery | person wins ~N/(N+M): 10 vs 10 = 50%, 50 vs 10 = 83% |

At 5 sign-ups per hour per IP with no email verification (S-04), 6 accounts take about an hour. Alts can split the 1,024 combinations of one slate so their tickets never overlap, making it slightly better than independent.

**Why it matters (policy).** Each account's own odds are "level" only in the trivial sense that every account is a lottery ticket; the board stops measuring anything an account does differently, and the **person** with the most tickets is the favourite. Once one person does this, honest single-account players cannot win the season by playing well at all. It also hurts single-account players with no alts: the best one-account strategy is a lottery ticket, not sharp betting, which the design docs say they want to avoid ("independent of ... one lottery ticket", ADR 0007:25, but that only applies to the Sharpness board, not the prize board). The design acknowledges uncapped payouts only as an integer-overflow concern (`docs/game-design/economy.md:80`), not as a ranking-integrity one. The result leaks (D-01/P-01, Close bet D-04) make it worse but are not needed.

**Suggested fix** (each knob needs a `tuning.md` row and CHANGELOG entry):
1. **Per-person prize eligibility** (does not restrict multi-accounting for play): one prize-eligible account per person, chosen by day 7 of the season (reuse the `MAIN_SPORT_ELIGIBLE_BY_DAY` pattern), with identity checked at prize time (verified email + phone, name/address needed to deliver tickets anyway, attestation of one entry). Knob: `PRIZE_ELIGIBLE_ACCOUNTS_PER_PERSON = 1`. Disqualify on linked-account evidence (shared payment method, device, IP clustering).
2. **Change what the prize board measures**, keeping uncapped payouts for fun on the wallet: cap the **board credit** of a single bet, e.g. `PRIZE_BOARD_MAX_PROFIT_PER_BET = 5,000` (or 10x stake). With that cap, a lottery hit counts 5,000, below the honest #1 (~11,300), and the strategy stops working. Alternatives: rank the prize on the sum of best K weekly finishes (`PRIZE_WEEKS_COUNTED = 3` of 4), on Sharpness with a volume floor, or on profit with a higher eligibility floor (`LEADERBOARD_MIN_SETTLED_BETS` 10 is cheap; volume alone does not stop lotteries, the per-bet cap does).
3. **Signals** to review before awarding: many accounts from one IP/device with the same long parlays, accounts whose settled bets are almost all 8-10-leg parlays, accounts that exist only to place 10 bets.

---

### F-02 — Duel Elo can be fed by an alt that never bets; rating then seeds brackets
**Severity:** High. **Status:** Confirmed (code); numbers from `scratchpad/farm/elo.py`.

**Evidence.**
- A player who bet beats one who did not (`packages/core/src/contests.ts` `duelOutcome`), so an alt just accepts and never bets; the main places one 10-coin bet and wins even if it loses it (score 0 beats a non-bettor: `packages/core/src/contests.test.ts:81`). Every finished duel moves rating, K = 32 (`eloUpdate`; `packages/db/src/repo/contests.ts:621-651`).
- Only self-challenge is blocked (`contests.ts:294,344`). No limit per pair, no account-age, play-history or "did not play" rule for rated games; 10 pending challenges per challenger (`tuning.ts` `MAX_PENDING_DUELS_PER_USER`), none per acceptor. Bracket and league matches are duels too and also move Elo (`createLinkedDuel`, `contests.ts:127`).
- Rating is used for: bracket seeding, byes and draw tie-breaks (`packages/db/src/repo/brackets.ts:157-163`; `core/brackets.ts:113-117` "a draw goes to the higher seed"), tier badges, open-challenge ordering, Giant Slayer.

**Numbers.** Fresh 1,200 alts: Gold (1,350) after 12 wins, Diamond (1,500) after 34, 1,700 after 106; ceiling ~1,920. Five reused alts: Diamond after 40. Five alts with 10 pending challenges each (10 creates/hour each, `rate-limit.ts:17`; the main may accept 20 per 10 minutes) can deliver ~50 duels in one "tonight" window, so Diamond in about one day. Side effects: 50 XP per duel win (uncapped), Duelist/Regular/Master achievements (Master = 25 wins, platinum, 500 XP).

**Why it matters.** Rating is the one competitive number that is meant to say "this player beats people". Fed rating gives the main the top seed, the byes and every drawn match in any bracket it enters with real players: a direct advantage over single-account entrants. `contests.md:86` notes no rating reset; nothing acknowledges feeding.

**Suggested fix.** (a) A duel where one side did not bet is a **forfeit: no rating change** for either side and no XP (`DUEL_FORFEIT_RATED = false`). (b) Rated duels per pair: `ELO_MAX_RATED_DUELS_PER_PAIR_PER_30D = 3`. (c) Provisional ratings: an account with fewer than `ELO_PROVISIONAL_GAMES = 10` rated games (or under 14 days old) gives opponents at most half K. (d) Seed brackets by rating only for non-provisional players; others get a hashed seed. (e) Flag pairs with lopsided repeated results and shared IP/device.

---

### F-03 — Covering both sides across alts in one tournament or pool guarantees a top finish
**Severity:** Medium today (rewards are XP, achievements and feed items); **High** as soon as tournaments or pools get prizes (`contests.md:140` lists "flagship prizes" as next). **Status:** Confirmed (design); arithmetic below.

**Evidence.** Tournament score is contest balance + open stakes from a fixed `CONTEST_BANKROLL` 1,000 (`core/contests.ts` `rankContestEntries`; `tuning.ts`). Public system tournaments (NBA Night, NFL Sunday) are open to anyone (`repo/contests.ts:247-275`). Nothing stops several accounts entering and going all-in on complementary parlays. Pools (survivor, pick'em, prop pick'em) have one entry per account and are free (`docs/game-design/pools.md:7,86`).

**Numbers.** With 2^k accounts covering every moneyline combination of k games, one account is **guaranteed** a score of 1,000 x 1.909^k: k = 2 -> 4 accounts guarantee ~3,600; k = 4 -> 16 accounts guarantee ~13,300 (far above what a single honest entry typically reaches in a night). In survivor, entering one alt per team each round guarantees the person a survivor; in pick'em, 2^n alts cover n games.

**Why it matters.** This is the exact pattern the owner's policy names. Single-account entrants face a field where one "player" holds every outcome.

**Suggested fix.** For any competition with a real prize: one entry per verified person (`PRIZE_CONTEST_ENTRIES_PER_PERSON = 1`). Generally: cap tournament parlay length (`CONTEST_MAX_PARLAY_LEGS = 3`) or per-bet score credit; collusion signal = accounts in one contest from one IP/device holding opposite sides of the same events. Pools: same per-person rule when prizes arrive.

---

### F-04 — Soft-play in group brackets and leagues; alt-filled group competitions
**Severity:** Medium. **Status:** Confirmed (code).

**Evidence.** Brackets and leagues are group-only or invite-link entry (`docs/game-design/brackets-and-leagues.md` Entry/Roster); every match is a duel, so an alt simply does not bet and the main advances (F-02 mechanism). League standings count wins first, then losses (`brackets-and-leagues.md` Standings), so each alt in a league hands the main one or two free wins per cycle and pushes it into the top-4 playoff seeds. Group tournaments pay XP and Tournament Champion/Podium once there are 4 entrants (`XP_FINISH_MIN_ENTRANTS = 4`, `tuning.ts`); a main plus 3 alts meets that alone, and each account can run 5 at once (`MAX_ACTIVE_GROUP_TOURNAMENTS_PER_USER`). Group boards are just the season board filtered to members, with no rewards (not a finding by itself).

**Why it matters.** In a friends' group, one person with alts beats single-account friends in the league and bracket by collusion, and collects champion achievements and feed items. `XP_FINISH_MIN_ENTRANTS` is documented as "stops two-player farming" (`tuning.ts`), acknowledging the idea, but 4 is trivially reached with alts.

**Suggested fix.** Forfeit rule from F-02 (a non-playing side's match is recorded as a forfeit; league standings rank forfeit wins below played wins; `LEAGUE_FORFEIT_COUNTS_AS_WIN = false`). Show "joined N days ago / same network as X" to group owners. Pay finish XP and competition achievements only when at least `XP_FINISH_MIN_DISTINCT_PEOPLE = 4` entrants are distinct by IP/device and have `>= 10` settled season bets.

---

### F-05 — XP is unbounded with alts and ranks on the XP board
**Severity:** Low (XP is cosmetic; it does rank on the XP board, which awards the "Grinder of the Week" title and Marathon frame). **Status:** Confirmed (code).

**Evidence / numbers.**
- Honest single account, best day: first action 25 (x2 main sport = 50) + settled bets 10 x (5 + 5) x 2 = 200 (cap `XP_SETTLED_BET_DAILY_CAP` 10) + streak 70 + 3 missions x 100 = 300 -> **about 620 XP/day** plus competition finishes. The settled-bet cap and one-reaction-per-target (toggle deletes; `repo/social.ts:278-305`) stop solo loops well.
- With alts, uncapped sources: duel wins 50 each (F-02; 5 alts -> ~2,500/day); group tournaments with main + 3 alts, 500 XP each, 5 active per creator (6 accounts -> up to ~30 tournaments/day -> ~15,000 XP/day); referral 100 XP per alt that finishes the Rookie quests (~2 min scripted; `progression-services.ts:278-284`), plus Recruiter/Talent Scout/Influencer (10 followers)/Tastemaker (5 tailers) achievements.
- Missions: every template can be met by ordinary play (`core/missions.ts:80-96`); "Win a duel" and "React to 3 friends' bets" can be met with an alt; the reroll is once per slot per day and does not create extra missions. No loop.

**Suggested fix.** Daily cap on competition XP (`XP_COMPETITION_DAILY_CAP = 500`), no XP for forfeit wins (F-02), referral XP only when the referred account reaches `REFERRAL_MIN_SETTLED_BETS = 10` and is distinct by IP/device, and a weekly cap on referral XP (`XP_REFERRAL_WEEKLY_CAP = 300`).

---

### F-06 — Weekly and per-league boards share the lottery shape
**Severity:** Medium. **Status:** Confirmed (code).

Weekly board: realized profit, 5 settled bets (`types.ts:118`), top 10 pays 300 XP and the Weekly Top 10 achievement. League boards: 10 settled bets (`tuning.ts` `LEAGUE_MIN_SETTLED_BETS`); prize eligibility there needs a main sport by day 7 (`core/mainsport.ts:47-58`), which already shows the right pattern (commit early, no switching onto a board you lead) but does not limit accounts. Lower bars make F-01 cheaper. The Sharpness board is the well-designed one: per leg, clamped probabilities, z-score (`leaderboard.ts`; ADR 0007), so a lottery ticket cannot dominate; with N alts the person's best z still grows only like sqrt(2 ln N) (about 2.0 sigma for 10 alts), which is the honest cost of random variance.
**Fix:** apply the per-bet board-credit cap from F-01 to every profit board, or make Sharpness the headline for weekly rewards.

---

### F-07 — Harassment: no per-recipient cap on duel challenges; no block or mute
**Severity:** Low. **Status:** Confirmed (code).

Named duel challenges notify the target with the challenger's display name (`apps/web/src/server/notification-services.ts:91-105`); the duel name itself is generated, not free text (`apps/web/src/app/contest-actions.ts:68`), which is good. Limits are per sender: 10 pending (`MAX_PENDING_DUELS_PER_USER`) and 10 creates/hour (`apps/web/src/server/rate-limit.ts:17`); none per recipient, and declining frees the sender's slot, so N accounts can keep 10N challenges in a target's inbox. Follows notify once per follower (dedupe `follow:<id>`, line 223); tails notify once per tail (line 256). In-app notifications are uncapped; only push is capped (`PUSH_DAILY_CAP` 4). No block, mute or report exists. The display name carries S-03 (homoglyph impersonation). The recipient's only tool is turning off a whole notification category, which also silences friends.
**Fix:** per-recipient pending cap (`MAX_PENDING_DUELS_PER_RECIPIENT = 5`), per-pair cooldown after a decline (`DUEL_DECLINE_COOLDOWN_HOURS = 24`), a block list (stops challenges, follow/tail notifications and profile visibility), and a report button.

---

### F-08 — Healthy-play: daily bet limit can be lifted instantly; break is per account
**Severity:** Low (wellbeing, not integrity; owner decides). **Status:** Confirmed (doc + code).

Daily bet limit "can be changed or removed any time" (`docs/game-design/healthy-play.md:10`), so it is no barrier in the moment; common practice is instant decreases and a 24 h delay on increases or removal (`LIMIT_INCREASE_DELAY_HOURS = 24`). The limit is also bypassable by parallel requests (PG-02, already logged). Breaks are correctly non-liftable (`core/health.ts:30`) and checked server-side on every entry path, but a player on a break can keep playing on another account; a per-person break would need the same identity linking as F-01. Trade-off for the owner.

---

## Recommended anti-abuse baseline before the prize is real
1. **Per-person prize eligibility** (F-01, F-03): one designated prize account per person by day 7; identity check (verified email + phone, delivery name/address, one-entry attestation) before awarding; official rules saying linked accounts are disqualified. Multi-accounting for play stays allowed.
2. **Prize board measures consistency, not one ticket** (F-01, F-06): cap board credit per bet (`PRIZE_BOARD_MAX_PROFIT_PER_BET`, e.g. 5,000 or 10x stake) or rank on best-K weekly finishes; wallets keep uncapped payouts.
3. **Forfeits are not wins** (F-02, F-04, F-05): a duel, bracket or league match where one side did not bet changes no rating, pays no XP and counts below played wins.
4. **Rated-duel hygiene** (F-02): per-pair rated cap, provisional ratings for new accounts, bracket seeding only by non-provisional rating.
5. **Account-link signals, logged now and reviewed at prize time**: shared IP/device at sign-up and bet time; opposite-side bets by linked accounts in one contest; repeated one-sided duel results between the same pair; accounts whose history is mostly 8-10-leg parlays. Logging needs nothing user-facing and makes later decisions evidence-based.
6. **Sign-up friction** already proposed under S-04 (verified email, per-account limits); needed for 5 to mean anything.
7. **Block / mute / report** (F-07).
8. Document each knob above in `docs/game-design/tuning.md` and add a "Multi-account policy" section (the owner's statement above) to `docs/game-design/leaderboards-and-ranking.md` and `contests.md`; today no design doc mentions multiple accounts or collusion.

## What's done well
- **No coin transfer path exists.** No gifts, player-to-player wagers, coin rewards (XP never pays coins: `docs/game-design/progression.md:5`), and duels/tournaments use separate fixed bankrolls. Chip dumping between accounts is impossible.
- **Profit is net of grants** (`seasonProfit` subtracts `granted`, `core/leaderboard.ts:3-5`; top-up backfill gives a late joiner exactly what everyone else got, `core/season.ts:103-105`), so idle alts, missed days and season resets give no coin edge.
- **Solo XP loops are closed:** settled-bet XP capped at 10/day, first-action and streak once per day with dedupe keys, missions do not loop, reactions are one per target (toggling deletes), follow notifications dedupe, NPE quests once each.
- **Sharpness board** is per leg with clamped probabilities and a z-score, explicitly designed against lottery tickets (ADR 0007).
- **Main-sport prize eligibility** locks the choice by day 7 so nobody switches onto a board they lead: the right shape for per-person eligibility too.
- **Breaks cannot be lifted** and are enforced server-side on every entry path; self-challenges and accepting your own challenge are refused; hidden picks stay hidden (no leak found in [03](03-security.md)).
- `XP_FINISH_MIN_ENTRANTS` shows the designers anticipated small-field farming.

## Not covered
- No live experiments against a running server (to avoid the shared `.data`); duel/Elo and lottery numbers are from code reading, existing tests and scratch Python models, not end-to-end runs.
- Real-world win rates depend on the actual field and slate sizes; the lottery model assumes -110 legs and an honest field of 100 with no edge. The result leaks (D-01/P-01) and Close bet (D-04) would make every strategy here stronger.
- Survivor/pick'em edge cases (late swaps, round timing) and the futures book were not examined for multi-account angles beyond coverage.
- Subscription / payment linkage (which would be the strongest identity signal) does not exist yet.
