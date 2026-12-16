// Teasers: spreads/totals with lines moved in the bettor's favour and a fixed payout table (ADR 0008).
import { americanPayout, americanToDecimal } from "./odds";
import { MAX_TEASER_LEGS, MIN_TEASER_LEGS, TEASER_PAYOUT_AMERICAN, TEASER_POINTS } from "./tuning";
import type { BetStatus, League, LegResult, MarketType, SelectionSide } from "./types";

export const isTeaserMarket = (t: MarketType): boolean => t === "spread" || t === "total";

/** The line a teased leg is graded at: spread +points for the bet side; over -points; under +points. */
export function teaserLine(leg: { marketType: MarketType; side: SelectionSide; line: number | null }, league: League): number {
  if (!isTeaserMarket(leg.marketType) || leg.line === null) throw new RangeError("Only spread and total legs can be teased");
  const pts = TEASER_POINTS[league];
  return leg.marketType === "total" && leg.side === "over" ? leg.line - pts : leg.line + pts;
}

/** Decimal payout multiple for `legs` counting legs, or null when there is no such tier. */
export function teaserDecimal(league: League, legs: number): number | null {
  const a = TEASER_PAYOUT_AMERICAN[league][legs];
  return a === undefined ? null : americanToDecimal(a);
}

export const teaserLegCountOk = (n: number): boolean => n >= MIN_TEASER_LEGS && n <= MAX_TEASER_LEGS;

/** Payout (stake included, rounded down) if every leg of an n-leg teaser wins. */
export function teaserPayout(stake: number, league: League, legs: number): number {
  const a = TEASER_PAYOUT_AMERICAN[league][legs];
  if (a === undefined) throw new RangeError(`No teaser tier for ${legs} legs`);
  return americanPayout(stake, a);
}

/**
 * Settles a teaser from its graded legs (graded at the teased lines). Any loss loses. Pushed/void legs drop
 * out and the bet pays the tier for the legs that won; a single winner left refunds the stake, and no winner
 * left refunds it too.
 */
export function settleTeaser(
  stake: number,
  results: LegResult[],
  league: League,
): { status: Exclude<BetStatus, "open" | "closed">; payout: number } {
  if (results.length === 0) throw new Error("Cannot settle teaser with no legs");
  if (results.includes("lost")) return { status: "lost", payout: 0 };
  const won = results.filter((r) => r === "won").length;
  if (won >= MIN_TEASER_LEGS) return { status: "won", payout: teaserPayout(stake, league, won) };
  const anyPush = results.includes("push");
  return { status: won === 0 && !anyPush ? "void" : "push", payout: stake };
}
