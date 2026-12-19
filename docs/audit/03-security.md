# 03 — Security audit

Scope: every `"use server"` file in `apps/web/src/app/`, every route handler (`app/api/**`, `app/og/**`), the private beta gate, admin authorization, cron, rate limiting, redirects, XSS, push, headers, secrets and privacy claims. Audited at `028aab6`. Findings are logged as they were found (not sorted by severity). "Confirmed" means proven by reading the code path end to end or by a scratch script; "Plausible" means the code allows it but it depends on deployment config or was not exercised.

Scratch proofs live in `/tmp/claude-0/s/855350282358/scratchpad/` (not committed).

---

## S-01 Game outcomes are predictable: simulated results are a pure function of a public, weak seed

- **Severity:** High (integrity of every leaderboard, contest, pool and duel; Critical if the repo is or becomes public)
- **Status:** Confirmed (scratch script)

**Evidence**
- `apps/web/src/server/provider.ts:5` — `new SimulatedOddsProvider({ seed: process.env.ODDS_SEED ?? "alpha" })`
- `packages/odds/src/simulated.ts:24` — "Every output of this provider is a pure function of (seed, event id, now)".
- `packages/odds/src/simulated.ts:273-276` — `finalScore` uses `rngFor(\`${seed}|score|${f.id}\`)`; no server-side secret, no randomness drawn at settle time.
- `.env.example:23` and `docs/HANDOFF.md:49,80` tell the deployer to set `ODDS_SEED=alpha` (the same value as the default).

Proof (`scratchpad/pred/predict.test.ts`): with seed `alpha`, at 2026-12-18T19:56Z, asking the provider about `sim-nba-2026-12-19-0` (status `scheduled`, starts 2026-12-19T00:00Z) "as of" a day later returns `final 129–113`. Anyone with the source can do the same for every scheduled game, every prop and every futures market and bet only on known winners.

Even with a non-default seed, fixtures (`fixturesForDay`, `simulated.ts:217-223`) and prices are derived from the same seed and are shown to every user, so a short or human-chosen seed can be brute-forced offline by matching the public board, after which all results are known.

**Why it matters:** the whole product is a competition (leaderboards, contests, pools, brackets, duels). A single player who reads the repo, or a former collaborator, wins everything with certainty. "No pay-to-win" is moot if there is "read-to-win".

**Suggested fix:** require `ODDS_SEED` in production (fail closed like `BETTER_AUTH_SECRET`), generate it with `openssl rand -base64 32`, remove the literal `alpha` from `.env.example`/HANDOFF, and keep it secret. Better: derive *outcomes* from a separate secret (`ODDS_RESULT_SECRET`, HMAC of event id) that is independent of the seed that drives the public fixtures/prices, so knowing the board never helps recover results. Treat a leaked secret as an incident (rotate, void open bets).

---

## S-02 Admin role = "session email is in ADMIN_EMAILS", but emails are never verified

- **Fixed 2026-12-19:** admin is now by user ID (`ADMIN_USER_IDS`, `isAdminUser`); `ADMIN_EMAILS` only enables the bootstrap sign-up. See ARCHITECTURE "Private beta gate".
- **Severity:** High
- **Status:** Confirmed (code path); exploitability depends on whether the owner has already registered each admin address on each database

**Evidence**
- `apps/web/src/server/auth.ts:111-114` — `requireEmailVerification: false`; no email sending exists.
- `apps/web/src/server/beta.ts:18-26` — `getBetaAdminEmail()` returns the session email if `isAdminEmail(...)`.
- `packages/core/src/beta.ts:96-98` — `isAdminEmail` is a plain list membership test.
- `apps/web/src/app/admin/beta/page.tsx:19`, `apps/web/src/app/beta-actions.ts:41,55,63` — the only authorization for the admin page and actions.
- `apps/web/src/server/beta-access.ts:21` — with `BETA_GATE` off (the default, `packages/core/src/beta.ts:75`) `claimBetaAccess` is a no-op, so `signUpAction` accepts any email.

