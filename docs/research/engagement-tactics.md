# Engagement and onboarding tactics: research and options

Status: research note, revised 2026-12-18 after the owner's change of direction (see `docs/PRINCIPLES.md`). Mission: maximize engagement (users, time on platform, referrals) among men 18-30. The owner steers the engagement/wellbeing balance case by case, so this note lays out trade-offs and gives no adopt/reject verdicts.

Hard rules (the only things marked "blocked"): no real money, no cash-out of any currency, no pay-to-win (money never buys bankroll, odds, or rank; free players are not disadvantaged in a way money can fix). Prizes are experiences and recognition, not cash equivalents.

Evidence caveat: operator onboarding details come from affiliate/review pages and general knowledge, and amounts change weekly. Retention numbers below mostly come from vendor blogs or a company's own reporting, are often correlational (users who opt in or keep a streak were already more engaged), and are not controlled estimates. Treat them as direction and order of magnitude, and plan to A/B test with holdouts.

## 1. Executive summary: top 10 levers, ranked by expected impact

1. **Friend groups with invite links and chat (Sleeper/ESPN model).** Sleeper reports that every league creator invites about 11 others, and an a16z post says over 90% of its growth was viral. ESPN Tournament Challenge reported 22.6M brackets in 2024. A Facebook developer guide says players with a friend in the game return more at day 1, 7, and 30 (no numbers given), and a CleverTap case study cites +30-35% month-on-month retention after adding friends lists and private tables. Highest impact for users, time, and referrals alike.
2. **Streaks with a forgiveness mechanic (freezes).** Duolingo reports 7-day-streak users are 2.4x as likely to return next day (observed, not causal) and a streak-wager A/B test lifted day-7 retention +14%. Strongest single habit loop; also the best-known source of "streak anxiety."
3. **Opt-in push notifications led by social events** (friend settled a slip, group invite, your pick locks soon, game starts). Vendor data: Airship 2017 reported about 190% higher 90-day retention for users who receive any push, restated in 2024 as about one-third higher; Localytics 2014 reported 62% vs 32% returning at one month. Expect a real but much smaller causal lift than headline numbers. The Bristol/CQU trial found marketing opt-out cut bets 23% and spend 39% in real-money betting, which shows how strongly offers and pushes move volume.
4. **Free play-money promos and boosts** (daily free boosts, "odds boost" tokens that cost nothing real, starter bonus). Mirrors DraftKings/FanDuel offers without cash. Boost fairness needs care: a boost given to everyone is fine, a boost purchasable with money is blocked.
5. **Daily reward with a growing ladder.** Fliff gives about 5,000 coins daily plus timed drops reported every ~2 hours. Evidence for login rewards is weak and mixed: one developer A/B test found no playtime lift, Mistplay found players preferred "daily play" over a 7-day streak requirement. Cheap to build, so test it.
6. **Season track (battle pass) with a free track and time-limited tiers.** Google Play data (2020, internal) shows pass participants have more sessions and better DAU/MAU, driven largely by the free track. Secondary sources claim large day-7 and day-30 lifts but are unverified. Expect moderate impact and high ongoing content cost.
7. **Leagues and weekly competitive tiers (Duolingo-style).** Duolingo credits leagues with part of its drop in churn (PocketGamer: 37% in 2022 vs 47% in 2020, not attributed to one feature). Friend-only and tier-based boards extend our existing seasonal leaderboard.
8. **Shareable moments (slip share cards, season recap).** Spotify Wrapped 2025: about 500M shares in the first day, up 41% year on year. Free acquisition and a recurring reason to return.
9. **Creator-led groups and tournaments.** Sleeper Media (100+ creators planned) and the Kick/Stake model show creators are the main acquisition channel for young men. Needs disclosure and creator relationships, no wagering sponsor.
10. **Mystery rewards for free coins and cosmetics** (unbuyable). Variable reward is the most potent reinforcement schedule: an FTC-hosted paper on a free-to-play game (about 2.5M users) found players were 40-50% more likely to open a loot box than replay a stage after losing, and rare-item arousal parallels slot response (J. Gambling Studies 2019). Highest regulatory and wellbeing sensitivity of the list even without purchase; flagged as such, not ruled out.

