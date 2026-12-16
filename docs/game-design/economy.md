# Economy

Play-money coins. Integers only. No real money, no cash-out, no purchasable coins (PRINCIPLES.md hard rules). Values below are read from code; the knob list with file locations is in [tuning.md](tuning.md).

## Key values

| Item | Value | Code |
|---|---|---|
| Season length | One calendar month in `America/New_York` | `seasonIdFor`, `BOOK_TIMEZONE` |
| Season start bankroll | 10,000 coins on day 1 | `SEASON_START_BANKROLL` |
| Daily allowance | +1,000 for every later calendar day of the season | `DAILY_ALLOWANCE` |
| Minimum stake | 10 | `MIN_STAKE` |
| Maximum stake | None (balance is the only limit) | owner decision, ADR 0002 |
| Maximum payout | None | owner decision, ADR 0002 |
| Max parlay legs | 10 | `MAX_PARLAY_LEGS` |
| Contest bankroll | 1,000 per entrant, per contest | `CONTEST_BANKROLL` |
| Payout rounding | Total return (stake included) rounded **down** to a whole coin | `potentialPayout` (`Math.floor`) |

Total granted to a player by day `d` of the month: `10,000 + 1,000 x (d - 1)`.

| Day | 1 | 10 | 15 | 16 | 28 | 30 | 31 |
|---|---|---|---|---|---|---|---|
| Granted so far | 10,000 | 19,000 | 24,000 | 25,000 | 37,000 | 39,000 | 40,000 |

(A 31-day month ends at 40,000; a 30-day month at 39,000; February at 37,000 or 38,000.)

## Sources and sinks

| | Where coins enter | Where coins leave |
|---|---|---|
| **Season wallet** | `season_grant` (+10,000 on wallet creation); `daily_topup` (+1,000 per day, accrued); `bet_payout` (won bets); `bet_refund` (push or void bets: stake returned) | `bet_stake` (every bet). A lost bet's stake is simply never returned. The vig built into the prices is the only systematic sink. The month ending abandons the wallet (no carryover) |
| **Contest wallet** | `contest_grant` (+1,000 at entry) and payouts/refunds of contest bets | Contest stakes. Wallet is abandoned when the contest ends; nothing flows back to the season |
| **Pools** | None: picks only (ADR 0006) | None |

There is no inflation control needed beyond the monthly reset: wallets are per season, so a stack never compounds across months. Within a month, winners are not capped and keep their stack.

## Season start and the daily allowance

- A **wallet** is created lazily the first time a player is active in a season (placing a bet, or loading any page that shows their balance). It is created holding what every player has been granted through today.
- The allowance is **fixed**: exactly 1,000 per calendar day, the same for everyone, regardless of balance or activity. It is not a top-up to a target (that earlier design was replaced; see CHANGELOG).
- **Accrual / backfill:** `getWalletForDay` credits `target - granted` on first activity of a new day, where `target = seasonGrantedThrough(season, day)`. Missed days accrue and arrive as one `daily_topup` ledger entry. A brand-new wallet gets `season_grant` +10,000 and, if joined after day 1, one `daily_topup` for the rest.
- There is no claim button, no streak, no expiry. The credit happens on the player's next activity, not at midnight.
- The wallet stores `granted` (total coins granted) and `lastTopUpDay`. `granted` is what the season score subtracts; the allowance therefore never counts as winnings.
- Contest wallets are not topped up (`lastTopUpDay` is null).

## Ledger

Append-only (`ledger_entries`); signed `amount`; `bet_id` set for bet-related kinds. The wallet balance is a cached sum and must equal the ledger sum (`checkLedgerIntegrity`); a DB `CHECK (balance >= 0)` guards overdrafts.

| Kind | Sign | When | Notes |
|---|---|---|---|
| `season_grant` | + | Season wallet created | Always 10,000 |
| `daily_topup` | + | First activity on a new day (or wallet created after day 1) | `target - granted`, can span many days |
| `bet_stake` | - | Bet placed | Per bet, linked to `bet_id` |
| `bet_payout` | + | Bet settles `won` | Full return incl. stake |
| `bet_refund` | + | Bet settles `push` or `void` | Returns the stake. (Written whenever payout > 0 and status is not `won`). SGPs with a pushed/void leg and teasers with fewer than two winners left also refund |
| `bet_close` | + | Bet closed early ("Close bet") | The close value (stake included, 5% margin off fair value). The bet becomes `closed` with that payout; counts for profit |
| `contest_grant` | + | Contest entered | The contest bankroll (1,000 by default) |

A lost bet writes no ledger entry at settlement (payout is 0); its stake was already debited when placed.

## Contest bankrolls