**Exploit:** on any deployment (preview or prod) where the gate is off, or where the attacker holds any beta code or group invite link, and the owner has not yet created an account for *every* address in `ADMIN_EMAILS`, the attacker signs up as `owner@…` with their own password and gets `/admin/beta`: they can mint unlimited beta codes (`createBetaCodeAction`, up to 10 000 uses each), revoke the owner's codes and read every waitlist email (PII). The `BETA_BOOTSTRAP_CODE` change (`028aab6`) fixed this only for the gate check, not for the admin role, and the comment at `packages/core/src/beta.ts:84-85` already acknowledges "anyone could type the owner's address". Each fresh preview database re-opens the window.

**Suggested fix:** do not authorize on an unverified email. Options: (a) an `is_admin` column / `ADMIN_USER_IDS` env set after the owner signs up; (b) require email verification (Better Auth supports it) before an address counts as admin; (c) at minimum, reserve `ADMIN_EMAILS` addresses at sign-up (refuse them unless the bootstrap code is given, even with the gate off).

---
## S-03 Display-name rules (and the age attestation) are bypassable through Better Auth's `/update-user`

- **Fixed 2026-12-19:** `/api/auth/*` serves only get-session, sign-in and sign-out (`auth-routes.ts`; raw sign-up 403); a `user.update.before` hook applies the name regex and case-insensitive uniqueness; `ageAttestedAt` is `input: false` and server-stamped at sign-up. Tests: `apps/web/src/server/auth-config.test.ts`. Not done: a `lower(display_name)` unique index and a deterministic `getUserByDisplayName`.
- **Severity:** High (impersonation in a social product; trivially exploitable by any signed-in user)
- **Status:** Confirmed (scratch script against the installed `better-auth@1.7.30`)

**Evidence**
- `apps/web/src/server/auth.ts:117-124` — `displayName` and `ageAttestedAt` are `additionalFields` with the default `input: true`.
- `apps/web/src/server/auth.ts:126-141` — the only validation is a `databaseHooks.user.create.before` hook; there is no `update` hook.
- `apps/web/src/app/api/auth/[...all]/route.ts:9-31` — every Better Auth endpoint other than `sign-up/*` is passed straight through, including `POST /api/auth/update-user`.
- `node_modules/.pnpm/better-auth@1.7.30*/dist/api/routes/update-user.mjs:54-60` — `parseUserInput(..., "update")` accepts any field whose `input` is not `false` and writes it.
- `packages/db/src/schema.ts:39` — `display_name` is `unique()` but case-sensitive; only `signUpAction` (`apps/web/src/app/actions.ts:112-117`) checks `lower(display_name)`.
- `packages/db/src/repo/groups.ts:253-259` — `getUserByDisplayName` matches `lower(display_name)` with `LIMIT 1` and no `ORDER BY`.

Proof (`scratchpad/ba/upd.mjs`, same field config and hook): after a normal sign-up, `POST /api/auth/update-user {"displayName":"\u0430idan\u202e <img src=x> WWW…(300)", "ageAttestedAt": null}` returns `200 {"status":true}`; the stored name is 319 characters with a Cyrillic homoglyph and a right-to-left override, and `ageAttestedAt` is now `null`. (`input: false` fields are correctly refused with 400.)

**Exploit scenarios**
- Impersonation: rename to `Aidan` while `aidan` exists. Profile URLs, duel challenges by name (`apps/web/src/app/contest-actions.ts:59`), share-link referrals (`apps/web/src/server/services.ts:624`) and the case-insensitive sign-up check all resolve through the `LIMIT 1` lookup, so which account they hit is undefined. Homoglyph and RTL-override names impersonate without even colliding.
- Layout/abuse: unbounded length, control and bidi characters, profanity-filter bypass on leaderboards, feeds, group pages and share cards.
- Profiles with non-conforming names 404 (`apps/web/src/lib/data.ts:570`, `apps/web/src/lib/share-data.ts:30`), so a user can also hide from profile lookups.
- `ageAttestedAt` (the 18+ attestation the product relies on) can be cleared or back-dated.
- With the gate off, the raw `POST /api/auth/sign-up/email` is also open (`route.ts:15`), which skips the case-insensitive uniqueness check in `signUpAction` (the create hook still enforces the regex).