## 2. Onboarding teardown (first five minutes)

| App | Flow | Hooks | Friction |
|---|---|---|---|
| DraftKings / FanDuel | Email/SSO, identity (name, DOB, SSN last 4, address), geolocation, $5-$10 deposit in 2-5 min. Home feed of boosted/popular parlays. Offer: bet $5 get $100-$200 bonus bets; bonus bets expire in about 7 days. | One-tap pre-built parlays and boosts, push prompt, favorite-team follow | Heavy KYC but fast; real money before first bet |
| BetMGM / Caesars | Same KYC; first-bet "safety net" returns a loss as bonus bets | Loss-aversion relief on the riskiest bet | Rollover, expiry |
| PrizePicks / Underdog | Email signup, state check, deposit match (listings vary, e.g. Underdog 50% up to $1,000; PrizePicks "play $5 get $50" style). Over/under cards, 2-6 legs, Power/Flex. A PrizePicks posting shows a dedicated owner of new-user offers, referrals, and test-and-learn economics. | Simple cards instead of odds, boosted/discounted lines, Flex protection | Little odds education. Paid digital/CTV acquisition: PrizePicks cut Apple Ads CAC 71% via bid automation |
| Fliff | No deposit; about 5,000 coins at signup, 5,000 daily, timed drops, XP/badges/leaderboards, optional coin purchase | Play-money feel plus social feed, XP layer on two currencies | Low KYC until redemption (sweepstakes coins cash out, blocked for us) |
| Stake / Stake.us | Minimal KYC, wheel/bonus drops, rakeback, 15 VIP levels, hosts at top | Streamer co-signing, affiliate codes | Minimal |
| Kalshi / Polymarket | Bank/crypto link, markets browsed by topic, price as probability | Trending markets, viral ads | Low; 18-year-olds can trade sports contracts on Kalshi |
| ESPN Tournament Challenge | Free account, auto-fill bracket, up to 10 groups per bracket | Group invite, shareable bracket | Almost none |
| Sleeper | Create league, invite link, chat on nearly every screen, draft as an event | Chat-first, gifs/voice, viral invites | Needs friends |
| Duolingo / Strava | Duolingo: first lesson before signup, goal setting, streak from day 1, weekly leagues. Strava: first activity, kudos, clubs. | Immediate competence, then social reinforcement | Streak anxiety |

Pattern: value in under 90 seconds, a guided first action, an immediate reward, and an invite loop. Real-money apps fund the reward with bonus cash; we can fund it with free coins and cosmetics at no cost.

## 3. Tactic catalog

Fit key: OK = fits as is; Adapt = needs a play-money or no-pay-to-win adjustment; Blocked = violates a hard rule. Impact is expected engagement impact. Build cost: S/M/L.

