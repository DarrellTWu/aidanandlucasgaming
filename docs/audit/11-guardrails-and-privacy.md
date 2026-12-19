# 11 — Binding guardrails, player protection and privacy

_Audited 2026-12-19 on the working branch. Scope: the three hard rules in `docs/PRINCIPLES.md` (no real money, no cash-out, no pay-to-win), the engagement and healthy-play mechanics (ADR 0010, `docs/game-design/healthy-play.md`, push), and personal data. No source changed._

Per `CLAUDE.md`, the owner decides engagement-versus-wellbeing trade-offs case by case. Findings marked **Bug** contradict the project's own docs. Findings marked **Design choice** are trade-offs for the owner, with options, not verdicts. Legal points are questions to put to counsel. They are not legal advice.

Earlier findings referenced, not repeated: S-03 (the 18+ attestation can be cleared via `update-user`), S-04/S-05 (rate limits, push SSRF), F-01/F-02/F-04/F-05 (prize board luck, duel forfeits, finish XP, XP farming), T-07 (ledger cascade).

---

## G-01 A real-world season prize is advertised with no rules, and its legal classification is open
- **Severity:** High (before any prize is awarded or advertised outside the circle). **Status:** Design choice plus legal question.
- **Evidence:** `packages/core/src/tuning.ts:239-242` ("Season champion wins tickets to a game" / "Placeholder prize. Official rules to come."). It is shown on the Board, Leaderboards, sign-up, join and `/welcome`, and in the leaderboard OG image (`apps/web/src/server/og/cards.tsx:198-208`). `PRINCIPLES.md` itself says "verify with counsel before launch" and calls prize law an open question.
- **Why it matters:** A real prize awarded on the results of play-money betting is the element most likely to change how the product is classified. Questions for counsel:
  1. **Prize + chance + consideration.** Entry is free today. Would a paid subscription (`docs/design/subscription-proposal.md`) count as consideration if subscribers get anything that touches competition, even cosmetic flair on prize boards? Is an equal free entry route needed, and does "no purchase necessary" wording need to be shown?
  2. **Skill versus chance.** F-01 shows that the season board is largely luck (one skill-free account has a 32% chance to beat the honest #1). In places that test whether skill predominates, that weakens a "contest of skill" position. Fixing F-01 helps both fairness and the legal case.
  3. **Cash equivalent.** Game tickets can be resold. Is that a "cash equivalent", which PRINCIPLES forbids?
  4. **Eligibility.** Age (18 or 21?), residency and "void where prohibited". Some US states require registration or bonding of prize promotions above set values.
  5. **Fulfilment data.** Prizes need the winner's real name and address, and above some values tax reporting. None of this is designed, and it adds personal data (see G-11).
- **Options for the owner:** (a) Keep the banner but link to draft official rules (eligibility, how to claim, identity check, one prize per person per F-01, no purchase necessary). (b) Change the copy to "Prize to be announced" until counsel signs off. (c) Use recognition-only prizes (trophy, Hall of Fame) until the legal review is done.

## G-02 "Top 10" and "Top 100" prize lines imply prizes that don't exist
- **Severity:** Medium. **Status:** Bug (the copy contradicts the docs).
- **Evidence:** `apps/web/src/components/leaderboard-table.tsx:96,106` renders "🎟️ Top 10 prize line" and "🎟️ Top 100 prize line". `standing-card.tsx:36-38` shows "N coins to top 10". But `docs/game-design/progression.md:179` says "Prizes: season champion only", and `tuning.md:242` says lines are "UI only; no payout attached". The only rewards at those ranks are XP and a trophy (board-finish XP).
- **Why it matters:** Advertising a prize tier with nothing behind it is a consumer-trust problem, and possibly a promotions-law problem once a real prize exists.
- **Suggested fix:** Use "Prize line" only for rank 1. Label the others "Top 10" and "Top 100" (or "Trophy line"), or name what is actually awarded ("Top 10: trophy + 2,500 XP").

## G-03 The ARCHITECTURE "Guardrails in code" claim describes an entitlements table that does not exist
- **Severity:** Low. **Status:** Docs drift.
- **Evidence:** `docs/ARCHITECTURE.md:92` says the subscription guardrail is "Enforced by keeping entitlements in a separate table that `core` betting/ranking functions never read". No such table or code exists (no `entitlement` matches anywhere; there is no payments code). The guardrails that do hold today: `ledger_kind` (`schema.ts:93`) has no deposit or withdrawal kind; every ledger write is a stake, payout, close, grant or top-up (`repo/bets.ts`, `wallets.ts`, `futures.ts`); there is no route that turns coins or XP into anything outside the game; referrals pay recognition and XP only (`packages/core/src/achievements.ts:83,87`).
- **Suggested fix:** Change it to future tense ("will be enforced by…"). When Pro is built, back the claim with an import rule (`no-restricted-imports`: `core`, ranking and XP modules may not import the entitlements repo) and a test, so the claim has a check behind it.

## G-04 Parts of the subscription proposal conflict with its own "money never buys XP or eligibility" rule
- **Severity:** Medium (a proposal, nothing built). **Status:** Design choice for the owner.
- **Evidence and options:** `docs/design/subscription-proposal.md`
  - Line 23: Pro-only "custom group competitions". Group tournaments, brackets and leagues pay finish XP and move rating (F-04), and XP boards are ranked. If only payers can create XP-paying competitions, money buys XP opportunities, which line 6 forbids. Option: keep creating competitions free, and make only the branding and theme Pro.
  - Line 22: "full bet history export (CSV)" is a paid perk. Where data-access or portability rights apply (for example GDPR Art. 15/20, CCPA "right to know"), a copy of your own data must be free. Option: a free basic export (JSON or CSV of bets and ledger), with Pro adding analytics on top.
  - Line 21/17: prize eligibility is the same for both tiers (good). Keep it explicit in the official rules (see G-01 point 1).
  - Line 30: "Insights" as a soft edge is already flagged by the author. That is the owner's call.

## G-05 Taking a break doesn't cover brackets or leagues, and a break gets punished there
- **Severity:** Medium-High. **Status:** Bug (gap in ADR 0010 enforcement).
- **Evidence:** `assertNotOnBreak` is called only in `repo/contests.ts:252,298,339` and `repo/pools.ts:207,419,489,568`. `joinBracket` (`repo/brackets.ts:106`), `joinLeague` (`repo/leagues.ts:93`), `createBracket` (`:59`) and `createLeague` (`:58`) do not call it. Brackets and leagues (ADR 0009) were added after ADR 0010 and never wired in. Worse, matches scheduled during a break are duels in which the player's bets are refused (`betPlacementRefusal` covers contest wallets), and a side with no bets **loses** (F-02, `packages/core/src/contests.ts:120`). Rating drops and the player is knocked out. League members cannot leave once the season has started (`leagues.ts:115`), so a 30-day break means four weekly losses. The daily bet limit has the same effect.
- **Why it matters:** The protective tool costs the player standing, which discourages using it. `healthy-play.md` says a break refuses "contest entries", and brackets and leagues are contests to players.
- **Suggested fix:** Call `assertNotOnBreak` in the four functions above. For matches that fall in a break, void the match with no rating change, or let the opponent advance without changing the rating of the player on a break. This fits the F-02 fix (no rating change when a side never bets). Add a test per path.

## G-06 The push daily cap can be exceeded (race)
- **Severity:** Medium. **Status:** Bug (contradicts "at most 4 a day", `tuning.ts:225`, and the opt-in copy "never more than a few a day", `push-opt-in.tsx:117`).
- **Evidence:** Each notification is delivered from Next's `after()` (`push-services.ts:165-177`), whose p-queue has unbounded concurrency (`next/dist/server/after/after-context.js:34`). `deliverPush` reads `countPushedToday` (`push-services.ts:133`, `repo/push.ts:78-85`) and writes `pushedAt` only after the network send (`:156-159`). When one tick settles several of a player's bets, every delivery sees the same count, and all of them send.
- **Suggested fix:** Claim a slot atomically before sending. Options: a per-user advisory lock around count-and-mark, or `UPDATE notifications SET pushed_at = now WHERE id = $1 AND (SELECT count(*) …) < cap RETURNING id`, then send. Add a test that delivers 6 notifications concurrently.

## G-07 Quiet hours, the daily cap and the streak-at-risk evening are all on New York time
- **Severity:** Medium. **Status:** Design choice. The copy is honest about it (`push-opt-in.tsx:134`).
- **Evidence:** `packages/core/src/push.ts:12-17` uses `bookHourFor` (New York). Quiet hours are 23:00 to 08:00 NY (`tuning.ts:221-223`). For a Pacific player, pushes start at 05:00. For a UK player, quiet hours run 04:00 to 13:00 and pushes arrive until 04:00.
- **Options:** (a) Store the browser's `Intl.DateTimeFormat().resolvedOptions().timeZone` at push opt-in, and apply quiet hours and the streak-at-risk hour in that zone (the day boundary can stay NY). (b) Keep NY time and restrict the beta to US Eastern. (c) Let the player choose quiet hours.

## G-08 Streak-at-risk push fires even when a freeze already protects the streak
- **Severity:** Low. **Status:** Design choice (consistent with the doc, but the message doesn't match the facts).
- **Evidence:** `push-services.ts:213-231` selects `current`, `lastDay` and `breakUntil` but not `freezes`. The copy says "A quick visit today keeps it going" (`packages/core/src/notifications.ts:183-189`), yet a held freeze keeps it going anyway. The copy is otherwise careful ("nothing to lose but XP").
- **Options:** Skip the push when `freezes > 0`, which uses fewer of the 4 daily slots. Or change the copy to "A freeze will cover today if you can't make it". Or keep it as is (more engagement, slightly misleading).

## G-09 ADR 0010 still says wellbeing wins every conflict
- **Severity:** Low. **Status:** Docs drift.
- **Evidence:** `docs/adr/0010-healthy-play.md:3` ("wellbeing wins any conflict with engagement") and its "no streak language" principle, against `PRINCIPLES.md:3` (owner decides case by case, 2026-12-18). The product now has streaks, streak-at-risk pushes and daily missions. `onboarding-and-metagame.md:12` already notes the change. ADR 0010 doesn't.
- **Suggested fix:** Add a dated "Amended" note to ADR 0010. Say that the healthy-play tools themselves keep calm copy, and that the overall balance is now the owner's call per PRINCIPLES.

## G-10 Engagement mechanics inventory (for the owner's case-by-case decisions)
- **Severity:** Info. **Status:** Design choices. Each works as documented unless a finding above says otherwise.

| Mechanic | Where | Works as documented? | Trade-off and options |
|---|---|---|---|
| Play streak + freezes, pauses on break | `repo/streaks-missions.ts:38-53` | Yes; breaks pause it (good) | Streak-at-risk nudge: see G-07, G-08 |
| Streak-at-risk push (20:00 NY, streak ≥3, not on break, once a day) | `push.ts:34-40`, `push-services.ts:210` | Yes, except G-07 time zone | Could add a per-type off switch (today it sits under "achievements") |
| Daily missions (3, one reroll) | `packages/core/src/missions.ts:80-96` | Yes; no stake minimum, none rewards losing (matches `onboarding-and-metagame.md:44`) | "Hit an underdog +X", "Win 2 bets" and "Place 3 parlays" push toward variance and volume. Option: weight learning and social templates higher for players who hit the reality check that day |
| Push cap 4/day, quiet hours | `tuning.ts:221-225` | **No**: G-06 race | — |
| "A tougher day" reality check (≥5,000 net loss today) | `health-panels.tsx:65-90` | Yes; no win-back copy (good). Copy says "more than" where the rule is "at least" (trivial) | It renders **below** the prize banner and "N coins to top 10" (`app/page.tsx:33-36`). Option: on a tougher day, show the reality check first and hide the gap line |
| Standing card "N coins to top 10", days left | `standing-card.tsx:31-43` | Yes | A loss-chasing affordance (gap in coins, countdown). Engagement-positive; owner's call |
| Daily +1,000 refill, Close bet, win celebrations | economy, `win-moment` | Yes | Near-miss copy ("one leg away") searched for and **not found** (good) |
| Daily bet limit, time reminder, breaks | ADR 0010 | Yes for bets, contests and pools; **no** for brackets and leagues (G-05). Instant removal of the limit: F-08 | Option: a cooling-off delay on raising or removing a limit (ADR rejected it for breaks only) |
| 18+ attestation | `auth-forms.tsx:39-42`, `auth.ts:99-101` | Create-time only; S-03 bypass | Waitlist form has no age statement (`beta-forms.tsx:26`). No link to problem-gambling help anywhere; for a product that pitches itself as displacing real-money gambling, a quiet "Need help with gambling?" link on /me#limits costs nothing |

## G-11 No privacy policy, terms, or official rules, and no consent at sign-up
- **Severity:** Medium (High before a public launch). **Status:** Missing.
- **Evidence:** No `/privacy`, `/terms` or rules routes in `apps/web/src/app/`. Sign-up has only the age checkbox (`auth-forms.tsx:39-42`). Personal data stored, all undisclosed: email and verification state (`schema.ts:33-34`); IP address and user agent on every session (`:55-56`, Better Auth default); push endpoint, keys and user agent (`:1052-1055`); waitlist email plus free-text note from **anonymous** visitors (`:1117-1118`); per-day time-on-site (`:821-835`); referral links (`:42-44`); the `alg_ref` cookie (`ref-capture.tsx:14`, 30 days). No real names are collected (display name only), and no email appears on any public page (checked `lib/data.ts`, OG cards, the feed).
- **Suggested fix:** A short privacy notice (what is stored, why, who processes it: Vercel, Neon, Upstash, browser push services; retention; how to delete), terms (play money, no cash value, conduct, moderation), and prize rules (G-01). Link them from sign-up, with "By creating an account you agree…", and from the footer.

## G-12 No account deletion or data export, and the schema blocks deletion
- **Severity:** Medium. **Status:** Missing (03-security notes Better Auth `deleteUser` is off).
- **Evidence:** No delete or export path in the app. `bets.user_id`, `bet_groups.user_id` and `groups.owner_id` reference `user.id` with no `onDelete` (`schema.ts:239,280,383`), so even a manual delete fails for any player who has bet. 31 other FKs cascade, including wallets, which cascade into the ledger (T-07). `docs/design/group-chat-proposal.md` promises "deleting your account deletes your messages", but nothing exists to do that.
- **Why it matters:** Deletion and access requests are a legal expectation in many places and a basic trust feature. A hard delete would also change other players' contest, bracket and league history.
- **Suggested fix:** Anonymise instead of hard-deleting. Replace email with a tombstone, set the display name to "Former player #n", delete sessions, accounts, push subscriptions, activity days, play settings and the waitlist row, and keep bets and ledger rows (no personal data) so standings stay intact. Add a self-serve "Delete account" on /me (re-enter password) and a free JSON export (see G-04).

## G-13 Retention: only notifications are pruned
- **Severity:** Low. **Status:** Missing.
- **Evidence:** `pruneOldNotifications` (60 days, `tuning.ts:217`, `notification-services.ts:314`) is the only retention job. Sessions with IP and user agent, `user_activity_days`, waitlist emails (kept even after the person is invited and signs up), and idle push subscriptions are kept forever.
- **Suggested fix:** Add to the tick: delete expired sessions after 30 days, activity days older than about 13 months (the "Your play" panel uses one week), waitlist rows once invited plus 30 days or once the email has an account, and push subscriptions with no success in 90 days. Record the periods in the privacy notice.

## G-14 Profiles and settled bets are public and indexable by default
- **Severity:** Low. **Status:** Design choice (PRINCIPLES: "public track records are core").
- **Evidence:** `getProfile` (`lib/data.ts:569-618`) serves signed-out visitors: season profit and rank, record, the last 20 settled bets, duel rating, tournament finishes, trophies and follower counts. `/u/[displayName]` sets no `robots` (only the missing recap and achievement pages are `noindex`). Every settled bet is public by URL (`lib/data.ts:645`). Open bets are correctly private unless the player opts in (`schema.ts:45`).
- **Options:** (a) Keep it public, but `noindex` profiles so search engines don't link a display name (often a real name or handle) to betting history. (b) Add a "Private profile" toggle (visible only to people you follow or share a group with). (c) Keep it as is and disclose it in the privacy notice.

## G-15 Third parties and logs
- **Severity:** Low. **Status:** Minor.
- **Evidence:** No analytics or tracking scripts (good, matches ADR 0010). Raw client IPs are used as Upstash keys (`server/rate-limit.ts:65`). Push payloads are encrypted end to end by web-push, so push services see only the endpoint and timing. Logs: `console.error("[sign-up]", e)` (`app/actions.ts:161`) and similar log raw errors. A Postgres unique violation includes `Key (email)=(…)` in its detail, so emails can reach Vercel logs.
- **Suggested fix:** Hash IPs (HMAC with a server secret) before using them as rate-limit keys. Log `e.code` or `e.message` without driver `detail` on auth paths. List Vercel, Neon, Upstash and push services as processors in the privacy notice. If EU users are expected, treat `alg_ref` as non-essential (consent) or make it session-only.

---

## What's done well
- **No money paths at all:** no payment code, no deposit or withdrawal ledger kinds, and no transfers between accounts. Referrals pay recognition and XP only.
- The subscription proposal states the no-pay-to-win constraint precisely and lists exclusions (no XP boosts, rerolls or freezes for money), and progression.md flags paid prize eligibility as a conflict with the rule.
- Healthy-play tools are enforced on the server in the db layer. A break cannot be shortened, closing a bet is still allowed, and a break pauses the streak and suppresses the streak-at-risk push.
- Copy is careful: "Play money only. Coins have no cash value." on the slip and share pages, the reality check has no win-back wording, no near-miss messaging, and the streak push says there's "nothing to lose but XP".
- Time on site is first-party only and shown to the player. No third-party trackers.
- Pseudonymous by design: no real names, and no emails on any public surface. Sharing open picks is opt-in and off by default.

## Not covered
- Legal conclusions (counsel needed: G-01, G-04, G-11, G-12).
- The content of a Pro billing flow (not built), and group chat moderation (proposal only).
- Live verification of push delivery against real push services. G-06 was established by reading the code; it was not reproduced.
- Accessibility of the healthy-play surfaces (see 09).
