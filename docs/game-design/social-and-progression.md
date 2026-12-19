# Social and progression

Source of truth: `packages/db/src/repo/{groups,social,achievements}.ts`, `packages/core/src/{social,achievements,tuning}.ts`, `apps/web/src/server/{services,social-services}.ts`, `apps/web/src/lib/{data,schemas,validation}.ts`, `docs/FEATURES.md`. Pools are covered in [pools.md](pools.md). Tunables: [tuning.md](tuning.md) sections 7 and 11.

## Built

### Accounts

| Rule | Value |
|---|---|
| Age gate | 18+ attestation checkbox at sign-up (required); the time is stamped server-side and cannot be cleared or changed afterwards |
| Display name | 3-20 characters: letters, numbers, underscore; unique (looked up case-insensitively). Set at sign-up; no rename feature. The same rules are enforced on any later update (auth update hook), and Better Auth's `update-user` endpoint is closed |
| Email + password | Email required; password 8-128 characters; no email verification yet |
| Private beta gate (`BETA_GATE=on`; default off) | Sign-up needs a beta code (8 characters, lookalike-free alphabet; admin-made at `/admin/beta`; optional max uses and expiry; revocable) or a valid group invite link (`BETA_ALLOW_GROUP_INVITES`, default on). `?ref=` share links alone do not grant access. Emails in `ADMIN_EMAILS` may sign up with the secret `BETA_BOOTSTRAP_CODE` (owner bootstrap; the email alone is not enough). Only accounts whose user ID is in `ADMIN_USER_IDS` can open `/admin/beta`. Existing accounts and sign-in are never gated. Signed-out visitors can join a waitlist (email + optional note, deduped, no emails sent) |

### Groups (private leagues)

| Rule | Value | Code |
|---|---|---|
| Create | Name 1-40 characters. Creator becomes owner and first member | `createGroup`, `GROUP_NAME_MAX` |
| Join | Only through the group's invite code (link `/join/<code>`). Idempotent | `joinGroupByCode` |
| Invite code | 10 characters from a 31-symbol alphabet with no 0/O/1/l/I lookalikes (about 8 x 10^14 codes). One permanent code per group. Any member can see and share it | `INVITE_CODE_LENGTH`, `CODE_ALPHABET` |
| Limits | 50 groups per user; 500 members per group | `MAX_GROUPS_PER_USER`, `MAX_MEMBERS_PER_GROUP` |
| Leave | Anyone can leave. If the owner leaves, ownership passes to the longest-standing member. The last member leaving deletes the group | `leaveGroup` |
| Removal | No kick or ban; the code cannot be rotated | n/a |
| Privacy | Group pages are visible to members only | `getGroupPage` |
| Board | The season board for members only (same formula, 10-bet minimum); no weekly or league view | [leaderboards](leaderboards-and-ranking.md) |
| Tournaments | Any member can create group tournaments (see [contests.md](contests.md)) | |
| Rate limits | Create: 5 burst, refill 5 per hour. Join: 10 burst, 10 per 10 minutes. Invite preview: 30 burst, 30 per 10 minutes, per IP | `POLICIES` |

### Referrals

| Rule | Detail |
|---|---|
| What counts | A **new sign-up** through a group invite link. The sign-up stores `signup_invite_code` and `referred_by_user_id` |
| Who is credited | The **group owner** at that time, not the member who shared the link. No self-referral |
| First sign-up wins | The referral is recorded only if the user has no recorded invite code yet |
| Reward | **No coins, ever** (PRINCIPLES). Recognition ("Friends you've brought in") plus **100 XP to the referrer** once, when the referred player completes the Rookie quests (`XP_REFERRAL`; progression.md section 2). Applies to group-invite and share-link referrals alike. The referrer also gets an in-app **Social** notification (`referral_rookie`): "<name> finished their rookie quests: +100 XP" (once per referred player) |
| Share-link referrals | Shared links carry `?ref=<displayName>` (see Share cards). A visitor's first valid `ref` is kept in the `alg_ref` cookie (30 days) and recorded at sign-up through the same `referred_by_user_id` column (no new table). **Group invite wins**: a sign-up that already has an invite code or referrer is not overwritten. Unknown names, malformed values and self-referrals are ignored; signed-in visitors are not captured |
| Visibility | Only on your own profile |
| Group join | The new user is also joined to the group; a full group still records the referral but does not join |
| Not counted | Existing users joining a group by link are not referrals; the count has no time window |