| Tactic | Who uses it | Mechanism | Evidence of effect | Fit | Impact | Wellbeing risk | Build |
|---|---|---|---|---|---|---|---|
| Streaks (daily/weekly activity) | Duolingo, Snapchat, Fliff | Loss aversion, habit | 7-day streak: 2.4x next-day return (observed); wager test +14% D7 (Duolingo) | OK | H | M: streak anxiety, compulsive daily opens | S |
| Streak freeze / repair | Duolingo | Reduces churn at the break point | A secondary source claims -21% churn for at-risk users (unverified) | OK (earn freezes free; buying them with money is blocked) | M | L: softens streak pressure | S |
| Daily login reward ladder | Fliff, mobile games | Habit, reciprocity | Weak/mixed; one A/B showed no playtime lift; benchmark D7 about 9%, D30 about 3% for games | OK | M | M: trains daily opening | S |
| Timed coin drops (every ~2h) | Fliff | Interval reward, frequent checking | No public retention data | OK | M | M: high-frequency checking | S |
| Push notifications (social/event-driven) | All | Interruption, re-entry | Vendor claims +33% to +190% retention; 62% vs 32% month-one return (older) | OK (opt-in/OS permission) | H | M: scales with frequency and timing | M |
| Push promos / win-back | DK, FD, bet365 | Re-engagement offers | Bristol/CQU: opt-out of marketing -23% bets, -39% spend | OK with free-coin promos | H | H: ProPublica found up to 6 pushes/day aimed at risky bettors | M |
| Odds boosts (free, platform-funded) | DK, FD, bet365 | Perceived edge, urgency | No public lift data; core to operator promos | Adapt: free to all, no payment path | M | M: urgency, escalates stake size | M |
| Risk-free / second-chance first slip | BetMGM, Caesars | Loss-aversion relief | Operator staple, no public data | OK (coins) | M | L in play money | S |
| Welcome/bonus coins | All | Endowment, reciprocity | Standard; Fliff about 5,000 coins | OK | M | L | S |
| Referral rewards (cosmetic or free coins) | DK, FD, Robinhood | Social incentive, lower CAC | Robinhood tiers up to $15K stock/yr; DK $50-$500 bonus bets (affiliate-reported). No public conversion data. GetSocial claims socially acquired players retain up to 67% better | Adapt: rewards must not be sellable or purchasable | H | L | M |
| Friend groups + invite links | Sleeper, ESPN | Belonging, rivalry | 11 invites/league; 90%+ viral growth (Sleeper); 22.6M brackets (ESPN) | OK | H | L: pressure to keep up with group | M |
| Group chat | Sleeper, Discord | Social bonds | Sleeper built chat before fantasy | OK | H | L: needs moderation | M |
| Friend-only and tiered leagues | Duolingo, DFS | Social comparison | Churn 37% vs 47% (2022 vs 2020, not attributed) | OK | H | M: comparison stress | M |
| Season track / battle pass (free) | Fortnite and most F2P | Goal gradient, sunk effort, FOMO | Google Play: pass users have more sessions, better DAU/MAU; much of the lift comes from the free track | OK; paid premium tier needs care: cosmetics-only is fine, paid advancement toward rank/bankroll is blocked | H | M: expiring tiers add FOMO | L |
| Missions / quests (daily, weekly) | Duolingo, F2P games | Goal gradient | Common, little public lift data | OK | M | M: depends on whether tasks imply bet volume | M |
| Limited-time events and countdowns | Live-ops games | Scarcity, FOMO | Practitioner consensus; no controlled lift found | OK | M | M: urgency | M |
| Mystery rewards (free coins/cosmetics) | Stake wheel, Top Shot packs, games | Variable-ratio reward | FTC paper: 40-50% more likely to open a box than replay a stage; rarity drives arousal | Adapt: unbuyable, no cash-out; also unlocks must not affect rank | H | H: slot-like reinforcement | M |
| VIP-style tiers (status, perks) | DK, FD, Stake | Status, personalization | UKGC and ProPublica show it concentrates on heavy users | Adapt: free-tier-accessible, earned by activity, perks cosmetic/convenience only | M | H: pushes heavy use | M |
| Human VIP hosts | DK, Stake | Personal outreach | ProPublica/ex-host reports | OK in principle (support, not money perks) | L | H: targets the heaviest users | L |
| Rakeback-style rebates | Stake | Reframes losses as earnings | No public lift data | OK (coin rebate) | M | H: loss-linked reward | S |
| Leaderboards (seasonal, friends, most improved) | PrizePicks, DFS, Duolingo | Social comparison | Duolingo leagues (above) | OK | H | M | S |
| Social feed / tailing | Fliff, Action | Social proof | No public data | OK | M | M: copying | M |
| Creator/influencer groups and tournaments | Stake/Kick, Sleeper Media | Parasocial authority | Sleeper plans 100+ creators; Stake/Kick growth through streamers | OK (no wagering sponsor; disclosure) | H | M: ties to gambling-adjacent culture | M |
| Discord server / community | Sleeper, Stake | Belonging | Sleeper's banter lived on Discord first; no numbers | OK | M | L | S |
| Parlay / SGP builders and pre-built slips | DK, FD | Narrative, low effort | About 60% of 21-34 name parlays a favorite (Morgan Stanley) | OK | H | L in coins; teaching real hold is optional | M |
| Live in-game slips | bet365, all | Speed | Operators cite live betting as a large share of handle | OK | H | M: continuous action | L |
| Parlay insurance / near-miss framing | FD, DK | Reduces loss sting, near-miss arousal | Operator staple | OK | M | H: encourages longer parlays, near-miss reinforcement | S |
| Celebratory animations, sounds | DK, Fliff | Reinforcement | No public data | OK | M | M | S |
| Cosmetics (skins, frames, themes) | Fortnite, Top Shot | Self-expression | Core of F2P revenue; engagement effect not isolated | OK; selling cosmetics for money is not pay-to-win if they carry no gameplay effect | M | L | M |
| Team/league personalization | ESPN, Sleeper | Identity | Standard | OK | M | L | S |
| Share cards / season recap | Spotify Wrapped, Strava | Self-expression, free acquisition | Wrapped 2025: about 500M shares in a day, +41% | OK | M | L | S |
| Public track record / calibration | Kalshi, forecasting | Reputation | No public data | OK | M | L | M |
| Scheduled drafts / pick'em events | Sleeper, Underdog | Ritual, sunk effort | Sleeper drafts as events; no numbers | OK (ADR 0006) | M | L | M |
| Prediction-market-style props | Kalshi, Polymarket | Probability pricing | Close to 40% of men 18-34 reported using prediction markets (survey) | OK | M | M | M |
| Buy coins / top-up packs | Fliff, social casinos | Monetization | Core revenue elsewhere | Blocked (pay-to-win) | n/a | H | n/a |
| Paid advantages (odds, ranking, bankroll) | Various | Monetization | n/a | Blocked | n/a | H | n/a |
| Cash or cash-equivalent prizes, coin redemption | Fliff, sweepstakes | Real-value stakes | n/a | Blocked | n/a | H | n/a |