**Suggested fix:** mark `displayName` and `ageAttestedAt` `input: false` (set them server-side, as is already done for `referredByUserId`), or add `databaseHooks.user.update.before` that re-validates. Better: block every Better Auth endpoint the app does not use (allowlist `get-session`, `sign-in/email`, `sign-out`; return 404 for `update-user`, `change-password` if not offered, etc.). Enforce case-insensitive uniqueness in the database (`unique index on lower(display_name)`) and give `getUserByDisplayName` a deterministic match. Consider NFKC normalisation plus the existing ASCII regex as the single source of truth.

---

## S-04 Rate limiting: fail-open, IP-only on credentials, and several actions unlimited

- **Severity:** Medium
- **Status:** Confirmed (code); actual strength in prod depends on Upstash being configured (HANDOFF says it is)

**Evidence**
- `apps/web/src/server/rate-limit.ts:43-49` — without Upstash env vars the limiter is in-memory **per serverless instance**; with Redis errors it fails open to that same per-instance memory. Nothing refuses to start in production without Redis.
- `apps/web/src/server/rate-limit.ts:57-62` — the key is the right-most `x-forwarded-for` entry, else `x-real-ip`, else the literal `"unknown"`. This is correct on Vercel (which overwrites XFF) but is an undocumented platform assumption: behind any other proxy chain the right-most hop may be a shared proxy (one bucket for everyone) or client-controlled. All requests lacking both headers share the `"unknown"` bucket, so one client can lock everyone else out of sign-in/sign-up.
- `apps/web/src/app/actions.ts:174` and `route.ts:21-22` — sign-in is limited per IP only. There is no per-account (email) throttle or lockout, so a distributed credential-stuffing run against one account is not slowed.
- No limit at all on: `quoteSgpAction`, `quoteTeaserAction`, `liveBoardAction`, `futuresBoardAction` (all callable **unauthenticated**, `apps/web/src/app/bet-actions-v2.ts:101-118`), `quoteCloseBetAction` (`:94`), `equipAction`, `rerollMissionAction`, `saveFandomAction`, `markLeaderboardVisitedAction` (runs `refreshProgress({ force: true })`), `ackLevelUpAction` (`apps/web/src/app/progression-actions.ts`), `toggleShowcaseAction`, `openNotificationAction`, `markAllReadAction`, the onboarding and health dismiss actions, `POST /api/activity/ping`, and the admin actions.

**Why it matters:** the unauthenticated quote actions run DB queries per call and are a cheap DoS lever; `markLeaderboardVisitedAction` forces a progression recompute per call. If the Redis integration is ever removed or misconfigured, every limit (including beta-code guessing at 8 / 10 min, `packages/core/src/beta.ts:8-9`) silently becomes per-instance.

**Suggested fix:** in production, log loudly or refuse to boot without a shared limiter; add a per-email sign-in bucket alongside the IP bucket; require a viewer for the quote/board actions (or rate limit them by IP); add a cheap per-user bucket to the remaining write actions; document the Vercel XFF assumption next to `ipFromHeaders` and never fall back to a single shared key (treat missing IP as "deny after a small global budget" instead).

---

## S-05 Web push: the server POSTs to any `https://` URL a user registers (blind SSRF, amplification)

