# Engagement and onboarding tactics: research and recommendations

Status: research note, 2026-12. Guardrails (binding): no real money, no cash-out, no pay-to-win, no dark patterns, no streaks, no urgency or countdown styling, no "bet again" nudges. Wellbeing beats engagement (`docs/PRINCIPLES.md`).

Evidence caveat: operator onboarding flows below are composites from affiliate/review pages and general knowledge of the apps. Affiliate sources disagree on amounts and change weekly, so treat specifics as illustrative. Harm findings come from journalism, regulators, and academic work (sources at the end).

## 1. Executive summary

1. The real-money playbook is: cheap first bet, large "bonus bets", then a drip of offers and push notifications. A 2026 randomised trial (Bristol/CQU, n=227) found that opting out of direct marketing meant 23% fewer bets and 39% less spend. **Offers and pushes drive volume, so we skip them.**
2. Onboarding that works best is social, not promotional. Sleeper reports that each new league invites about 11 other people, and ESPN Tournament Challenge reported 22.6M brackets in 2024 (groups, a shared pick, free). **Make "join a friend's group by link" the primary path.**
3. Young bettors love parlays (Morgan Stanley: about 60% of 21-34s name parlays/SGPs as a favorite). The product hook is the parlay, and the harm is that books hold roughly 20%+ on them versus 4-6% on singles. We can keep the fun part with no house edge in coins, and teach what the real hold is.
4. Streaks (Duolingo), daily rewards (Fliff's 2-hour and daily coin drops) and VIP tiers are the strongest retention tools and the most dark-pattern-adjacent. Reject streaks and login rewards. Keep the fixed +1,000/day allowance (ADR 0002), which is not login-gated.
5. VIP hosts and loss-chasing offers are the worst practice. ProPublica's 2026 test got a reporter who mimicked problem gambling invited into DraftKings VIP, with up to six pushes a day. Our inverse: wellbeing tools surfaced as features, and no personalized "win-back".
6. Variety and learning can substitute for volume. Missions should reward trying a market type, reading odds, joining a group, and making a calibrated pick, never "place N bets".
7. Identity beats currency. Team and league personalization, cosmetics, public track records, and rivalry carry engagement without money (Strava kudos/clubs, Sleeper chat, Top Shot-style collectibles without trading for cash).
8. Free seasonal tracks (battle-pass style) are fine if they are free, cosmetic-only, completable at low volume, and have no FOMO expiry styling.
9. Streamer/influencer culture (Stake/Kick) is the main acquisition channel for young men into gambling. We can use creator-led groups and tournaments without any wagering sponsor, and with disclosure.
10. Kalshi/Polymarket show the demand: surveys cite close to 40% of men 18-34 using prediction markets. A free, no-risk place to play with friends is a real alternative if the fun bar is as high.

## 2. Onboarding teardown (first five minutes)

| App | Flow in practice | Notable hooks | Friction |
|---|---|---|---|
| DraftKings / FanDuel | Email/SSO, then identity (name, DOB, SSN last 4, address), geolocation check, deposit ($5-$10 min) in 2-5 min. Land on a home feed of boosted/popular parlays. Offer: bet $5 get $100-$200 in bonus bets, some versions only if first bet wins. Bonus bets expire in about 7 days. | Pre-built parlays, "boosts" with one tap, push permission prompt, favorite-team follow. | KYC is heavy but quick. Real money before first bet. |
| BetMGM / Caesars-style | Same KYC. "First-bet safety net": loss returned as bonus bets (up to large caps) | Soft loss-aversion relief on the first, riskiest bet | Rollover and expiry terms |
| PrizePicks / Underdog | Email signup, state check, deposit with match (Underdog 50% up to $1,000 bonus cash in one listing; PrizePicks "play $5 get $50" style). Pick player over/under cards, 2-6 legs, entry as Power or Flex play. | "Demons/goblins" (higher payout on harder lines / lower on easier), Flex Friday protected plays, simple cards instead of odds | Almost no education on implied odds or the payout math |
| Fliff (social sweepstakes) | No deposit. About 5,000 coins plus 1 sweepstakes coin at signup, daily login coins, frequent timed drops (reported every ~2 hours), optional coin purchase. Sweepstakes coins redeem for cash. | Play-money feel with a real-money path; friends/social feed | Low KYC until redemption. Cash-out is the loophole we reject. |
| Stake / Stake.us | Crypto or sweepstakes, minimal KYC, wheel/bonus drops, rakeback, 15 VIP levels, personal hosts at the top. | Streamer co-signing, code-based affiliate signups, rakeback as "free money" | Minimal at entry |
| Kalshi / Polymarket | Signup, link bank/crypto, browse markets by topic, buy "Yes/No" at a cents price. | Pricing as probability, trending markets, viral ads | Kalshi lets 18-year-olds trade sports contracts |
| ESPN Tournament Challenge | Free account, make bracket (auto-fill/BracketBrain assist), join up to 10 groups per bracket. | Group invite, shareable bracket, group chat of bragging | Almost none (this is the model) |
| Sleeper | Create league and invite link, chat is on almost every screen, draft is an event. | Chat-first, gifs/voice, viral invites | Needs friends to start |
| Duolingo / Strava (non-gambling) | Duolingo: first lesson before signup, goal setting, streak from day 1, leagues weekly. Strava: record first activity, kudos from followers, clubs and challenges. | Immediate competence, then social reinforcement | Duolingo's streak anxiety is the well-known downside |

Pattern across all of them: value in under 90 seconds, a guided first action, and a reward delivered at once. The real-money apps pay for this with bonus cash and urgency. We pay with a good first parlay and friends.

## 3. Tactic catalog

Verdict key: ADOPT / ADAPT / REJECT.

| # | Tactic | Who uses it | Mechanism | Verdict | How we'd do it (or why not) |
|---|---|---|---|---|---|
| 1 | Welcome bonus | DK, FD, all | Endowment, reciprocity | ADAPT | Everyone starts with the same 10,000 coins. No promo codes. A one-time "starter slip" is a tutorial, not a prize. |
| 2 | Odds boosts | DK, FD, bet365 | Perceived edge, urgency | REJECT | Odds are the same for everyone (fairness). No timed boosts. |
| 3 | Profit boosts | DK, FD | Escalating reward on bets | REJECT | Volume driver. |
| 4 | Risk-free / second-chance first bet | BetMGM, Caesars | Loss aversion relief | REJECT | Hides risk. Our first bet is already free. |
| 5 | Deposit match | Underdog, PrizePicks | Sunk cost, anchoring | REJECT | No deposits. Also forbidden by pay-to-win rule. |
| 6 | Parlay insurance | FD, DK | Reduces fear of near-misses | REJECT | Encourages longer parlays. |
| 7 | Streaks | Duolingo, Snapchat | Loss aversion | REJECT | Guardrail. |
| 8 | Daily login reward | Fliff, mobile games | Habit, variable reward | REJECT | Fixed +1,000/day exists with no login or claim requirement. |
| 9 | Push notifications | All | Interruption, FOMO | ADAPT | Opt-in per type: friend settled a slip, group invite, weekly digest. No promotional pushes, none after loss. |
| 10 | VIP/loyalty tiers and hosts | DK, FD, Stake | Status, personalization | REJECT | ProPublica, Senate letters, UKGC. Replace with free cosmetic ranks (see section 5). |
| 11 | Leaderboards | PrizePicks, DFS, Duolingo leagues | Social comparison | ADOPT | Already built (seasonal). Add friend-only boards and "most improved". |
| 12 | Social feeds / tailing | Fliff, Action, Sleeper | Social proof, copying | ADAPT | Group feed of picks. Tailing allowed, but credit original picker. Show tail results honestly. |
| 13 | Influencer picks | Stake/Kick, tout sites | Authority, parasocial | ADAPT | Creator-run public groups/tournaments with disclosure. Never sponsored by a gambling company. |
| 14 | Popular parlays pre-built | DK, FD | Reduces effort | ADAPT | "Friends' slips" and "slate of the day" with plain-English odds. Label hold equivalents. |
| 15 | SGP builders | FD, DK | Narrative betting, high hold | ADOPT | Core fun (PRINCIPLES: wild bets are the point). Show real-world combined probability next to payout. |
| 16 | Live in-game betting | bet365, all | Speed, continuous action | ADAPT | Allow, no rapid-fire micro-bets. No "next play" markets. |
| 17 | Cash-out | bet365, DK | Partial control illusion | REJECT | Guardrail (also a loss lever). |
| 18 | Near-miss framing | Slots, SGP "1 leg away" | Dopamine on almost-wins | REJECT | Never highlight "missed by 1 leg" in a celebratory way. Settled slips show facts. |
| 19 | Celebratory animations | DK, Fliff | Reinforcement | ADAPT | Short, subtle, wins and learning. Share / See leaderboard only (existing rule). |
| 20 | Variable rewards | Slots, Stake wheel | Intermittent reinforcement | REJECT | No random drops. |
| 21 | Loot / mystery boxes | Mobile games, Top Shot packs | Gambling mechanic | REJECT | Guardrail. Cosmetic unlocks are deterministic. |
| 22 | Referral bonuses | DK, FD | Social incentive, CAC | ADAPT | Reward both sides with a cosmetic, not coins. Group joining as the invite, no volume requirement. |
| 23 | Friend leagues | Sleeper, ESPN groups | Belonging, rivalry | ADOPT | Core. Private groups with invite link, chat, season board. |
| 24 | Group chat | Sleeper, Discord | Social bonds | ADOPT | Group chat with slip embeds. Moderation and mute. |
| 25 | Team personalization | ESPN, Sleeper | Identity | ADOPT | Favorite team/league at signup, themes, team-first home feed. |
| 26 | Content / podcasts | Barstool, Action | Parasocial, education | ADAPT | Short "how odds work" explainers, creator collab, no promo. |
| 27 | Discord community | Sleeper, Stake | Community, belonging | ADOPT | Official server with moderator-led channels, wellbeing channel pinned. |
| 28 | Fantasy-style drafts | Sleeper, Underdog | Event, ritual, sunk effort | ADAPT | Scheduled group "pick drafts" as social events (pool play, ADR 0006). |
| 29 | Pick'em flex plays | PrizePicks | Partial payout reduces regret | ADAPT | Allowed in pools as scoring tiers, with simple math shown. |
| 30 | Demon/goblin lines | PrizePicks | Risk-reward tiers, hidden edge | ADAPT | Explicit "safe/stretch" label with the payout vs. true probability. No concealed odds shifting. |
| 31 | Missions / quests | Mobile games, Duolingo | Goal-gradient | ADAPT | Learning and variety missions (section 5). Never volume. |
| 32 | Battle pass | Fortnite | Progress, FOMO | ADAPT | Free only, cosmetic, no expiry anxiety, achievable with low play. |
| 33 | Seasonal resets | Games, our monthly seasons | Fresh start | ADOPT | Already core (ADR 0002). Pair with season recap. |
| 34 | Prestige / ranks | Games | Status | ADAPT | Cosmetic badge for seasons completed and calibration, not bankroll. |
| 35 | Cosmetics | Fortnite, Top Shot | Self-expression | ADOPT | Slip skins, profile frames, team themes. Earned or subscription, never sold per item with randomness. |
| 36 | Rakeback | Stake | Reframes losses as earnings | REJECT | Loss-linked reward. |
| 37 | Loss reminders / reality checks | FD "Reality Check" | Awareness | ADOPT | Show time, net coins, tools as a feature in a "Your play" card (ADR 0010). |
| 38 | Public track record / calibration | Kalshi, forecasting | Reputation | ADOPT | Brier/calibration badges, "best calibrated" boards. |
| 39 | Rewarded tutorials | Duolingo, games | Competence | ADOPT | See section 4. |
| 40 | Share cards | Strava, Spotify Wrapped | Self-expression | ADOPT | Season recap and slip share image, no promo code. |

## 4. Onboarding recommendations (ordered)

1. **Invite-first path.** An invite link opens a landing page showing the friend's group and a sample slip. Account creation takes email/SSO only (no KYC; age gate and attestation). If no invite, offer "start a group with one tap" or "join a public group for your team".
2. **Favorite team/league picker** as step one after signup (multi-select, skippable). Home feed, theme, and default group suggestions follow from it. Cost: seconds. Payoff: identity.
3. **Guided first parlay with a practice slip.** A pre-filled slip from tonight's slate for the user's team; steps explain leg, odds, payout, and why the combined odds multiply. Result is a real slip (coins), labelled "your first slip". Plain-English panel: "Odds of 3.0 means 100 coins returns 300. Implied chance is about 33%."
4. **"First 5 things" mission list** (checklist, no timer, no rewards beyond cosmetics): pick a team, place a single, build a 3-leg parlay, join a group, send a message or reaction. Complete in any order, any day.
5. **Explain odds simply and honestly.** Toggle American/decimal/implied probability. Show "real-money books typically keep about 4-6% on singles and 20%+ on parlays", framed as why we exist, not as a scare.
6. **Healthy-play tools shown early as features.** Slide 3 of the tour: "Your play card" (time, net coins, session reminders, limits, pause). Positive framing: "Set your own pace."
7. **Starter tournament.** Week-one pool for new players only, same pick set for everyone, scored on picks (ADR 0006), a safe place to learn against equals. Top finishers get a cosmetic and a profile mention.
8. **Friend-pull without pressure.** After first settled slip, offer share card and group invite (Share / See leaderboard only). No "bet again".
9. **Notification opt-in is explained and granular**, default off for anything beyond friend and group events.
10. **Measure onboarding by activation without volume:** friend joined, first parlay built, first group message, tools viewed. Not bets per user.

## 5. Metagame recommendations

- **Seasons (monthly, existing).** Season recap card (best call, best group moment, calibration). Reset gives a clean start; ranks reset but cosmetics persist.
- **Free season track.** About 10 tiers per season, advanced by variety/learning missions (trying a new league, a prop, an SGP, reading the odds explainer, joining a group event). Rewards are cosmetic: slip skins, avatar frames, emote reactions. All completable in under about 20 bets per season. Nothing disappears with urgent styling; past tracks can be browsed.
- **Missions that reward variety and learning:** "Call an underdog correctly", "Bet three sports in a season", "Complete the odds explainer", "Beat the favorite pick in your group". Cap daily mission slots at zero (no daily). Weekly at most, and low count.
- **Ranks without volume.** Ranking by calibration, season profit with the existing settled-bet minimum, and a "most improved" board so low-volume players can win. Do not add rank decay for inactivity.
- **Group metagame.** Group seasons, group badges, rivalry weeks (head-to-head group vs. group), a commissioner role, and trophy case. Social obligation is the strongest retention, so keep it voluntary and mutable.
- **Creator tournaments.** Streamers or podcasters run a themed pool (coin only, free entry), prizes experiences and recognition per PRINCIPLES. Require disclosure and age-appropriate content.
- **Anti-patterns to monitor:** missions that imply a minimum bet count, any reward tied to losing, any time-limited FOMO styling, reward cadence that trains daily opening. Track time-on-site per user and surface it to them (ADR 0010).
- **Subscription value (non-P2W):** more cosmetic slots, advanced analytics, bigger groups, custom group themes, early access to features. No coins, odds, or ranking effect.

## 6. Sources

- Bristol/CQU randomised trial on direct marketing and harm: https://www.bristol.ac.uk/news/2026/march/bombarding-gamblers-with-offers-greatly-increases-betting-and-gambling-harm.html
- Springer, inducement perceptions among young people: https://link.springer.com/article/10.1007/s11469-023-01173-0
- AIFS, Weighing up the Odds (young men): https://aifs.gov.au/research/research-snapshots/weighing-odds-sports-betting-and-young-men
- ProPublica DraftKings VIP test: https://www.propublica.org/article/sports-gambling-draftkings-takeaways and https://www.gambling.com/us/news/propublica-test-exposes-draftkings-vip-push-on-risky-bettor
- VIP scrutiny and ex-host account: https://www.covers.com/industry/ex-vip-host-who-worked-with-jontay-porter-says-sportsbooks-rely-on-problem-gamblers-dec-8-2026 and https://www.covers.com/industry/sports-betting-operators-vip-programs-face-possible-review-feb-24-2025
- UK Gambling Commission VIP monitoring: https://www.gamblingcommission.gov.uk/statistics-and-research/publication/high-value-customer-and-vip-scheme-monitoring-report
- Lords Library briefing on gambling advertising and young people: https://lordslibrary.parliament.uk/?p=28875
- GambleAware marketing policy paper: https://www.gambleaware.org/media/0xrns0z4/online-gambling-marketing-policy-paper.pdf
- Parlay hold and popularity: https://www.marketplace.org/story/2025/02/07/same-game-parlays-are-a-cash-cow-for-gambling-companies and https://www.legalsportsreport.com/214204/morgan-stanley-draftkings-fanduel-lead-as-sports-betting-demos-shift/
- Kalshi/Polymarket and young men: https://www.cbsnews.com/news/prediction-markets-men-polymarket-kalshi/ and https://fortune.com/2026/08/31/kalshi-users-under-21-traded-3-9-billion-sports-prediction-markets-age-loophole-gambling-regulation/
- Kick/Stake streamer gambling: https://www.nbcnews.com/tech/social-media/twitch-kick-streamer-gambling-deals-rcna95672 and https://www.gamcare.org.uk/news-and-blog/blog/what-does-streaming-have-to-do-with-gambling
- Stake.us VIP/rakeback: https://insider-gaming.com/sweepstakes-casinos/stake-us-vip/
- Fliff: https://www.gambling.com/us/sportsbooks/social/reviews/fliff
- DraftKings/FanDuel welcome offers (affiliate, illustrative): https://www.cbssports.com/betting/news/draftkings-promo-code
- PrizePicks/Underdog: https://rotogrinders.com/fantasy/prizepicks-vs-underdog and https://prizepicks.com/helpcenter/types-of-promotions
- Duolingo gamification: https://blog.duolingo.com/how-duolingo-streak-builds-habit
- Sleeper: https://techcrunch.com/2019/08/14/fantasy-football-app-sleeper-nabs-vc-funding-to-take-on-espn and https://www.expa.com/news/founder-spotlight-sleeper
- ESPN Tournament Challenge: https://espnpressroom.com/us/press-releases/2025/03/espn-tournament-challenge-2025-no-1-bracket-game-back-for-fans-with-bracketbrain/

Not covered by search: the NYT "Bettors Beware" series itself, NBA Top Shot, Strava engagement data, Discord. Entries for those rely on general knowledge and should be verified.
