# ADR 0007 — One Leaderboards hub: periods × metrics × scopes; skill metric; annual board

**Owner direction (2026-12-16):** one Leaderboards tab; profit, skill and future boards are sub-tabs of it. We want a variety of competitions: weekly, monthly, annual leaderboards, plus one-shots (duels, tournaments, pools — these live under Play).

## Structure

The Leaderboards destination is a single page with three selectors (URL search params, shareable):

| Selector | Values | Default |
|---|---|---|
| **Metric** (sub-tabs) | `profit` · `skill` (future: `duels` rating, `pools`) | `profit` |
| **Period** | `week` · `month` (= season) · `year` | `month` |
| **Scope** | `all` · `NBA` · `NFL` · `following` · `group:<id>` | `all` |

Every combination works. Group pages link to the hub with `scope=group:<id>` instead of rendering their own board. The "competition calendar" a player sees: weekly + monthly + annual boards (ongoing) and one-shots under Play.

## Periods
- **Week:** Mon–Sun, America/New_York (existing).
- **Month:** the season (existing).
- **Year:** calendar year, America/New_York. **Profit** = sum of that user's season profits for the months of the year (each month: balance + open stakes − granted, computed at month end for closed months, live for the current month). Equal daily grants mean this stays fair for late joiners within a month; a player who skipped whole months simply has fewer months contributing (0 for those months, not negative).
- Eligibility minimums (settled bets in period): week 5, month 10, year 50 (profit); skill uses graded legs (below).

## Skill metric ("Sharpness")

Goal: reward being right *relative to the price*, independent of stake size, volume grinding, or one lottery ticket.

- Unit of evaluation is the **leg** (a single = 1 leg; each parlay leg separately), using the leg's stored `impliedProbNoVig` (`p`) at placement and the leg's result (`won` = 1, `lost` = 0; push/void excluded).
- **Dedupe:** a user's repeated bets on the same selection count once (first placement), so re-betting a pick can't inflate the score.
- **Clamp** `p` to [0.05, 0.95] so extreme long shots can't dominate.
- **Score** = z-score of beating the market: `z = Σ(o − p) / sqrt(Σ p(1 − p))` over the period's graded, deduped legs. Displayed as **Sharpness** (z to one decimal) alongside "Hit rate X% vs market Y%".
- Eligibility: ≥ 30 graded legs in the period (week: 15).
- Contest and season bets both count for skill (it's about judgment, not coins); pools excluded for now.

Why z rather than raw excess hit rate: z naturally needs more evidence before ranking someone high, so 3-for-3 doesn't beat a 120-leg track record; why per leg: a parlay's joint probability makes rare hits explode the score.

## Consequences
- Profit board remains the headline; Skill is the rationalist board. Same eligibility tie-handling as ADR 0002.
- Existing separate group/league/weekly leaderboards fold into the hub.
- The simulated feed has little exploitable edge (see game-design docs), so Skill scores will cluster near 0 until real odds arrive — expected.
