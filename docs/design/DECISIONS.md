# Design decisions

Design canvas (private to owner): https://claude.ai/artifact/V7fDTU4415q4xrTZai3gTB

| Date | Decision | Source |
|---|---|---|
| 2026-12-16 | **Visual language: "Arcade League"** (canvas direction B): cream ground, purple + yellow accents, chunky rounded type (Fredoka headings, Nunito body), thick outlines, hard offset shadows, pressable buttons, badges. Night Game (A) and Sports Section (C) retired; C's idea of showing implied probability may return as an option. | Owner |
| 2026-12-16 | **Navigation: 5 destinations** — Board, Play (duels, tournaments, pools), Leaderboards, Social (feed, groups, following), Me (my bets, profile, achievements, recap, settings). Same five on desktop top nav and mobile bottom bar. | Proposed on canvas page "Navigation & new screens"; owner confirmed one Leaderboards tab |
| 2026-12-16 | **One Leaderboards tab** with metric sub-tabs (Profit, Skill, future), period (week/month/year) and scope (all/league/following/group). See ADR 0007. | Owner |
| 2026-12-16 | **Competition variety:** weekly, monthly, annual boards + one-shots (duels, tournaments, pools). | Owner |

Guardrails that apply to every screen: no "$" (coins only), no countdown/urgency styling, no streak mechanics, no "bet again" nudges after outcomes; celebratory moments offer Share and See leaderboard only.