## 4. Recommended onboarding funnel

Ordered, aggressive-but-sane. Each step lists the default, then variants.

1. **Invite-landing or instant guest play.** Invite link shows the friend's group and a sample slip; account via email/SSO with an age gate. No invite: "start a group" or "join a public group for your team." Aggressive: allow a guest slip before signup (Duolingo first-lesson model); push account creation after the first win moment. Conservative: signup first, no guest play.
2. **Favorite team/league picker** (multi-select, skippable): drives feed, theme, group suggestions.
3. **Welcome pack.** Starting bankroll plus a visible cosmetic gift. Aggressive: a free "mystery welcome pack" with a one-time reveal animation. Conservative: a flat grant, no reveal.
4. **Guided first parlay**, pre-filled from tonight's slate for their team, with plain-English odds, payout, and implied probability. Aggressive: celebratory win animation and a free "second-chance" first slip. Conservative: tutorial tone, no extra payout.
5. **Day-1 quest line ("first five things").** Pick a team, place a single, build a 3-leg parlay, join a group, send a reaction. Aggressive: progress bar with a coin and cosmetic reward at completion, visible timer for a first-week bonus. Conservative: checklist, no timer.
6. **Start the habit loop.** Aggressive: a day-1 streak starts automatically with freeze tokens earned in week one, plus a daily reward ladder. Conservative: fixed daily allowance only (existing ADR 0002), no streak.
7. **Notification opt-in at a moment of value** (after the first settled slip or group join), explained and granular. Aggressive: ask at first slip and default social/event pushes on after opt-in. Conservative: default-off beyond friend/group events.
8. **Friend pull.** After first settled slip, offer a share card and invite with a reward for both sides. Aggressive: referral ladder with milestone cosmetics and coin bonuses. Conservative: share/invite only, no reward.
9. **Starter tournament.** Week-one pool for new players, same pick set, cosmetic and profile-mention prizes. Aggressive: weekly new-player tournaments with entry limited to a short window.
10. **"Your play" card** showing time, net coins, and tools as a feature. Variants: in the tour (conservative), in settings only (aggressive).
11. **Measure activation, not volume:** friend joined, first parlay built, first group message, D1/D7/D30 return, referrals per user, and time on site.

