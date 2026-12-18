# Game design

How the game works, in one place, so the owners can review and tune it. Everything here is derived from the code as of 2026-12-16 (after pools and social loops merged); where code and ADRs disagree, the code wins and the gap is listed in [tuning.md](tuning.md#discrepancies-found).

Binding hard rules live in [`../PRINCIPLES.md`](../PRINCIPLES.md): no real money, no cash-out, no pay-to-win. Rule decisions are logged in [CHANGELOG.md](CHANGELOG.md).

| Doc | What it covers |
|---|---|
| [economy.md](economy.md) | Coins: sources, sinks, season start, daily allowance and backfill, contest bankrolls, ledger, rounding. Worked examples. |
| [betting.md](betting.md) | Bet types, slip rules and error codes, grading, odds source and simulated pricing, what is not supported. |
| [leaderboards-and-ranking.md](leaderboards-and-ranking.md) | Leaderboards hub (profit and skill x week / month / year x scope): formulas, minimums, ties, exclusions, calibration data. |
| [brackets-and-leagues.md](brackets-and-leagues.md) | Knockout brackets and group leagues built from duels. |
| [contests.md](contests.md) | Duels (Elo, tiers, matchmaking) and tournaments (flagship and group). |
| [pools.md](pools.md) | Survivor, pick'em, prop pick'em: rules, windows, scoring, finalization. |
| [social-and-progression.md](social-and-progression.md) | Groups, referrals, profiles, shareable bets, follows, tail/fade, reactions, activity feed, the 13 achievements, season recap. |
| [progression.md](progression.md) | **XP** (the engagement currency, separate from coins), levels, NPE quests, cosmetic unlocks, play streak, weekly missions, achievements, competition foregrounding (ADR 0011). |
| [healthy-play.md](healthy-play.md) | Optional self-set limits, breaks, time reminder, reality check, time-on-site summary. |
| [tuning.md](tuning.md) | **Knob registry**: every tunable value, where it lives, what to watch. Metrics to watch. Discrepancies found. |
| [CHANGELOG.md](CHANGELOG.md) | Dated log of game-rule decisions. |

**Rule for contributors:** any change to game rules, the economy, scoring or a tunable value must update `tuning.md` and `CHANGELOG.md` in the same change (see root `CLAUDE.md`).

---

## The metagame on one page

### Layers

Each layer reuses the one below it. Only the first two touch the **season wallet**; contests and pools have their own isolated state.

| # | Layer | What the player does | Coins involved | Resets | Rewards (what is scored) |
|---|---|---|---|---|---|
| 1 | **Daily coins** | Nothing. 10,000 on day 1 of the month, then +1,000 per calendar day (New York), same for everyone, backfilled for late joiners | Season wallet | Monthly | Nothing; this is capacity, never score |
| 2 | **Season betting** | Singles and parlays on NBA/NFL (moneyline, spread, total, player props) | Season wallet | Monthly | Profit = realized net winnings |
| 3 | **Leaderboards** | Nothing extra; computed from layer 2 | None | Season board monthly; weekly board Mon-Sun | Season: profit (needs 10 settled bets). Week: realized profit (5 settled). League: profit on single-league bets (10). Group: season board restricted to members. Year: sum of monthly profits (50). Skill (Sharpness): z of beating the odds per graded leg (30 legs; 15 weekly) |
| 4 | **Contests** | Duels (1v1) and tournaments (many) with an identical 1,000-coin contest bankroll in a fixed window | Separate contest wallet; never touches season | Per contest | Final balance. Duels also move an Elo rating and Bronze..Diamond tier. Tournaments give a finish on the profile |
| 5 | **Pools** | Make picks (survivor, pick'em, prop pick'em); nothing staked | None | Per pool (a week, a month or the season-month) | Survival; correct picks (or confidence points); prop-entry points. Rank only, no coins |
| 6 | **Social / progression** | Groups with private boards, invite links, public profiles, follows, tail/fade of shared picks, reactions, a settled-only activity feed, 13 badges, shareable season recap, duel ratings | None | Groups, follows, badges and ratings persist; recaps are per month | Recognition only (referral count, rating, finishes, badges). No coin rewards |

Planned but not built: cosmetics, push/email notifications, missions, squares, brackets (see [social-and-progression.md](social-and-progression.md)).

### What each layer rewards

| Layer | Skill | Luck | Volume | Social |
|---|---|---|---|---|
| Season board | Low today (see "Luck vs skill") | High | Neutral-to-negative on expectation, positive on variance | None |
| Weekly board | Same as season, shorter horizon, fresh start each Monday | Higher (fewer bets) | Same | None |
| League board | Same, restricted to single-league bets | High | Same | None |
| Group board | Same as season, scoped to friends | High | Same | High (rivalry) |
| Duels | Medium: one opponent, small window, but Elo exposes persistent skill over many duels | High per duel | Low (a few bets is enough) | High (named challenges, ratings) |
| Tournaments | Low-medium | Very high (ranked on final balance, so variance wins) | Low | Medium (group tournaments) |
| Pools | Medium (picks, not prices) | Medium | None | High |

### Core loops

| Loop | Cadence | Steps |
|---|---|---|
| **Daily** | Every New York day | Allowance accrues (no claim button) -> browse tonight's NBA board (and NFL days) -> place singles/parlays -> bets settle automatically within hours -> check My Bets and board position |
| **Weekly** | Monday-Sunday (ET) | Weekly board resets Monday -> NFL Sunday Open (flagship tournament) -> duels in "tonight / weekend / week" windows -> weekly standings finalize at week end |
| **Monthly** | Calendar month (ET) | Everyone gets a fresh 10,000 wallet and zeroed season/league/group boards. Duel ratings, groups, referrals and profile history carry over |

### How the layers feed each other

```mermaid
flowchart TD
    A[Daily coins<br/>10,000 start + 1,000 per day] --> B[Season betting<br/>singles, parlays, props]
    B -->|settled bets| C[Monthly boards<br/>season / week / league / group]
    B -.->|no coins flow| D
    D[Contests<br/>duels and tournaments<br/>own 1,000 bankroll] -->|duel result| E[Duel rating + tier]
    D -->|tournament finish| F[Profile history]
    G[Pools<br/>picks only, no coins<br/>own standings, not on profiles yet]
    G -.->|group pools| H
    C --> H[Social layer<br/>groups, profiles, share links]
    E --> H
    F --> H
    H -->|follow, tail / fade, share open picks| B
    B -->|settled bets, duel results| J[Activity feed + badges<br/>settled info only]
    J --> H
    H -->|invite link / sign-up| I[Referrals<br/>group owner credited]
    I -->|new players| A
    H -->|challenges, group tournaments| D
    C -->|rank, rivalry| H
    M[Month rollover] -->|fresh wallet, boards reset| A
    C --> M
```

Reading the diagram: coins only ever flow A -> B (and back through payouts). The dotted edge is deliberate: contests, pools and the social layer are **isolated from the season wallet**, so nothing earned in them can inflate season standings or be farmed for season coins.

---

## Design tensions

Honest assessment of where the design pulls in two directions. "Findings" below are derived from the code; the simulation-based ones are labeled as such and were produced with throwaway scripts (not committed) on 2026-12-16.

### 1. Luck vs skill (uncapped long shots vs profit ranking)

| Fact (from code) | Consequence |
|---|---|
| No max stake except balance; no max payout (`ADR 0002`, owner decision). Parlays up to 10 legs (`MAX_PARLAY_LEGS`). | A 1,000-coin 10-leg parlay at -110 per leg pays 643,081 coins (profit 642,081) with fair-coin probability 1/1024 (about 0.1%). |
| Season score is realized profit, unbounded above. Downside is bounded: balance cannot go below 0, so the worst profit is minus coins granted so far (about -10,000 to -40,000). | Payoff is convex in variance: for anyone chasing the top of a large board, high-variance play beats careful play. |
| Eligibility is 10 settled bets of any size. | A "lottery ticket" player satisfies it with nine 10-coin bets plus one all-in parlay. |
| Every straight bet in the simulated book costs about 4.5-4.8% of stake in vig; parlay vig compounds (10 legs at -110: expected return 62.8% of stake). | Expected profit falls as turnover rises; only variance rises. |

Skill in the **simulated** feed (analysis of `packages/odds/src/simulated.ts`, 450 events x 5 pre-game snapshots, Mar-May 2026, outcomes modeled as the generator's own normal margin model):

| Market | Exploitable edge? |
|---|---|
| Spread, total, player props | None. Lines sit at the generator's expected value rounded to 0.5, prices never move; every bet loses about the vig (measured -4.4% to -4.6% on a full-year sample). |
| Moneyline | Yes, a little. The home price drifts +/-10 cents of decimal odds every 6 hours while the true probability does not. About 37% of games have a +EV side (NBA 38%, NFL 35%), with average best-side EV of about +2.5% (NBA +3.0%, NFL +0.45%). Spotting it needs comparing the moneyline price to the price implied by the spread line. |

So with the simulated provider, the board is mostly luck plus appetite for variance, with a thin skill signal on the moneyline. A real odds feed (ADR 0003) will change this; revisit then.

Levers if the owners want more skill signal (options, not decisions): a calibration/ROI side board using the already-stored no-vig probability per leg; ranking by a concave function of profit or percentile; weekly boards (already shorter horizon); contest formats that bound variance. A stake cap was the original answer and the owner removed it (see CHANGELOG).

### 2. Volume: does betting more help you rank?

Short answer: **not on expectation, and not through the rules; it helps only the tails.**

| Mechanism | Effect of betting more |
|---|---|
| Allowance | None. Fixed, equal for all, independent of activity (`seasonGrantedThrough`). You cannot earn more coins by betting. |
| Eligibility minimum | Binary. 10 settled bets (season, league), 5 (week). Bet 10 or 100: same eligibility. Count only breaks exact profit ties, which are rare. |
| Score | Absolute profit, not ROI. More turnover scales results in both directions. |
| Capacity | Not scarce. No stake cap and games settle in about 2.5-3.25 hours, so winnings can be re-staked many times a day. A low-volume player is not capacity-constrained. |
| Expected value | Negative for a no-edge player at about 4.5-4.8% of turnover (straights) and much worse for parlays. More volume lowers the median. |
| Variance | Grows with stake size and bet count. Extreme top ranks are held by high-variance play. |

Illustrative Monte Carlo (6 no-skill strategies x 2,000 players each, every pick a fair coin at -110, one 30-day month; not code-derived):

| Strategy | Median profit | 99th pct | Max seen | Avg turnover |
|---|---|---|---|---|
| A. 10 flat bets of 100 | -50 | 710 | 900 | 1,000 |
| B. 100 flat bets of 100 | -500 | 1,780 | 2,350 | 10,000 |
| C. 300 bets of 10% of balance | -9,388 | 19,739 | 941,130 | 165,452 |
| D. 30 bets of 50% of balance | -9,916 | 41,035 | 3,645,613 | 101,009 |
| E. nine 10-coin bets + all-in 10-leg parlay | -10,000 | -10,000 | 6,424,031 | 10,085 |
| F. 1,000-coin 5-leg parlay every day | -4,641 | 71,436 | 122,154 | 30,000 |

Reading: the more you bet and the bigger you bet, the worse the median and the fatter the top tail. In a mixed field the very top is taken by the high-variance strategies, while the conservative low-volume players sit in the upper-middle (they lose least). Volume is therefore **not a reliable path up the board**, but the board's headline spots are decided by who swung hardest and got lucky. If skill is the goal, that is the problem to solve (see tension 1).

Contest ranking has the same shape: tournaments rank on final balance of a 1,000-coin bankroll, so the way to maximize the chance of first place in a large field is high variance. Acceptable for a free, short, fun format; worth knowing before attaching prizes.

### 3. Late joiners (backfill)

| Fact | Effect |
|---|---|
| Wallet creation grants 10,000 plus 1,000 for every elapsed day, in one `daily_topup` entry. A player joining on day 10 holds 19,000; on day 31, 40,000. | Everyone has been granted the same total on any given day, so profit is comparable. |
| Profit is not normalized by time. | Late joiners have fewer days and fewer games to accumulate profit, and may not reach 10 settled bets near month end. |
| No stake cap. | A late joiner can deploy a large stack at once, giving bigger absolute swings (and bigger lottery tickets) than someone who built it up daily. |

Mitigations that exist: weekly board (fresh every Monday, 5-bet minimum); duels and tournaments (equal 1,000 for all); the month resets for everyone.

### 4. Busting (allowance accrual)

| Fact | Effect |
|---|---|
| Balance cannot go below 0. Under `MIN_STAKE` (10) a player cannot bet. | A busted player waits for the next New York day. |
| +1,000 per day arrives automatically and accrues if missed (one aggregated credit on next activity). | Busting is never a dead end; it costs a day of play, not the account. |
| Profit = balance + open stakes - granted; allowance raises both balance and granted. | The allowance never improves rank. A bust's losses are permanent for that month. |
| Climbing back needs a big hit (1,000 a day of capital). | Busted players have a rational incentive to take long shots ("nothing to lose"). That keeps them playing and adds variance to the top. The weekly board and contests are the fresh-start escape hatches. |

### 5. Contest coins vs season coins

| Fact | Effect |
|---|---|
| Contest wallets (`wallets.contestId` set, ledger kind `contest_grant`, 1,000 coins) are separate from the season wallet. Every season query filters `contest_id is null`. | No path moves coins between contests and the season. No laundering or farming. |
| Contests are free. | Free-roll format; nothing is risked, so contest play is allowed to be maximally high-variance. |
| Contest wallets are disposable. | They create no bankroll inflation. |
| Season "My Bets", record and profile exclude contest bets. | Contest results live on the contest page, duel rating and tournament finishes. |

### 6. What we deliberately rejected

_As of 2026-12-18 the owner reopened these for case-by-case review (except anything that breaks a hard rule in PRINCIPLES.md). Treat this table as history, not a ban._

| Feature | Why | Where decided |
|---|---|---|
| Login streaks, daily-streak rewards | Loss-aversion; punishes breaks. Allowance accrues regardless of activity | FEATURES.md |
| Loot boxes, spins, mystery rewards | Gambling within gambling | FEATURES.md, PRINCIPLES.md |
| "Place N bets" missions, volume grinds | Would pay for volume, which we want neutral | FEATURES.md |
| "Bet again" prompts, loss-chasing nudges, "come back and bet" pushes | Dark pattern | FEATURES.md |
| Parlay insurance, bet credits, deposit matches | Bait for loss-chasing; no deposits exist | FEATURES.md |
| Purchasable coins / top-up packs / boosts | Pay-to-win | PRINCIPLES.md |
| Cash-out as a real-money concept | No cash-out ever; a future "Close bet" is play-money only | PRINCIPLES.md, FEATURES.md |
| Max stake (1,000) and 100,000 payout cap | Owner wanted long shots to feel like the real thing | ADR 0002 revision |
| Rebuys that count against you | Replaced by the allowance | ADR 0002 history |
| Top-up to 10,000 | Replaced by fixed +1,000/day (see CHANGELOG) | ADR 0002 history |
| ROI or pure Brier as the headline ranking | ROI rewards tiny volume; Brier ignores price | ADR 0002 (original rationale) |
| Coin rewards for referrals | Referral is recognition only | `recordInviteSignup` docs |