- **Severity:** Medium (Low on Vercel's isolated egress; higher on any self-hosted deployment)
- **Status:** Confirmed (code path); not exercised against a live endpoint

**Evidence**
- `apps/web/src/app/push-actions.ts:57-60` — `endpoint: z.url().max(1000).startsWith("https://")`; no host allowlist.
- `apps/web/src/server/push-services.ts:80-84` — `webpush.sendNotification({ endpoint: t.endpoint, ... })` for every subscription of the recipient.
- `packages/db/src/repo/push.ts:16-24` — no per-user cap on subscriptions; `ON CONFLICT (endpoint) DO UPDATE SET user_id = ...` moves an existing endpoint to whoever submits it last.

**Exploit:** a user registers `https://internal-host:8443/anything` (or many distinct URLs, 10 per 5 minutes through `POLICIES.settings`, unbounded in total) and then triggers notifications to themselves (a friend follows them, a bet settles). The server issues POSTs with attacker-chosen host, port and path from its own network. Responses other than 404/410 only bump `failure_count`, so the attacker learns little (blind), but internal services that act on POST are reachable, and N subscriptions turn every notification into N outbound requests inside the notification hook.

**Suggested fix:** allowlist the known push-service hosts (`fcm.googleapis.com`, `*.push.apple.com`, `updates.push.services.mozilla.com`, `*.notify.windows.com`, `web.push.apple.com`), reject IP literals and non-443 ports, cap subscriptions per user (e.g. 5, evicting the oldest), and do not reassign an existing endpoint to a different user silently.

---

## S-06 Redirect guards: notification redirect and service worker accept `//` / `/\` style URLs

- **Severity:** Low (hrefs are server-generated today, so not currently exploitable)
- **Status:** Confirmed (code)

**Evidence**
- `apps/web/src/app/notification-actions.ts:13` — `safeHref` accepts anything starting with `/` and not `//`, so `/\evil.com` passes (browsers treat `/\` as `//`), as do control characters.
- `apps/web/public/sw.js:19,26` — the push `href` check is only `startsWith("/")`, so `//evil.com` resolves to `https://evil.com` in `new URL(href, origin)` and is opened by `clients.openWindow`.
- A correct helper already exists: `safeNextPath` (`apps/web/src/lib/validation.ts:9-21`, tested in `apps/web/src/lib/schemas.test.ts:47`).

All current `href`s are built from ids (`apps/web/src/server/notification-services.ts:70-304`), so this is defence in depth: the day a notification href includes user text, it becomes an open redirect.

**Suggested fix:** use `safeNextPath` in `openNotificationAction`, and in `sw.js` parse with `new URL(href, self.location.origin)` and require `url.origin === self.location.origin`.

---
## S-07 Any anonymous page view runs the full settlement tick (availability)

- **Severity:** Medium
- **Status:** Confirmed (code); load impact not measured

**Evidence**
- `apps/web/src/server/runtime.ts:7-15` — `getDbAfterTick()` runs `tick()` on every call.
- `apps/web/src/lib/data.ts:204` (board, the home page), `:572` (public profiles), `:648` (shared bets), `:769` (recaps), and the OG image routes via `apps/web/src/lib/share-data.ts` all call it, for signed-out visitors too.
- `apps/web/src/server/services.ts:529-560` — the lease (`TICK_LEASE_MS`, 3 min) only prevents *concurrent* runs and is released at the end of each run; only the odds sync is throttled (`SYNC_STALE_MS`, `:549`). Settlement, futures, contest ticking, pool grading, notifications and pruning run again on the next request.

**Why it matters:** a single client looping on `/` or `/og/leaderboard` keeps the tick running back to back against the production database, competing with real users' transactions (row locks on wallets/bets), and every crawler fetching OG images does the same. It also makes the per-request latency of public pages depend on settlement work.

**Suggested fix:** keep the lazy tick but gate the whole of `tickSteps` on a "last full tick" timestamp (e.g. at most once per minute), skip it for anonymous and OG requests, or move it entirely to the cron (`/api/cron/tick`) plus a cheap staleness check.

---

## S-08 Dev seed has no production guard and plants a known unlimited beta code and known passwords

- **Severity:** Low (operator error required), would be High if it ever ran against production
- **Status:** Confirmed (code)

**Evidence**
- `apps/web/scripts/seed.ts:27` — `PASSWORD = "password123"` for 25 demo accounts.
- `apps/web/scripts/seed.ts:359-360` — creates `BETA-DEV1`, unlimited uses, which is documented in `docs/HANDOFF.md:127`.
- No check of `VERCEL_ENV`/`NODE_ENV`/database host; `docs/HANDOFF.md:66` itself suggests running the seed with `DATABASE_URL` pointing at a Neon branch.

**Why it matters:** one mis-pasted `DATABASE_URL` opens the private beta to anyone who has read the repo, and creates 25 accounts with a public password on the live leaderboard.

**Suggested fix:** refuse to run when `VERCEL_ENV=production`, when the URL matches the production host, or unless `ALLOW_SEED=1` is set; generate the dev beta code at random and print it.

---

## S-09 OG routes double-decode the display name (500 on `%`)

- **Severity:** Low
- **Status:** Confirmed (code)

**Evidence:** `apps/web/src/app/og/profile/[displayName]/route.tsx:12`, `og/achievement/[displayName]/[id]/route.tsx:12`, `og/recap/[displayName]/[seasonId]/route.tsx:12` call `decodeURIComponent(displayName)` on a route param that Next has already decoded. `/og/profile/%25` yields the param `%`, and `decodeURIComponent("%")` throws `URIError`, an unhandled 500. The same applies to `apps/web/src/app/actions.ts:147` (`decodeURIComponent(shareRef)` on a cookie value), where a malformed `alg_ref` cookie makes `signUpAction` report "Could not create your account" *after* the account and session were created (`accountCreated` is already `true`, `:129`).

**Suggested fix:** drop the extra decode (or wrap it in try/catch and fall back to the generic card); in `signUpAction` decode the ref inside its own try block.

---

## S-10 CSP allows inline scripts

- **Severity:** Low
- **Status:** Confirmed (config)

**Evidence:** `apps/web/next.config.ts:9-12` — `script-src 'self' 'unsafe-inline'` (the comment explains why: no nonces).

React escapes all rendered user text and there is no `dangerouslySetInnerHTML` or `javascript:` href anywhere in `apps/web/src` (grep), so there is no known XSS today; but `'unsafe-inline'` means the CSP would not stop one.

**Suggested fix:** when convenient, switch to nonce-based CSP (Next supports it through `proxy.ts`/middleware and `headers()`), or at least add `'strict-dynamic'` with nonces for the app shell.

---

## S-11 Sign-up oracles and raw error passthrough

- **Severity:** Low
- **Status:** Confirmed (code)

**Evidence**
- `apps/web/src/app/actions.ts:154` — "An account with that email already exists" confirms registered emails (after the beta gate and the 5/hour/IP limit, so the oracle is slow).
- `apps/web/src/app/actions.ts:155` — any other Better Auth `APIError` message is shown verbatim to the user.
- `packages/core/src/beta.ts:90` — `isBootstrapSignup` returns early when lengths differ, so timing reveals the bootstrap code's length (the rest of the comparison is constant-time; impact negligible given the rate limit).

**Suggested fix:** acceptable for a friends beta; once email verification exists, switch to "check your inbox" for both new and existing emails, map Better Auth errors to fixed messages, and compare SHA-256 digests with `timingSafeEqual` as the cron route already does (`apps/web/src/app/api/cron/tick/route.ts:9-13`).

---

## S-12 Group invite links are permanent keys to the private beta

- **Severity:** Low (product decision, but undocumented risk)
- **Status:** Confirmed (code)

**Evidence:** `apps/web/src/server/beta-access.ts:33` — any valid group invite code grants sign-up while `BETA_ALLOW_GROUP_INVITES` is on (default). Invite codes never expire and there is no way to rotate one (no rotate/regenerate function in `packages/db/src/repo/groups.ts`). Group invites are shared by design (join links, social posts), and every new member can share the link onward.

**Why it matters:** one group link posted publicly (Discord, a group chat screenshot) opens the beta to unlimited sign-ups with no per-link cap, and the owner can only stop it by disabling group invites globally.

**Suggested fix:** add invite rotation for group owners, cap beta sign-ups per group invite (count via `beta_redemptions`, recording the group), and record which group invite admitted each user so `/admin/beta` can see it.

---
## Summary table

| ID | Severity | Status | Title |
|---|---|---|---|
| S-01 | High | Confirmed | Game outcomes predictable from the public `ODDS_SEED` |
| S-02 | High | Confirmed | Admin role granted by unverified email (`ADMIN_EMAILS`) |
| S-03 | High | Confirmed | Display-name rules and age attestation bypassable via `/api/auth/update-user` |
| S-04 | Medium | Confirmed | Rate limiting: fail-open, IP-only on sign-in, several actions unlimited |
| S-05 | Medium | Confirmed | Web push POSTs to arbitrary user-supplied `https://` URLs; no per-user cap |
| S-06 | Low | Confirmed | Notification / service-worker redirect guards accept `/\` and `//` |
| S-07 | Medium | Confirmed | Anonymous page views run the full settlement tick |
| S-08 | Low | Confirmed | Seed script has no production guard (known beta code, known passwords) |
| S-09 | Low | Confirmed | OG routes / ref cookie double-decode, 500 or misleading sign-up error |
| S-10 | Low | Confirmed | CSP `script-src 'unsafe-inline'` |
| S-11 | Low | Confirmed | Sign-up email oracle, raw error passthrough, bootstrap length leak |
| S-12 | Low | Confirmed | Group invite links are permanent, uncapped keys to the beta |

## What's done well

- **Authorization is consistently server-side and scoped by the session user.** Every server action resolves `getViewer()` first; every mutation passes `viewer.id` into a repo function that filters by it (`markNotificationRead`, `removePushSubscriptions`, `rerollMission`, `quoteCloseBet`/`closeBetForUser` check `bet.userId`, `leaveGroup`, `declineDuel`, `startBracket` creator check). No IDOR found across bets, groups, contests, pools, brackets, leagues, notifications, push subscriptions or duels.
- **Membership checks live in the data layer, inside transactions:** group tournaments, pools, brackets and leagues all re-check `group_members` on create and join (`packages/db/src/repo/contests.ts:158-163,258-265`, `pools.ts:118-120,166-172`, `brackets.ts:115-125`, `leagues.ts`), and the read paths (`getGroupPage`, `getContestPage`, `getPoolPage`/`canViewPool`, `getBracketPage`, `getLeaguePage`, `getGroupSharedPicks`) refuse non-members.
- **Hidden open picks are enforced in one predicate.** `canViewBet` (`packages/db/src/repo/social.ts:89-100`) hides open bets unless owner, or opted-in (`share_open_picks` defaults to `false`, `packages/db/src/schema.ts:46`) and sharing a group; contest bets are never shared while open. Contest and pool pages hide each leg/pick until its game starts (`isPickVisible`), survivor history scrubs pending teams (`pools.ts:368-377`), and the open-bet OG card is `private, no-store` (`apps/web/src/server/og/kit.tsx:46`). Reactions and tails re-check visibility.
- **Input validation:** all bet-placing paths parse with zod (`apps/web/src/lib/schemas.ts`) in the service layer, with integer stakes, bounded odds/lines, `finite()`, array caps and an id regex; form actions parse through `formString` so non-string `FormData` entries are rejected.
- **Beta gate core is sound:** atomic `UPDATE ... uses < max_uses RETURNING` reservation with release on failure; codes from `crypto.randomInt` over a 30-letter alphabet (8 chars, ~6.6e11); the raw sign-up block cannot be bypassed by casing (`rou3` is case-sensitive), percent-encoding (`%2D` does not route), dot segments (normalised by `URL` before both the regex and the router) or a trailing slash (`better-call` 404s it) — checked in `scratchpad/rou.mjs`. Better Auth `input: false` fields are refused on update.
- **Cron:** constant-time comparison over SHA-256 digests, fail-closed in production (Vercel previews also run with `NODE_ENV=production`).
- **Secrets:** `BETTER_AUTH_SECRET`/`BETTER_AUTH_URL` are required in production; nothing secret is committed (`.env.example` only); no secrets or passwords are logged.
- **Cookies/headers:** `httpOnly`, `SameSite=Lax`, `Secure` in prod; HSTS, `frame-ancestors 'none'`, `X-Frame-Options: DENY`, `nosniff`, a tight `connect-src`, `poweredByHeader: false`. Server-action CSRF is covered by Next's Origin check and Better Auth's `trustedOrigins`.
- **Redirects:** `safeNextPath` is a careful same-origin path parser with tests; all `redirect()` calls with user input use it or fixed paths/ids.
- **Dependencies:** `pnpm audit --prod` reports one moderate advisory, the dev-server-only `esbuild <=0.24.2` pulled in transitively via `better-auth > drizzle-kit`; not reachable in production.

## Not covered

- Live testing against a deployed preview (Vercel's XFF behaviour, cookie flags as served, real push delivery).
- Better Auth endpoints beyond `sign-up`, `update-user` and the router were reviewed by reading defaults only (password reset is unusable without a mailer; `delete-user` and `change-email` are off by default).
- Business-logic abuse that is not access control (e.g. limit-raising cool-downs for healthy-play tools, referral/achievement farming with multiple accounts): see 02 and 04.
- Supply-chain review of dependency source; Vercel/Neon/Upstash account configuration.
