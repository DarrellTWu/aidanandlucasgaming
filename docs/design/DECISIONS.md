# Design decisions

Design canvas (private to owner): https://claude.ai/artifact/V7fDTU4415q4xrTZai3gTB

| Date | Decision | Source |
|---|---|---|
| 2026-12-16 | **Visual language: "Arcade League"** (canvas direction B): cream ground, purple + yellow accents, chunky rounded type (Fredoka headings, Nunito body), thick outlines, hard offset shadows, pressable buttons, badges. Night Game (A) and Sports Section (C) retired; C's idea of showing implied probability may return as an option. | Owner |
| 2026-12-16 | **Navigation: 5 destinations** — Board, Play (duels, tournaments, pools), Leaderboards, Social (feed, groups, following), Me (my bets, profile, achievements, recap, settings). Same five on desktop top nav and mobile bottom bar. | Proposed on canvas page "Navigation & new screens"; owner confirmed one Leaderboards tab |
| 2026-12-16 | **One Leaderboards tab** with metric sub-tabs (Profit, Skill, future), period (week/month/year) and scope (all/league/following/group). See ADR 0007. | Owner |
| 2026-12-16 | **Brand:** "Arcade League" is the name of the design direction, not the product. The user-facing brand is the placeholder **Aidan & Lucas Gaming** (short mark "A&L") until the owner picks a name. | Owner |
| 2026-12-16 | **Competition variety:** weekly, monthly, annual boards + one-shots (duels, tournaments, pools). | Owner |
| 2026-12-18 | **Push opt-in is a calm, dismissible card** (never a prompt on load): shown on Notifications, on My Bets once a bet has settled, and as a toggle with per-category choices in Me settings. | Built |

Applies to every screen: no "$" (coins only). Earlier screen-level restrictions (no countdown/urgency styling, no streaks, no "bet again" nudges) were lifted on 2026-12-18; the owner decides these case by case, so mockups may now explore them.

## Implementation notes

- **Tokens** live in `apps/web/src/app/globals.css` (`@theme` block: colors, fonts, radii, hard offset shadows). Semantic names (`bg`, `surface`, `surface-2`, `line`, `ink`, `muted`, `accent`) are kept so Tailwind utilities like `bg-surface` or `text-muted` follow the palette. Shared component classes (`.card`, `.panel`, `.row`, `.btn*`, `.chip`, `.badge`, `.tab`, `.pill`, `.odds`, `.field`) sit in the same file under `@layer components`.
- **Primitives** are in `apps/web/src/components/ui/index.tsx` (`Button`, `ButtonLink`, `Card`, `Chip`, `Badge`, `TierBadge`, `LinkTabs`, `PageHeader`). Prefer them, or the CSS classes, over ad-hoc border/shadow utilities.
- **Navigation** has a single source of truth: `apps/web/src/lib/nav.ts`; the top nav and mobile bottom bar both render from it.
- **Leaderboards:** metric tabs, period segmented control and scope chips are `.pill` links (active = `aria-current="page"`); the scope row scrolls horizontally on mobile. Profit boards show a podium for the top three on mobile and a table from `sm` up.
- **Pick forms** (survivor, pick'em) use radio cards: a visually hidden native radio with a styled card; used teams are disabled, dashed and struck with "used <round>".
- **Unique ids:** components that can render twice (bet slip in desktop and mobile layouts) derive element ids from `useId()`.
- **Board feed panel** omits bet losses; the full `/feed` keeps them.

## Log

| Date | Entry |
|---|---|
| 2026-12-18 | **Progression polish:** Board's quest and Today cards collapse into one "Your progress" strip on mobile (always open from `sm` up); desktop bet slip column is not rendered on `/me`, `/u`, `/notifications`, `/learn`, `/welcome`; Leaderboards sport board gets a "Your main" chip, ticket marks for prize-eligible players and a "prizes to be announced" note; profile trophy case (arcade tiles by tone: gold champion, teal top 10, pink top 100, yellow wins). |
| 2026-12-18 | **Progression phase 1 (ADR 0011):** the nav shows a level chip and XP bar (compact on mobile, links to the Locker); the Board's Starter checklist became the 7-quest Rookie quests card with XP chips and a progress bar; `/me/teams` (radio team cards per league) and `/me/locker` (avatar, frame, title and skin tiles; locked tiles are dashed with the required level); the level-up sheet is a top-right toast (full width on mobile) with Equip and See leaderboard; avatars are SVG glyph shapes on colour tiles (no emoji, so they look the same on every device); `PlayerAvatar`, `LevelChip`, `FandomBadge` and `PlayerName` in `components/player-flair.tsx` are how a name renders (profile, leaderboard rows, feed). The slip shows every bet type from day one. |
| 2026-12-16 | Polish pass after the Arcade restyle: brand text set to "Aidan & Lucas Gaming"; /me and profile headers stack on mobile; leaderboards, group top-5, pool and contest pages, recap (now uses `BadgeGrid`), join and not-found restyled; survivor/pick'em radio cards; win-moment confetti kept above the actions; bet-slip ids made unique; board feed panel hides losses. |
| 2026-12-16 | Bet slip layout: the slip body scrolls while the stake, multiplier and place button sit in a sticky footer (desktop panel and mobile sheet); the desktop panel's max height leaves room for the page footer so it never rides under the header at the end of the page; bet type is a 4-segment radiogroup; the footer is hidden while the mode still needs picks (guidance only). |
| 2026-12-18 | **Onboarding v1 built (low-regret subset):** `/learn/odds` explainer (interactive price card, singles-vs-parlays table, healthy-play intro), `/welcome` after sign-up, Starter checklist card on the Board (Arcade primitives, no countdown or urgency styling; mobile shows labels only), footer and Me links, Rookie badge. Team picking, Rookie Cup, missions, Season Track and Locker stay proposals. | Proposal in `onboarding-and-metagame.md` |
| 2026-12-18 | Visual QA sweep (every route at 390 and 1440 wide, signed in, signed out and fresh sign-up; no horizontal scroll found). Fixes: the group page hides "Start a league" while a league is open or under way; form error lines no longer reserve an empty gap under buttons when there is no error (`empty:hidden`). |
| 2026-12-18 | **Progression phase 2a built:** a "Today" panel (`components/today-panel.tsx`) on `/me` and a compact card on the Board below the quest card: flame streak chip, freeze chip, three mission cards (category chip, +100 XP chip, progress bar, per-card Reroll button), dashed "New mission tomorrow" slot; "Your main: NBA" yellow chip on profile, Locker and Board card; `/me/teams` became "Pick your main and teams" with two large NBA/NFL tiles above the team cards. | Owner direction; `game-design/progression.md` |
| 2026-12-18 | **Competition foregrounding built:** placeholder season-prize banner (Board, Leaderboards, sign-up, join), Board "Your standing" card, Leaderboards hero (all-size podium, prize lines after rank 10 and 100, pinned own row). UI only; prize copy is a placeholder pending official rules. | Owner direction; `game-design/progression.md` section 8 |
| 2026-12-18 | **Progression phase 2b built:** 43 achievements with categories and tiers, XP on unlock, rarity, profile showcase (`/me/achievements`), board-finish XP, XP leaderboards (hub metric `xp`, `year` becomes all time), Grinder title and Marathon frame as award cosmetics, "Season ends in N days", no repeated podium rows on desktop, season prize on `/welcome`. The Rookie achievement badge list moved to progression.md section 7. | Owner direction; `game-design/progression.md` |
