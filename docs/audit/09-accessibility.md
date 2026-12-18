# 09 — Accessibility and UX (runtime pass)

Status: complete (2026-12-18). 14 findings: 0 Critical, 2 High, 4 Medium, 8 Low.

Builds on `05-web-app.md` W-15 (mobile slip dialog: no focus move/trap/Escape/return; level-up sheet auto-hides; "Dismiss" vs "Close" label). Those are not repeated here except where runtime testing adds evidence.

## Method
- Seeded production build (`pnpm start`) from a scratch worktree, PGlite seed (25 demo players).
- Playwright + Chromium; axe-core with tags `wcag2a, wcag2aa, wcag21aa, wcag22aa`.
- Matrix: signed-out and signed-in (`sharpshooter22`), desktop 1280x800 and iPhone 13 emulation.
- Manual checks: keyboard-only bet flow, dialogs/sheets, reduced motion, 320px reflow / 200% zoom, touch targets, token contrast, live regions, headings/landmarks, titles, lang.

## Axe summary
17 routes x {signed-out, signed-in} x {desktop 1280x800, iPhone 13} = 68 scans, plus `best-practice` tag on `/`, `/play`, `/bets`, `/me`, `/leaderboard` (0 violations). Only two rule families fire; the app is clean by automated standards.

| Rule | Impact | Count (nodes x scans) | Pages | Example |
|---|---|---|---|---|
| color-contrast | serious | 2 on `/`, 1 on `/leaderboard`, 1 on `/sign-up`, in all 4 variants (16 total) | `/`, `/leaderboard`, `/sign-up` | `.text-yellow` "SEASON PRIZE" eyebrow and "See the season race" link: `#ffc933` on `#5a2fff` = 4.16:1 at 12-14px bold (see X-05) |
| list / listitem | serious | 1+1 per scan, signed-in only (6 scans) | `/feed` (`/social` redirects there), `/u/<name>` | `section[aria-labelledby="shared-picks"] > ul.space-y-3` has `<div>` children (see X-08) |

Pages scanned with 0 violations: `/play`, `/bets`, `/me`, `/notifications`, `/groups`, `/contests`, `/pools`, `/futures`, `/learn/odds`, `/sign-in`, `/bet/<id>`, and `/u/<name>` signed-out. Every page has `lang="en"`, exactly one `<main>`, exactly one `<h1>`, and no `<img>` without `alt`.

## Findings

### X-01 — Desktop: the bet slip is ~245 Tab stops after the first odds button, with no shortcut
- **Severity:** High
- **Status:** Confirmed (runtime)
- **Evidence:** `/` signed in, 1280x800. After pressing Enter on the first `button.odds` (which works: `aria-pressed` flips to `true`), the slip's stake input is focusable item 255 of 259; the first odds button is item 11. Between them are all 204 odds buttons on the board plus props toggles. A 200-press Tab loop from the odds button never reached the stake input. The slip `<aside aria-label="Bet slip">` is rendered after `<main>` in `app/layout.tsx:45` (`components/slip-dock.tsx:15`), and there is no skip link (`a[href^="#"]` count: 0) and no "Go to slip" control. Shift+Tab from the page end does reach it, but nothing tells a keyboard user that.
- **Why it matters:** The core flow (pick, stake, place) is technically possible by keyboard, which keeps this below Critical, but it needs hundreds of key presses. WCAG 2.4.1 Bypass Blocks (no skip mechanism), 2.4.3 Focus Order (the slip that a pick just changed is far away in focus order), 2.1.1 in spirit.
- **Suggested fix:** Add skip links ("Skip to content", "Skip to bet slip") at the top of `<body>`. After a pick is added, show a visually hidden or small "Go to slip (n)" button next to the board, or let a key such as `s` focus the stake input. Optionally make each game card a group with roving tabindex so the board is one Tab stop per game.

### X-02 — Focus is dropped to `<body>` after placing a bet (and on opening/closing the mobile slip)
- **Severity:** Medium
- **Status:** Confirmed (runtime)
- **Evidence:**
  - Desktop `/`: stake 10, Tab to "Place bet", Enter. While pending the button becomes `disabled` (`components/bet-slip.tsx:473`), so the browser drops focus; after the result, `document.activeElement` is `BODY`. Same with an over-balance stake. The next Tab restarts from the top of the page.
  - Mobile (adds runtime evidence to W-15): the opener "Bet slip (1) Single" (`bet-slip.tsx:511`) is unmounted when the sheet opens (`{!mobileOpen && ...}`), so focus falls to `BODY`; the first Tab then lands on the backdrop "Close bet slip" button. Escape does nothing (dialog still open). Tabbing past the last control leaves the dialog and reaches the page header behind the `aria-modal` sheet. After closing, focus is on `BODY`.
