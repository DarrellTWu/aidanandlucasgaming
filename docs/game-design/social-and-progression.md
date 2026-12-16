# Social and progression

Source of truth: `packages/db/src/repo/groups.ts`, `apps/web/src/lib/data.ts`, `apps/web/src/server/services.ts` (`registerSignup`), `apps/web/src/lib/{schemas,validation}.ts`, `docs/FEATURES.md`. Pools are covered in [pools.md](pools.md) (in progress).

## Built today

### Accounts

| Rule | Value |
|---|---|
| Age gate | 18+ attestation checkbox at sign-up (required) |
| Display name | 3-20 characters: letters, numbers, underscore; unique (looked up case-insensitively) |
| Email + password | Email required; password 8-128 characters; no email verification yet |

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
| Reward | **None.** Recognition only, never coins (code comments; PRINCIPLES). The count is shown as "Friends you've brought in" |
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

Not shown: open bets, contest bets, balance.

### Shareable bets (`/bet/<id>`)

A bet's page is visible to anyone once it is settled, and to its owner at any time. Open bets of others are not shown (no pick leaking before the game). The Share button is hidden on open bets.

### Ratings and tiers

Only the duel Elo rating exists (Bronze to Diamond; see [contests.md](contests.md)). It is the only persistent skill-like score besides current-season profit. Calibration is stored but not yet shown ([leaderboards](leaderboards-and-ranking.md)).

## Planned (not built)

From FEATURES.md, in its build order. Verdicts are the catalog's.

| Feature | Verdict | Note |
|---|---|---|
| Tail / fade a bet | Adopt | Credit the original bettor |
| Activity feed | Adopt | Settled bets only |
| Reactions on bets | Adopt | Lightweight |
| Follow top players | Adopt | Their settled bets only |
| Group chat / trash talk | Adopt (later) | Needs moderation tooling |
| Achievements / badges | Adopt | Skill and variety based ("Hit a 5-leg parlay", "Won 3 duels in a row", "Top 10% calibration") |
| Season recap ("Wrapped") | Adopt | Shareable monthly card |
| Ranks with promotion / relegation | Adopt | Per season |
| Daily/weekly missions | Adapt | Optional, variety-based, never "place N bets", no punishment for skipping |
| Cosmetics (avatars, slip themes, flair) | Adopt | Subscription perk; never affects odds, bankroll or rank |
| Calibration stats on profiles | Phase 4 | Data already collected |
| Notifications | Adapt | Opt-in, informational only; no "come back and bet" |
| Healthy-play tools (time summaries, break reminders) | Adopt | Phase 3; hooks into place-bet flow |
| Knockout brackets, group weekly-matchup leagues | Adopt | Compose duels |
| Survivor, pick'em, prop pick'em, squares | Adopt | See [pools.md](pools.md) |

Rejected (see [README](README.md#6-what-we-deliberately-rejected)): login streaks, loot boxes, volume missions, loss-chasing nudges, coin rewards for referrals.