Every entrant of every contest (duel or tournament) gets the same 1,000 coins in a separate wallet (`wallets.contestId` set), created at entry. Same `MIN_STAKE` and slip rules apply. Season queries filter `contest_id is null`, so contest coins and bets can never alter season standings, season My Bets, the all-time record or the profile. Full rules in [contests.md](contests.md).

## No caps (owner decision)

Removed on 2026-12-16 (see CHANGELOG): no maximum stake, no maximum payout, no rebuys. The only stake bounds are `MIN_STAKE` (10), the wallet balance, and an input sanity cap of 1,000,000,000 in the zod schema (`apps/web/src/lib/schemas.ts`, not a game rule).

## Bigints and precision

| Column | Type | Mode |
|---|---|---|
| `wallets.balance`, `wallets.granted` | `bigint` | JS `number` |
| `ledger_entries.amount` | `bigint` | JS `number` |
| `bets.stake`, `bets.potential_payout`, `bets.payout` | `bigint` | JS `number` |
| `contests.bankroll`, `contest_entries.final_score` | `bigint` | JS `number` |
| `events` scores, `selections.american_odds`, ratings | `integer` | |

`mode: "number"` is exact up to 2^53 - 1 (about 9.007 x 10^15). Leaderboard SQL casts to `float8`, which has the same exactness limit. Nothing enforces a ceiling, so uncapped payouts are safe only below that. Headroom check (analysis, not code): the longest simulated moneyline price is about +855; a 10-leg parlay of those at a 40,000-coin stake would pay about 2.7 x 10^14, so the limit is not close for normal play, but compounding re-stakes could in principle approach it. If payouts ever get that large, add a guard or move to `bigint` JS values.

## Worked examples

All use December 2026 (31 days, New York time). Odds are American; decimal = 1 + 100/110 = 1.9091 for -110.

### A. Mid-month joiner

Joins on Dec 10 (day 10).

| Step | Balance | Granted | Ledger |
|---|---|---|---|
| First activity Dec 10 | 19,000 | 19,000 | `season_grant` +10,000; `daily_topup` +9,000 (days 2-10) |
| Active again Dec 11 | 20,000 | 20,000 | `daily_topup` +1,000 |
| Skips Dec 12-14, returns Dec 15 | 24,000 | 24,000 | one `daily_topup` +4,000 (days 12-15) |

A player who has been there since Dec 1 and never bet also holds 24,000 on Dec 15, so their profit (0) equals the joiner's (0). Late joining costs only time, not coins.

### B. A busted player

Joins Dec 1. On Dec 3 they have been granted 12,000 and lose all of it.

| Step | Balance | Granted | Open stakes | Profit (`balance + open - granted`) |
|---|---|---|---|---|
| Dec 3, after final loss | 0 | 12,000 | 0 | -12,000 |
| Dec 3 later: tries 10-coin bet | rejected: `insufficient_balance` | | | |
| Dec 4 first activity | 1,000 | 13,000 | 0 | -12,000 |
| Skips Dec 5-9, returns Dec 10 | 7,000 | 19,000 | 0 | -12,000 |

The allowance gave them playing money without touching their score. Their season rank stays poor unless they hit a long shot; the weekly board and contests are fresh starts.

### C. A big parlay hit

Player holds 10,000 on Dec 1 and bets 1,000 on a 4-leg parlay: -110 (spread), -110 (total), +130 (moneyline), -115 (prop). Decimal odds: 1.9091 x 1.9091 x 2.30 x 1.8696 = 15.671.

| Event | Balance | Ledger |
|---|---|---|
| Place | 9,000 | `bet_stake` -1,000 |
| All four legs win | 24,671 | `bet_payout` +15,671 (`floor(1,000 x 15.671)`) |

Profit on the season board: +14,671. If each leg were a true 50/50 the hit probability would be 1/16 (6.25%) and the expected return 6.25% x 15.671 = 97.9% of stake (each leg's vig compounds; real legs are not all 50/50).

A 10-leg all-favorite version: 1,000 on ten -110 legs pays `floor(1,000 x 1.9091^10)` = 643,081 coins; profit +642,081; if each leg were 50/50 the hit probability is 1/1024 (about 0.098%) and expected return 62.8% of stake. This is the case the "no caps" decision allows.

### D. A parlay leg drops out

Player bets 100 on a 2-leg parlay: -110 and +150. Potential payout at placement: `floor(100 x 1.9091 x 2.5)` = 477. The +150 leg pushes; the -110 leg wins.

| Result | Status | Payout | Ledger |
|---|---|---|---|
| Push leg dropped, remaining legs graded | `won` | `floor(100 x 1.9091)` = 190 | `bet_payout` +190 |

If instead every leg were void or push, the bet settles `void` (all void) or `push` (any push) and `bet_refund` +100 returns the stake.