- **Why it matters:** WCAG 2.4.3 Focus Order. Screen reader and keyboard users lose their place after the single most important action.
- **Suggested fix:** Keep the submit button enabled and use `aria-disabled` plus a pending guard, or move focus to the result message (`tabIndex={-1}`) when it renders. For the mobile sheet, follow W-15 (native `<dialog>` with `showModal()`), keep the opener mounted (hide visually), and restore focus to it on close.

### X-03 — Stake errors are not tied to the field and over-balance is only reported after submit
- **Severity:** Medium
- **Status:** Confirmed (runtime)
- **Evidence:** `bet-slip.tsx:402-423`. Stake `5`: the help text (`aria-describedby`) changes to "Enter a whole number of at least 10." but the input never gets `aria-invalid`, and the help `<p>` is not a live region, so nothing is announced while typing; "Place bet" just becomes `disabled` and drops out of the Tab order with no reason given at the button. Stake `99999999` with a 24,443 balance: no client-side warning, the button is enabled, and only after submitting does a `role="status"` say "Stake exceeds your balance." (the round-robin branch already checks balance client-side at `bet-slip.tsx:440`, singles and parlays do not).
- **Why it matters:** WCAG 3.3.1 Error Identification and 4.1.2 (state not exposed), 3.3.3 Error Suggestion. Also a UX gap for everyone: the potential-win panel shows a payout for a stake the user cannot afford.
- **Suggested fix:** Set `aria-invalid` when the stake is invalid; compare against the selected wallet's balance for all modes and show the same inline error; render errors in a `role="alert"` or keep the help text in an `aria-live="polite"` region. Prefer `aria-disabled` over `disabled` on the submit button so it stays focusable and can explain why.

### X-04 — Page titles: three routes fall back to the site name, and none include it
- **Severity:** Low
- **Status:** Confirmed
- **Evidence:** `app/page.tsx` and `app/bets/page.tsx` export no `metadata`, so `/` and `/bets` are both titled "Aidan & Lucas Gaming" (the root title in `app/layout.tsx:24`). Other routes use bare words ("Play", "Me", "Feed") with no site suffix because the root metadata has no `title.template`. Some titles disagree with the `<h1>`: `/contests` title "Tournaments" vs h1 "Contests"; `/feed` title "Feed" vs h1 "Social".
- **Why it matters:** WCAG 2.4.2 Page Titled. Tab and history lists are ambiguous; screen reader users hear the title on navigation.
- **Suggested fix:** `title: { default: "Aidan & Lucas Gaming", template: "%s · Aidan & Lucas Gaming" }` in the root layout; add titles for `/` ("Board") and `/bets` ("My bets"); align titles with headings.

### X-05 — Yellow-on-purple text is 4.16:1 (needs 4.5:1)
- **Severity:** Low
- **Status:** Confirmed (axe + computed)
- **Evidence:** `components/season-prize-banner.tsx:22` (12px "SEASON PRIZE") and `:28` (14px "See the season race" link) use `text-yellow` (`#ffc933`) on `--color-purple` (`#5a2fff`); the same pairing is on `/sign-up` and `/leaderboard`, and in `components/win-moment.tsx`. All other token pairings pass (computed): muted `#54487f` on cream 7.28, white 8.04, lavender 6.64; accent on lavender (`.chip`) 5.27; white on purple 6.39; ink on yellow 11.25, pink 5.96, teal 9.19; danger on white 7.76.
- **Why it matters:** WCAG 1.4.3 Contrast (Minimum). Small bold text, below the 18.66px bold large-text threshold.
- **Suggested fix:** Use white or cream for small text on purple and keep yellow for 19px+ bold text or decorative shapes; or add a darker purple token (e.g. `#4a20e0` gives yellow about 5:1) for banners.

### X-06 — White focus ring on the white leg card inside the slip
- **Severity:** Low
- **Status:** Confirmed (runtime)
- **Evidence:** Focus-ring sweep over every focusable on `/`, `/me`, `/play`, `/leaderboard`: the only invisible ring is the leg "Remove <pick>" (x) button in the slip, which inherits the slip's white outline override and sits on a white leg card. Everything else uses the 3px accent ring (`globals.css:41`) or a white ring on purple surfaces.
- **Why it matters:** WCAG 2.4.7 Focus Visible / 2.4.11 Focus Not Obscured (and 1.4.11 for the indicator).
- **Suggested fix:** Scope the white override to controls that sit directly on purple, or give the leg card's controls `focus-visible:outline-accent`.


