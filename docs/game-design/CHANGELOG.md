# Game-rule changelog

Dated log of decisions that change game rules, the economy, scoring or a tunable value. Newest first. Add an entry (and update [tuning.md](tuning.md)) in the same change as any such rule change.

Source: ADRs and `git log`. The whole project to date was built on 2026-12-16 (UTC), so entries are ordered by commit time that day. Hashes refer to this repository.

Entry format: **date** - what changed - old -> new - why - reference.

## 2026-12-16

| Time | Decision | Old -> new | Why | Ref |
|---|---|---|---|---|
| (this change) | **Tunables centralized in `packages/core/src/tuning.ts`; UI copy derived from constants; declined duels get `finalizedAt`** | Elo start/K, tier thresholds, contest bankroll, group/contest/pool limits, feed and achievement thresholds, league board minimum were literals or per-package constants -> one module (values unchanged). Leaderboard, group, contests and recap copy now format from `SEASON_START_BANKROLL`, `DAILY_ALLOWANCE`, `CONTEST_BANKROLL`, `LEADERBOARD_MIN_SETTLED_BETS`. `declineDuel` now sets `finalized_at` like expiry. ADR 0005 updated (contest finalization at `endsAt`, tournaments start open/live) | Single place to tune; docs and code cannot drift; consistent duel data | `docs/game-design/tuning.md` |
| (this change) | **Duel tier thresholds (record)** | Bronze < 1150, Silver < 1250, Gold < 1350, Platinum < 1500, Diamond >= 1500 (the 09:53 re-centering, below) now live in `TIER_THRESHOLDS`; no value change | Centralization | `tuning.ts` |
| (this change) | **Social loops** | none -> follows; opt-in "share my open picks" (default off, group co-members only); tail/fade of shared, unstarted bets at current prices with server-verified attribution; reactions (fire, clap, laugh, ice; one per item); settled-only activity feed (win: profit >= 1,000 or 3+ legs or single at +500; loss: stake >= 500; duel results; top-3 finishes in 4+ entrant tournaments; badges; group joins); 12 achievements (see social-and-progression.md); public season recap | FEATURES.md adopt list; recognition only, no coin rewards, no streaks | `095a7f1`, migration 0005 |
| (this change) | **Pools** | none -> survivor (loss/tie/no pick eliminates, no team reuse, cancelled survives), pick'em against the spread (line locked per pick; optional confidence 1..N), prop pick'em (2-6 picks; 3/5/10/20/40 points; pushes drop out); system "NFL Survivor" per month and weekly "NBA Pick'em"; group pools (5 active per creator); no coins move | Free skill-leaning formats for the social loop | `7c5f2be`, ADR 0006, migration 0004 |
| (this change) | Game design docs created; rule that rule/tunable changes update `docs/game-design/` | none -> `docs/game-design/` | Let owners review and tune the game | this folder |
| 09:53 | **Duel tiers re-centered so new players start in Silver** | Bronze < 1100, Silver < 1200, Gold < 1300, Platinum < 1450, Diamond >= 1450 -> Bronze < 1150, Silver < 1250, Gold < 1350, Platinum < 1500, Diamond >= 1500 (start rating 1,200 unchanged) | At 1,200 a new player sat on the Silver/Gold edge; now sits mid-Silver and needs about four straight wins to reach Gold | `3376ac4`, ADR 0005 |
| 09:51 | **Contests engine: duels and tournaments** | none -> separate 1,000-coin contest wallets; duels with Elo (start 1,200, K = 32) and Bronze..Diamond tiers; flagship tournaments "NBA Night" (nightly, games from 6 PM ET, last start + 3 h) and "NFL Sunday Open" (Sundays, last start + 3.5 h); group tournaments; window presets tonight / weekend / week; 30-minute lead; max 10 pending duels and 5 active tournaments per creator; hidden opponent picks until game start; contest bets excluded from season boards | Owner direction: include every compelling competition structure that is not a dark pattern | `0d71dbe`, ADR 0005, FEATURES.md |
| 09:32 | **Weekly and per-league boards** | Season board only -> plus weekly (Mon-Sun ET, bets count in the week they settle, realized profit, min 5 settled bets) and NBA/NFL boards (bets whose legs are all in the league, min 10) | More frequent reward loops; a fresh start every Monday | `9d4c5c2`, ADR 0002 addendum |
| 09:32 | **Player props** | Game lines only -> `player_prop` market: NBA points; NFL passing and rushing yards. Over/under with a line, push on exact, void if the player does not play. Simulated: 3 NBA players per team; QB and RB per NFL team; line = floor(expected) + 0.5; prices -110/-110, -115/-105, -105/-115 | Props are core to the product pillars | `9d4c5c2`, ADR 0004 |
| 09:29 | Server hardening: server derives each leg's event (closes a same-game-parlay bypass); in-memory token-bucket rate limits on sign-in, sign-up, bet placement, groups, contests | none -> `POLICIES` in `rate-limit.ts` | Security; also protects the `duplicate_event` rule | `365bea5` |
| 09:21 | **Groups, invite links, referrals, profiles, shareable bets** | none -> groups (50 per user, 500 members, 40-character names, 10-char invite codes); referral credits the group owner on new sign-up via invite, recognition only (no coin reward); public profiles; shareable settled-bet pages; group boards use the season board for members | Social is core (PRINCIPLES) | `79b8ff8` |
| 09:05 | **Daily top-up replaced by a fixed daily allowance** | Top-up to 10,000 when below, on first activity of a day -> fixed +1,000 for every later calendar day of the season for everyone (start 10,000 on day 1), missed days accrue, mid-season joiners backfilled to the same total as everyone. Score = balance + open stakes - coins granted | Owner revision (the commit and ADR record the change, not a separate rationale). Per ADR 0002: grants are equal for everyone on a given day, so ranking by profit equals ranking by balance + open stakes, the allowance never counts as winnings, and busting is never a dead end | `09d4fca`, ADR 0002 |
| 09:03 | **Bet caps removed; rebuys replaced by a daily refresh** | Max stake 1,000 and per-parlay payout cap 100,000; unlimited rebuys back to 10,000 when below 100 (each rebuy subtracted from score) -> no maximum stake (balance only), no maximum payout; daily top-up to 10,000 (see 09:05 for the final form). Minimum stake 10 | Owner direction: long-shot parlays hitting are part of the thrill being displaced from real-money betting (ADR 0002). The schema comments that wallet amounts are `bigint` because payouts are uncapped | `dd256dd`, ADR 0002 |
| 09:04 | Odds source: deterministic simulated provider behind `OddsProvider` | none -> `SimulatedOddsProvider`: moneyline overround 1.045, drift +/-10 cents every 6 hours, spread/total about -110, cancel rate 1/200, NFL tie rate 0.3% | Playable without a paid licence; real provider later | `5d7a415`, ADR 0003 |
| 08:56 | **Initial bankroll and ranking model** | none -> monthly seasons, 10,000 start; rebuy if balance + open stakes < 100 (unlimited, each counts against you); max stake 1,000 (10% of start) and 100,000 parlay payout cap; ranking by season profit with minimum 10 settled bets; no-vig probability stored per leg for later calibration scoring | Resolve PRINCIPLES.md open questions for the MVP | `269c5a2`, ADR 0002 (original text; core scoring code in `3f8b108`) |
| 09:03 | Days and seasons cut at midnight America/New_York (season = calendar month, already in the original ADR) | unspecified -> `BOOK_TIMEZONE` | US sports nights straddle UTC midnight | `dd256dd`, ADR 0002 |
| 08:40-08:51 | Mission and guardrails: engagement-first, no real money, no cash-out, no pay-to-win, no dark patterns | none -> README, PRINCIPLES | | `54a0a9b`, `1662325` |

## Rejected during design (see FEATURES.md)

Login streaks, loot boxes/spins, "place N bets" missions, loss-chasing nudges, parlay insurance and bet credits, purchasable coins, real-money cash-out. Details and reasons in [README.md](README.md#6-what-we-deliberately-rejected).

## Open decisions

| Topic | Status |
|---|---|
| Real odds provider and licence | Awaiting owner (STATUS.md) |
| Pools (survivor, pick'em, prop pick'em) | Built; see [pools.md](pools.md). Open: profile display, whether `cancelled` is ever used |
| Whether variance-seeking at the top of the board needs a counterweight | Raised in README tensions; no decision |
| Prizes for flagship tournaments and leaders | Phase 3 |