## 5. Metagame options (pick a package)

All three keep: monthly seasons with a clean reset (ADR 0002), friend groups with chat, share cards and season recap, cosmetics, and the no-pay-to-win rule.

**Conservative (close to the old doc).** Friend leagues and chat; leaderboards with friend-only and "most improved" boards; a small free season track of about 10 cosmetic tiers advanced by variety and learning missions (weekly at most); social-event push only; fixed daily allowance; no streaks, no countdowns, no mystery rewards, no VIP tiers. Expected impact: moderate; growth comes from groups and shares, with modest retention. Risk: lowest. Main downside: weakest habit loop and the lowest DAU/MAU, with competitors using daily hooks.

**Balanced.** Everything above, plus: streaks with earnable freezes; a daily reward ladder; weekly missions plus a limited-duration event each month; a 30-tier season track with free cosmetics and a flat paid cosmetic tier (no advancement purchases); opt-in pushes for events, friend results, and "your pick locks in 1 hour"; free platform-funded boosts capped per week; referral rewards with cosmetic milestones; creator-run public tournaments; calibration badges. Expected impact: high; the Duolingo and F2P evidence suggests streaks plus a daily rhythm are the biggest single retention step. Risk: medium, mainly streak anxiety, daily-open training, and urgency from events.

**Max engagement.** Everything in Balanced, plus: 50-60 tier season pass with time-limited tiers and weekly "challenge" rows; free mystery rewards (coins, cosmetics, boost tokens) on wins, milestones, and daily claims; VIP-style status tiers earned by activity with cosmetic and convenience perks and a community-manager contact; timed coin drops throughout the day; countdown timers on boosts and events; push on pick lock, game start, and win-back after 3 days away; live in-game slips and quick-pick markets; rakeback-style coin rebate; creator-led leagues with tiered rewards. Expected impact: highest on DAU, sessions, and time on site, with the largest uncertainty about retention beyond day 30 because novelty fatigue and reward inflation set in. Risk: high. It mirrors the reinforcement design of operators that regulators and journalists (ProPublica, UKGC, Bristol/CQU) link to heavier use, even though our currency is play money. Also higher build and live-ops cost and a more likely app-store or regulator scrutiny of mystery-reward mechanics even without purchase.

Open question for the owner: whether mystery rewards and urgency styling count as "engaging" or as the line to hold, and whether to cap them in the free tier or apply them identically (no pay-to-win means applying identically).

## 6. Sources