### Profiles (`/u/<displayName>`, public)

| Shown | Detail |
|---|---|
| Season profit, rank, settled bets | From the current season board; rank is null if below the minimum |
| All-time record | Won / lost / push over season bets (void and contest bets excluded) |
| Recent bets | Last 20 settled season bets (any non-open status) |
| Duel rating | Elo, tier, W-L-D record |
| Tournament finishes | Latest 8 finished tournaments: rank of N entrants or "did not play" |
| Groups in common | With the viewer, if signed in and not yourself |
| Friends brought in | Yourself only |
| Followers / following, follow button | Everyone |
| Badges | Earned badges (yourself: also locked ones) |
| Recap links | One per season you have a wallet for |
| Open picks | Only if the owner shares them and the viewer shares a group (up to 10, tail/fade enabled) |

Not shown: other open bets, contest bets, balance.

### Shareable bets (`/bet/<id>`)

A bet's page is visible to anyone once it is settled, and to its owner at any time. Open bets of others are shown only if the owner turned on "share my open picks" and the viewer shares a group with them (contest bets never). Bets can carry reactions and tail/fade buttons. The Share button is hidden on open bets.

### Share cards (viral loop)

Every celebratory or brag-worthy page has a 1200x630 image (`next/og`, Arcade League look, bundled Fredoka and Nunito fonts under `apps/web/src/assets/fonts`, OFL licences alongside) and large-card metadata (`og:image` and `twitter:card = summary_large_image`, absolute URLs from `BETTER_AUTH_URL`, else the request host). Images live at `/og/...` and are built only from public data: never balances, never open bets the viewer may not see.

| Card | Page it previews | Shows |
|---|---|---|
| `/og/bet/<id>` | `/bet/<id>` | Up to 4 legs (+N more), odds, stake to payout, WON / LOST / PUSH / OPEN stamp, net profit on wins, player name with avatar, frame, level and main. Open bets render only for viewers allowed to see them (owner; opted-in group co-members); crawlers and everyone else get a generic brand card with no data and no caching |
| `/og/profile/<name>` | `/u/<name>` | Level, title, avatar and frame, main, first fandom badge, season rank, season profit, record, top 3 showcase badges |
| `/og/achievement/<name>/<id>` | `/u/<name>/achievements/<id>` (new public page, earned badges only; others 404) | Tier, XP, description, "X% of players have this", earned date |
| `/og/recap/<name>/<season>` | `/u/<name>/recap/<season>` | "Wrapped": season profit, rank, best hit, biggest winning parlay, favourite team (most-bet team in moneyline and spread legs) |
| `/og/leaderboard` | `/leaderboard` | Top 3 of the season profit board on a podium and the placeholder prize line |

Share buttons (`ShareButton`: Web Share API, else copy the link with a toast) are on settled bets (bet page, My Bets, feed, win moment), the level-up sheet, profile, `/me/achievements` (each earned badge), the achievement page, the recap and the season leaderboard. Open bets have no Share button. A signed-in sharer's name is appended as `?ref=` automatically.

### Ratings and tiers

Duel Elo (Bronze to Diamond; see [contests.md](contests.md)) is the only persistent skill-like score besides current-season profit. Calibration is stored but not yet shown ([leaderboards](leaderboards-and-ranking.md)); the Calibrated badge is its only surface.

### Follows

| Rule | Detail |
|---|---|
| Follow / unfollow | Any signed-in user can follow another from their profile. Idempotent; following yourself is refused. Rate limit `follow` |
| Effect | Followees' feed items appear in your feed. Following does **not** reveal their open picks (that is the share setting below) |
| Shown | Follower and following counts on the profile |

### Sharing open picks (opt-in)

A profile setting "Share my open picks with friends (group members)", **default off**, can be turned off at any time (rate limit `settings`). When on, **members of any group you share** can see your open **season** bets (never contest bets) in the feed's "shared picks" panel, on your profile, on group pages and on the bet's page. Settled bets are public regardless. Followers who share no group with you never see open picks.

### Tail / fade

