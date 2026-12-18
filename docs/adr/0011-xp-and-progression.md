# ADR 0011 — Two currencies: Coins compete, XP progresses

Status: **accepted in principle by the owner (2026-12-18); numbers are a first draft for review.** Detailed rules: [`../game-design/progression.md`](../game-design/progression.md).

## Context
The owner chose the **Balanced** metagame package (`research/engagement-tactics.md` §5) and set four directions:
1. Coins are the competitive currency: season boards rank coins. Any engagement reward paid in coins is a competitive advantage, so engagement rewards must use a **separate currency**.
2. Foreground the leaderboards and competition: that is where the product is most game-like.
3. Foreground the **season prize** (placeholder: the season's leaderboard winner gets free tickets to a game).
4. A quick new-player experience (NPE) that pays XP and unlocks things gradually; unlocks start cosmetic. Plus a fully cosmetic achievement system with bragging rights.

## Decision

### Two currencies, never convertible
| | **Coins** | **XP** |
|---|---|---|
| Job | Compete. Stake, win, rank | Progress. Level up, unlock, show off |
| Earned by | Season grant + the flat daily allowance (identical for everyone, ADR 0002), and bet results | Engagement: NPE quests, daily play, streaks, weekly missions, achievements, competition finishes |
| Resets | Every season (monthly) | **Never** (lifetime levels). A later seasonal pass may track season XP separately |
| Spent on | Bets | Nothing. XP only accumulates; levels unlock cosmetics |
| Bought with money | Never (hard rule) | Never. A subscription may add cosmetic slots, never XP or levels |

**Rule:** no engagement mechanic pays or multiplies coins. This includes streaks, daily rewards, missions, achievements, referrals, mystery rewards and boosts. Any engagement mechanic that touches odds or payouts (for example a "boost") is allowed only if it is **identical for every player** (a public boosted market anyone can take), never earned or targeted. XP never converts to coins, and coins never buy XP.

**Consequence for the Balanced package:** its "daily reward ladder", "streaks with freezes", "weekly missions" and "season track" all pay **XP**. Its "free platform-funded boosts capped per week" are dropped as personal rewards and survive only as optional public boosted markets (owner to decide; not in phase 1).

### Levels unlock cosmetics, never competitive features
- Every bet type, competition and leaderboard is available from level 1. The NPE may **reveal** features progressively in the UI (for example the slip shows advanced modes after your first parlay), but never locks them.
- Unlocks are cosmetic: avatars, fandom badges (team and league flair), frames, titles, slip skins, reaction emotes, profile themes.
- The NPE is short (about 10 minutes, levels 1–5) so new players reach the "full" product fast. Levels after that come at a steady but slowing rate for long-term goals.

### Competition first
- The Board's top shows **your season standing** (rank, coins, gap to the next prize line) and the **season prize** banner.
- Leaderboards become the hero of the product: a Season hub with the prize, top 3, your rank and the time left in the season.
- Prize copy is a **placeholder** pending legal review ("Season champion wins tickets to a game. Placeholder: official rules to come."). Free entry, no purchase necessary, which is the structure sweepstakes and contest law generally requires, but counsel must confirm before anything is promised publicly.

### Achievements are cosmetic bragging rights
The existing 13 badges become one **Achievements** system: categories, tiers (bronze to diamond), rarity (% of players who have it), a profile showcase of up to 3 pinned achievements, and XP on unlock. No coins.

## Alternatives considered
- **Pay engagement rewards in coins** (Fliff, Stake.us style): rejected. It breaks the level playing field the leaderboard depends on.
- **Separate "engagement coins" usable in side games:** possible later, but a second spendable currency adds economy design and inflation risk. XP as a non-spendable score is simpler.
- **Lock bet types behind levels** (common in F2P games): rejected for now. It disadvantages new players on the board.

## Consequences
- New tables: XP ledger, cosmetics inventory and equips, quest/mission progress. XP changes only via ledger entries, like coins.
- New docs: `game-design/progression.md` (rules and numbers), knobs in `tuning.md`.
- Healthy-play tools (ADR 0010) remain. Their "no streak language" copy rule is superseded for XP streaks only. Limits and breaks still apply to every bet path.