- Bristol/CQU randomised trial: https://www.bristol.ac.uk/news/2026/march/bombarding-gamblers-with-offers-greatly-increases-betting-and-gambling-harm.html
- Springer, inducement perceptions among young people: https://link.springer.com/article/10.1007/s11469-023-01173-0
- AIFS, young men and sports betting: https://aifs.gov.au/research/research-snapshots/weighing-odds-sports-betting-and-young-men
- ProPublica DraftKings VIP test: https://www.propublica.org/article/sports-gambling-draftkings-takeaways and https://www.gambling.com/us/news/propublica-test-exposes-draftkings-vip-push-on-risky-bettor
- VIP scrutiny: https://www.covers.com/industry/ex-vip-host-who-worked-with-jontay-porter-says-sportsbooks-rely-on-problem-gamblers-dec-8-2026 and https://www.covers.com/industry/sports-betting-operators-vip-programs-face-possible-review-feb-24-2025
- UKGC VIP monitoring: https://www.gamblingcommission.gov.uk/statistics-and-research/publication/high-value-customer-and-vip-scheme-monitoring-report
- Lords Library: https://lordslibrary.parliament.uk/?p=28875
- GambleAware: https://www.gambleaware.org/media/0xrns0z4/online-gambling-marketing-policy-paper.pdf
- Parlay hold/popularity: https://www.marketplace.org/story/2025/02/07/same-game-parlays-are-a-cash-cow-for-gambling-companies and https://www.legalsportsreport.com/214204/morgan-stanley-draftkings-fanduel-lead-as-sports-betting-demos-shift/
- Prediction markets and young men: https://www.cbsnews.com/news/prediction-markets-men-polymarket-kalshi/ and https://fortune.com/2026/08/31/kalshi-users-under-21-traded-3-9-billion-sports-prediction-markets-age-loophole-gambling-regulation/
- Kick/Stake streamers: https://www.nbcnews.com/tech/social-media/twitch-kick-streamer-gambling-deals-rcna95672 and https://www.gamcare.org.uk/news-and-blog/blog/what-does-streaming-have-to-do-with-gambling
- Stake.us VIP: https://insider-gaming.com/sweepstakes-casinos/stake-us-vip/
- Fliff: https://www.gambling.com/us/sportsbooks/social/reviews/fliff and https://track360.io/blog/fliff-social-sportsbook-operator-affiliate-teardown-2026
- DK/FD offers (affiliate, illustrative): https://www.cbssports.com/betting/news/draftkings-promo-code and https://www.oddschecker.com/us/insight/football/nfl/20260207-draftkings-invite-code-earn-$50-per-friend-you-refer-for-super-bowl-lx
- PrizePicks/Underdog: https://rotogrinders.com/fantasy/prizepicks-vs-underdog, https://prizepicks.com/helpcenter/types-of-promotions, https://sacra.com/research/underdog-fantasy, https://www.apptweak.com/en/case-studies/prizepicks, https://www.teamworkonline.com/sports-technology-jobs/prize-picks/prizepicks-jobs/senior-manager-new-user-promotions-2158507
- Robinhood referrals: https://robinhood.com/us/en/support/articles/tiered-referrals-program/
- Duolingo: https://blog.duolingo.com/how-duolingo-streak-builds-habit, https://blog.duolingo.com/duolingo-leagues-leaderboards/, https://www.lennysnewsletter.com/p/duolingo-streaks, https://www.pocketgamer.biz/how-duolingo-has-gamified-learning/
- Push retention: https://www.airship.com/newsroom/urban-airships-mobile-app-retention-study-for-key-industry-verticals/, https://www.airship.com/blog/push-notification-strategy-customer-retention/, https://www.mobileworldlive.com/old_latest-stories/push-notifications-boosts-app-engagement-retention-localytics/
- Battle pass: https://www.gameanalytics.com/blog/battle-passes-mobile-gaming, https://deconstructoroffun.com/blog/2022/6/4/battle-passes-analysis
- Daily rewards: https://devforum.roblox.com/t/do-daily-rewards-actually-keep-players-retention/3556728, https://business.mistplay.com/resources/mobile-game-retention-benchmarks
- Loot-box/variable reward: https://www.ftc.gov/system/files/ftc_gov/pdf/simonovamano.pdf, https://link.springer.com/doi/10.1007/s10899-019-09913-5
- Friends and retention: https://developers.facebook.com/documentation/games/retain/building-social-games, https://clevertap.com/blog/head-digital-works-rockets-retention/, https://www.pocketgamer.biz/news/69197/mobile-gamers-referred-through-social-recommendation-have-up-to-67-higher-retention/, https://arxiv.org/abs/1702.08005
- Live-ops events: https://clevertap.com/blog/liveops-building-blocks/, https://appsflyer.com/blog/measurement-analytics/liveops-changing-gaming-landscape
- Sleeper and creators: https://a16z.com/announcement/investing-in-sleeper, https://techcrunch.com/2019/08/14/fantasy-football-app-sleeper-nabs-vc-funding-to-take-on-espn, https://www.expa.com/news/founder-spotlight-sleeper, https://blog.sleeper.com/introducing-sleeper-media-a-creator-centric-media-business/
- ESPN Tournament Challenge: https://espnpressroom.com/us/press-releases/2025/03/espn-tournament-challenge-2025-no-1-bracket-game-back-for-fans-with-bracketbrain/
- Spotify Wrapped: https://techcrunch.com/?p=3072762 and https://routenote.com/blog/spotify-wrapped-2025-record-breaking-launch/

Not verified by search: Stake.us retention data, Strava engagement data, NBA Top Shot, Discord-specific growth figures, and the NYT "Bettors Beware" series.
