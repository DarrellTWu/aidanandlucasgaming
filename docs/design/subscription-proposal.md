# Subscription: proposal

_Status: **proposal for owner review** (2026-12-18). Nothing built. Hard rule: no pay-to-win (PRINCIPLES.md). Related: ADR 0011 (Coins vs XP), `game-design/progression.md` §10 (main sport)._

## The constraint, stated precisely
Money may never buy **coins, odds, ranking, XP or levels, or prize eligibility**. That rules out:
- XP boosts (XP boards are ranked).
- Extra missions or rerolls (they pay XP).
- Streak freezes (they protect XP).
- Extra sport-board prize eligibility (see the §10 flag).

Everything else is open: identity, expression, convenience, insight and social tools.

## Proposed tiers
| | **Free** | **Pro** (working name, one flat price, e.g. 4.99/month or 39.99/year) |
|---|---|---|
| Betting, competitions, all boards, prizes | ✅ Everything | Same |
| XP, levels, missions, streaks, achievements | ✅ Everything | Same (no boosts) |
| Cosmetics | Level unlocks, achievement rewards | + a monthly **Pro drop**: 1 avatar, 1 frame and 1 slip skin per month, kept forever. Animated frames, profile themes, custom title text (moderated) |
| Expression | 1 fandom badge at level 2, 2 at level 5 | + up to 4 fandom badges, a profile banner, a pinned bet on the profile |
| Main sport | 1 main; prize-eligible on its board | Same prize eligibility. + appears with flair on every sport board and can earn their **cosmetic** rewards (the §10 default) |
| Analytics | Basic: your record, season profit | **Insights**: ROI by bet type, sport, odds band and day; calibration curve; "your sharpest market"; full bet history export (CSV) |
| Social | Groups (up to 500 members), feed, reactions | + create **custom group competitions** with branding (group theme, trophy art), group stats page, more groups (raise the 50 cap) |
| Notifications | In-app | + rich push / email digest with your weekly recap (once push exists) |
| Early access | | New features 2 weeks early (feature flags) |
| Ads | None planned | None |

## Why these perks (engagement logic)
- **Pro drop**: a reason to stay subscribed every month without any gameplay effect. This is the battle-pass "premium cosmetic track", but with no XP gating, so it is pure collection.
- **Insights**: the most-requested real-money-bettor feature, and it makes people better and more engaged. It improves decisions but grants no edge that free players can't also earn by playing. **Flag:** some may see better analytics as a soft advantage on Skill/Profit boards. My view is that it's acceptable, because it is information about your own bets, but it's the owner's call.
- **Group tools**: social obligation is the strongest retention lever (research §1). Making the group admin a payer creates a "commissioner" customer who pulls in 10 to 50 free players.

## Explicitly not in Pro
Coins, coin packs, XP boosts, extra rerolls or missions, streak freezes, odds boosts, extra prize eligibility, ad removal (there are no ads), and loot boxes of any kind.

## Mechanics to decide later
- Billing: Stripe (Checkout + Customer Portal). Needs a business entity, the owner's Stripe account and tax setup. **Blocks launch of Pro, not development.**
- Entitlements live in a separate table that betting, ranking and XP code never reads (ARCHITECTURE.md "Guardrails in code").
- Cancel any time in two clicks. Pro cosmetics already dropped stay owned; equipped Pro-only styles (animated frames, themes) revert to the default when the subscription lapses.
- Gifting Pro to a friend: allowed (social), and it buys nothing competitive.

## Open questions for the owner
1. Price point and name ("Pro", "Club", "Season Ticket" fits the sports theme)?
2. Is Insights analytics acceptable in Pro, or must all analytics be free?
3. Should group commissioners get a cheaper "Group Pro" that covers group tools for the whole group?
4. Monthly Pro drop: OK as the core retention hook?