| Rule | Detail |
|---|---|
| What | On a visible open bet of someone else, "Tail" copies its picks to your slip; "Fade" flips every pick (home/away, over/under; a spread line flips sign) |
| When | Only while the original is open, a season bet, not your own, visible to you (shared), and **every** game still `scheduled` and not started |
| Price | Always the market's **current** price for each pick (never the original bettor's); you choose your own stake; the slip re-validates odds as usual. If a market is closed or the other side is missing, the tail is refused |
| Attribution | The slip carries `tailedFromBetId` and `tailMode`. On placement the server re-proves the slip is exactly the same picks (tail) or exactly the flipped picks (fade); otherwise `tail_invalid` and the bet is not attributed. Contest bets cannot tail or fade |
| Counts | Each bet shows "N tailed . M faded" = distinct users per mode |
| Credit | Recognition only, no coins. A tail by the bettor themselves does not count toward Tastemaker. Rate limit `tailPrepare` |

### Reactions

Fixed, emoji-free set: Fire, Clap, Laugh, Ice cold (SVG icons). One reaction per user per item: choosing the same kind removes it, a different kind replaces it. Targets: feed items (`activity`) and bets. You can only react to what you can see (a visible feed item, or a bet you may view). Rate limit `react`. No comments or free text.

### Activity feed (`/feed`, compact panel on the board)

Only **settled information** is written, so a pick is never leaked early. Items are keyed (idempotent) and written at settlement or finalization.

| Kind | Written when | Key | Rule |
|---|---|---|---|
| `bet_win` | A season bet settles `won` | `bet:<id>` | Profit (payout - stake) >= 1,000, **or** a parlay of 3+ legs, **or** a single at +500 or longer |
| `bet_loss` | A season bet settles `lost` | `bet:<id>` | Stake >= 500 |
| `duel_result` | A duel finalizes | `duel:<contest>:<user>` | One item per player: won / lost / draw against the named opponent. Group-scoped if the duel is a group's |
| `tournament_finish` | A tournament finalizes | `tourney:<contest>:<user>` | Entrants who played and finished top 3, in tournaments with 4+ entrants |
| `achievement` | A badge is earned | `ach:<user>:<id>` | Always |
| `group_join` | A new member joins a group (or signs up through its invite) | `join:<group>:<user>` | Group-scoped |

Pushes, voids and contest bets are never news. Who sees an item: the viewer's followees plus members of the viewer's groups, never the viewer's own items; items scoped to a group are shown only to its members. Newest first, keyset pagination, 20 per page on `/feed`, 5 in the board panel. The same visibility test gates reactions.

### Achievements (badges)

Skill, variety and milestone based; no volume grinds. There are now **43 achievements** in five categories and five tiers (bronze to diamond), each paying tier XP once (never coins). The full list with exact criteria, rarity, the showcase and the `/me/achievements` page live in [progression.md](progression.md) section 7. Evaluated from the player's facts and granted idempotently (unique per user and badge) whenever something relevant happens: a bet settles, a contest finalizes (for every entrant), a bracket or league ends, someone tails one of your bets, a friend signs up through your group invite, a coin board closes, or a signed-in page renders. Each grant writes a feed item and a notification. Shown on the profile (up to 3 pinned in the showcase; the owner also sees locked ones) and on recaps. Contest bets never count.

The original 13 ids are unchanged: `first_win`, `three_leg_club`, `long_shot`, `calibrated`, `duelist`, `giant_slayer`, `podium`, `two_sport`, `contrarian`, `tastemaker`, `prop_star`, `recruiter` (a friend signed up through your group invite) and `rookie` (all seven Rookie quests).

### Starter checklist and Rookie (onboarding v1)

A card on the Board for signed-in players until all five are done or the player hides it (stored per user in `user_onboarding`; hiding never affects progress or the badge). Any order, no timers, no countdown or urgency styling, no streaks. Every item except the first is derived from existing data:

| Item | Done when |
|---|---|
| Read how odds work | The player opened `/learn/odds` while signed in (`user_onboarding.odds_guide_read_at`) |
| Place a single | Any bet of theirs with exactly one leg |
| Build a parlay | Any bet of theirs with two or more legs (parlay, same-game parlay, teaser, round robin child) |
| Join or start a group | Member of at least one group |
| React to a bet or follow a player | At least one reaction given or one follow |

Rookie is evaluated with the other badges (`starterComplete` in the achievement facts) and granted when the odds explainer is opened or the Board is viewed with the list complete; it writes the usual feed item. After sign-up without an invite the player lands on `/welcome` (starting coins read from `SEASON_START_BANKROLL` and `DAILY_ALLOWANCE`); with an invite they land on the group page with a small welcome banner.