### X-07 — At 200% zoom (640x400 CSS px) fixed chrome covers 57% of the viewport and hides the focused control
- **Severity:** High
- **Status:** Confirmed (runtime)
- **Evidence:** `/` signed in, viewport 640x400 (1280x800 at 200%), one pick in the slip. The sticky header (`components/nav-bar.tsx:47`, `sticky top-0`) is 153px tall because nav links, XP chip, bell, balance and Sign out wrap to three rows; the fixed mobile slip bar (`bet-slip.tsx:509`) is 75px. That leaves 172px for content. Tabbing 60 times through the board, 17 focused odds buttons ended up entirely under the slip bar (`document.elementFromPoint` at the button centre hit `.btn-purple`). At 390x664 (iPhone 13) it is 8 of 60, also under the slip bar; there the header (65px), slip bar (75px) and tab bar (67px) take 207px. There is no `scroll-padding` anywhere in the CSS.
- **Why it matters:** WCAG 2.4.11 Focus Not Obscured (Minimum, AA in 2.2) and 1.4.10 Reflow (content must be usable without losing context at 320 CSS px wide / 400% zoom; here even 200% leaves a 172px window).
- **Suggested fix:** `html { scroll-padding-top: <header height>; scroll-padding-bottom: <slip bar + tab bar> }` (CSS variables updated with the bars), so focus scrolling clears the chrome. Make the header non-sticky, or collapse it to one row, below a height threshold (`@media (max-height: 500px)`). Hide the "Sign out" button and XP chip from the sticky header at narrow widths (they already live on `/me`).

### X-08 — Shared-picks list is a `<ul>` of `<div>`s
- **Severity:** Low
- **Status:** Confirmed (axe)
- **Evidence:** `components/feed.tsx:46-57` (`SharedPicks`, used on `/feed` and `app/u/[displayName]/page.tsx:197`) renders `<ul>` with `<div>` children wrapping a `BetCard` whose root is an `<li>`, so the `<li>` has no list parent and the list has invalid children.
- **Why it matters:** WCAG 1.3.1 Info and Relationships. Screen readers announce a broken list ("list, 0 items" or no item count).
- **Suggested fix:** Change the wrapper `<div key=...>` to `<li>` and render `BetCard` with a non-`li` root (or pass `as="div"`).

### X-09 — `/feed` overflows horizontally at 320px
- **Severity:** Medium
- **Status:** Confirmed (runtime)
- **Evidence:** 320x640 sweep of 16 routes: only `/feed` scrolls sideways (`scrollWidth - clientWidth = 23px`). The cause is `components/player-flair.tsx:151`, an `inline-flex` row (avatar, name link, level chip, fandom badges, diamond pin) that never wraps, so long names plus two fandom badges push to 343px. Every other route reflows cleanly.
- **Why it matters:** WCAG 1.4.10 Reflow.
- **Suggested fix:** `flex-wrap` on the flair row (or hide fandom badges in `compact` contexts below `sm`).

### X-10 — Form errors are announced but not tied to fields; password requirement not stated
- **Severity:** Low
- **Status:** Confirmed (runtime)
- **Evidence:** `/sign-up` with a taken display name: `role="alert"` (`components/auth-forms.tsx:13`) announces "That display name is taken. Please pick another." (good), but no field gets `aria-invalid`, focus stays on the password field, and the password is cleared, so the user must retype it even though it was not the problem. `/sign-in` with a wrong password behaves the same. The password `Field` (`auth-forms.tsx:38`) has `minLength={8}` but no help text, so the rule is only discovered via the browser's native bubble. The age checkbox (`auth-forms.tsx:40`) is 16x16 with a sibling label (target size passes only via the label).
- **Why it matters:** WCAG 3.3.1 Error Identification, 3.3.2 Labels or Instructions; 3.3.7 Redundant Entry (2.2) for the cleared password.
- **Suggested fix:** Return a `field` key from the action and set `aria-invalid` + `aria-describedby` on that field and focus it; add "At least 8 characters" help to the password; keep the password value on non-password errors (return it in `state.values` or avoid resetting the form).

### X-11 — Custom ARIA tabs and radios have no arrow-key support
- **Severity:** Low
- **Status:** Confirmed (code + runtime)
- **Evidence:** `components/bets-tabs.tsx:27-40` (`role="tablist"`/`role="tab"` on `/bets`) and the slip's bet-type `role="radiogroup"` (`bet-slip.tsx:263-275`) are plain buttons: each is its own Tab stop and there is no `onKeyDown` anywhere in `src/components`. Screen readers announce "tab, 1 of 2" / "radio button" and users then press arrows, which do nothing.
- **Why it matters:** WCAG 4.1.2 Name, Role, Value (the role promises a keyboard model the widget lacks); ARIA APG patterns.
- **Suggested fix:** Either implement roving tabindex with Left/Right/Home/End, or drop the roles and use `aria-pressed` toggle buttons (as `.pill` already does elsewhere), which match the current behaviour.

### X-12 — Odds buttons: accessible name does not contain the visible label
- **Severity:** Low
- **Status:** Confirmed (runtime)
- **Evidence:** `components/odds-button.tsx:28`. Visible text "TT +2 -110"; accessible name "Tidewater Turtles @ Fog Harbor Ferries: Spread Tidewater Turtles +2 at -110". The abbreviation "TT" and the contiguous string "+2 -110" are not in the name. The long name itself is excellent for screen readers.
- **Why it matters:** WCAG 2.5.3 Label in Name: voice-control users who say "click TT plus 2" will not match.
- **Suggested fix:** Start the name with the visible text: `aria-label={`${visible}: ${matchLabel} ${marketLabel} ${pickLabel}`}` or use `aria-describedby` for the matchup and keep the visible text as the name.

### X-13 — Live regions mounted with their content, and live odds that auto-update with no pause
- **Severity:** Medium
- **Status:** Plausible (code; no in-play games in the seed, so `LiveBoard` did not render)
- **Evidence:**
  - Several status/alert messages are conditionally mounted already containing text: `live-board.tsx:350` (`LivePanel` price-moved / error message), `live-board.tsx:176`, `bet-slip.tsx:285` (`slip-notice`), `:355` (`slip-needs`), `:360` (`slip-quote-error`). NVDA and VoiceOver often skip a live region whose text arrives in the same insertion. `bet-slip.tsx:196-200` shows the right pattern (an empty `role="status"` that is always mounted), and it worked at runtime ("Bet placed. Good luck!" was announced in X-02's run).
  - `LiveBoard` polls every 10 s (`lib/constants.ts:4` `LIVE_POLL_MS`) and silently changes odds on buttons with no pause control; only the picked selection's change is messaged.
  - The header balance is `role="status"` with an `aria-label` (`nav-bar.tsx:64-67`); a changed `aria-label` is generally not announced, so the region is noisy on load and silent on change.
- **Why it matters:** WCAG 4.1.3 Status Messages; 2.2.2 Pause, Stop, Hide (auto-updating content running for over 5 s alongside other content).
- **Suggested fix:** Keep one always-mounted `role="status"` per surface and set its text. Add a "Pause live prices" toggle (also helps anyone comparing prices). Drop `role="status"` from the balance or make its visible text the announced content.

### X-14 — UX: signed-in users can open `/sign-in`, and title/heading names diverge
- **Severity:** Low
- **Status:** Confirmed (runtime)
- **Evidence:** Signed in, `/sign-in` renders the full sign-in form (h1 "Sign in") with "Sign out" in the header; no redirect to `/` or `next`. `/social` redirects to `/feed` (title "Feed", h1 "Social", tab "Feed"); `/contests` is titled "Tournaments" and headed "Contests" while the nav says "Play". Rapid repeated sign-ins return HTTP 429 with no UI-side handling observed in this pass (the API client saw it; a user would see whatever the form maps it to).
- **Why it matters:** Consistent Identification (WCAG 3.2.4) and general wayfinding.
- **Suggested fix:** Redirect authenticated users away from `/sign-in` and `/sign-up`; pick one name per surface and use it in nav, title and h1.

## What's done well
- Automated baseline is clean: 68 scans, only 2 rule families, both small. One `<main>`, one `<h1>`, `lang="en"`, no unlabelled images, unique landmarks (best-practice tags pass).
- Visible focus everywhere: a 3px accent ring (`globals.css:41`) with a white override on purple surfaces; only one invisible ring found (X-06).
- Odds buttons are real `<button>`s with `aria-pressed` and rich names; Enter/Space adds a pick.
- Stake input has a real `<label>`, `inputmode="numeric"`, and `aria-describedby` help; bet result messages use an always-mounted `role="status"`.
- Design tokens are contrast-checked (comments in `globals.css` match computed ratios); only yellow-on-purple fails.
- `prefers-reduced-motion` is honoured: with `reduce`, no running animations and no transitions over 150ms on any of 16 routes (`globals.css:90-93`, `:138`); win confetti is static by design.
- Touch targets: controls are 44px (`.btn`, `.tab`, `.pill`, `.field`, `min-h-11`); everything under 24px on mobile is an inline text link (exempt) or a checkbox with a clickable label.
- Every route except `/feed` reflows at 320px.

## Not covered
- Real screen reader runs (NVDA/JAWS/VoiceOver/TalkBack); announcements above are inferred from ARIA and DOM.
- The level-up sheet (could not be triggered without changing XP); W-15 already covers its timing and label issues.
- In-play live board (no live events in the seed), contest/pool/group creation forms, tail/fade and cash-out ("close bet") flows, notifications opt-in, and Windows High Contrast / forced-colors mode.
- 400% zoom on desktop (approximated by the 320px sweep) and text-spacing (1.4.12) overrides.