### Notifications (`/notifications`, bell in the header)

In-app only (web push and email are later, reusing the same table and kind registry). Informational: plain factual copy, no urgency, no "come back and bet". The bell shows the unread count (9+ cap) and is rendered by the server, so it refreshes on navigation (no polling). `/notifications` lists the latest 50, grouped Today / Earlier (New York calendar day); clicking an item marks it read and goes to its link; "Mark all read" clears the rest. Rows older than 60 days are pruned by the tick.

| Kind | Category | Emitted when | Dedupe key |
|---|---|---|---|
| `bet_settled` | Bets | A season bet settles (won/lost/push/void). A round robin sends one for the whole group, when its last parlay settles (stake and payout summed). Contest bets and Close bet cash-outs do not | `bet:<bet or group id>` |
| `duel_challenge` | Competitions | A named player is challenged (open challenges notify nobody) | `duel-challenge:<contest>` |
| `duel_accepted` | Competitions | Your challenge is accepted | `duel-accepted:<contest>` |
| `contest_finished` | Competitions | A duel or tournament you played finalizes, with your rank or duel result. Bracket matches report through the bracket instead | `contest:<contest>` |
| `pool_round` / `pool_eliminated` / `pool_finished` | Competitions | Survivor round survived / you are eliminated / any pool finalizes (your rank, or win) | `pool-round:<pool>:<round>`, `pool-out:<pool>`, `pool-final:<pool>` |
| `bracket_result` | Competitions | Your bracket match resolves (advance, knocked out, or champion) | `bracket:<bracket>:<round>` |
| `group_join` | Social | Someone joins a group you own (invite link or sign-up through it) | `join:<group>:<user>` |
| `followed` | Social | Someone follows you (unfollow then refollow does not re-notify) | `follow:<follower>` |
| `tailed` | Social | Someone tails or fades your shared bet | `tail:<their bet>` |
| `achievement` | Achievements | A badge is earned | `ach:<badge>` |
| `recap_ready` | Achievements | The previous month's recap exists for you (everyone who played it) | `recap:<season>` |

Settings (on `/me`): four toggles, Bets, Competitions, Social, Achievements, stored per user (`notification_prefs`; no row means all on). A muted category is never created, so nothing appears if it is turned back on. Emission never blocks or undoes the action behind it. Knobs: [tuning.md](tuning.md).

### Season recap (`/u/<name>/recap/<season>`)

Public, shareable page (with social preview text) for one player and calendar-month season. Available for any past or current season in which the player has a season wallet (future seasons and unknown players 404). For the current month it says "so far".

| Shown | Rule |
|---|---|
| Profit and rank | From that season's board; rank is empty ("Unranked", needs 10 settled bets) below the minimum; "of N ranked" |
| Record | Won-lost-push of settled season bets (voids excluded) |
| Duels | Won-lost-draw of duels finalized inside the season window |
| Biggest hit | The won bet with the largest profit (payout - stake), linked, labeled by its pick or "N-leg parlay" |
| Best sport | Highest-profit league over bets whose legs are all in one league (pushes count as 0); shown only if that profit is above 0 |
| Badges earned | Achievements whose earned time falls inside the season |

## Planned (not built)

From FEATURES.md. Verdicts are the catalog's. Squares (the one pool-adjacent format not built) is still planned; "Won 3 duels in a row" and "Top 10% calibration" style badges are not among the 13 above.

| Feature | Verdict | Note |
|---|---|---|
| Group chat / trash talk | Adopt (later) | Needs moderation tooling |
| Ranks with promotion / relegation | Adopt | Per season |
| Daily/weekly missions | Adapt | Optional, variety-based, never "place N bets", no punishment for skipping |
| Cosmetics (avatars, slip themes, flair) | Adopt | Subscription perk; never affects odds, bankroll or rank |
| Calibration stats on profiles | Phase 4 | Data already collected |
| Notifications | Adapt | Opt-in, informational only; no "come back and bet" |
| Healthy-play tools (time summaries, break reminders) | Adopt | Phase 3; hooks into place-bet flow |
| Squares | Adopt | Free group party game, unranked |
| Knockout brackets, group weekly-matchup leagues | Adopt | Compose duels |

Notifications are built (see Built, "Notifications"). Rejected (see [README](README.md#6-what-we-deliberately-rejected)): login streaks, loot boxes, volume missions, loss-chasing nudges, coin rewards for referrals.
