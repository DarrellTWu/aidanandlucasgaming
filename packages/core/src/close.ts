// "Close bet": early settlement of an open single or parlay at fair value minus a margin (ADR 0008).
// Play money only. Never called "cash out".
import { americanToDecimal } from "./odds";
import { CLOSE_MARGIN, CLOSE_PROB_MAX, CLOSE_PROB_MIN } from "./tuning";
import type { LegResult } from "./types";

export interface CloseLeg {
  americanOdds: number;
  /** graded result, or null while the leg is still undecided */
  result: LegResult | null;
  /** current fair (no-vig) probability the leg wins; required while `result` is null */
  fairProb: number | null;
}

export type CloseQuote =
  | { ok: true; value: number; fairValue: number }
  | { ok: false; reason: "leg_lost" | "not_priced" | "all_decided" | "value_too_low" };

/**
 * value = floor(stake x product(won legs' decimal) x product(open legs: decimal x fair prob) x (1 - CLOSE_MARGIN)).
 * Pushed/void legs drop out. Not available when a leg already lost, when an open leg has no price, when every
 * leg is decided (settlement pays it), or when the value would round to zero.
 */
export function closeValue(stake: number, legs: CloseLeg[]): CloseQuote {
  if (legs.some((l) => l.result === "lost")) return { ok: false, reason: "leg_lost" };
  if (!legs.some((l) => l.result === null)) return { ok: false, reason: "all_decided" };
  let fair = stake;
  for (const l of legs) {
    if (l.result === "push" || l.result === "void") continue;
    const dec = americanToDecimal(l.americanOdds);
    if (l.result === "won") fair *= dec;
    else {
      if (l.fairProb === null) return { ok: false, reason: "not_priced" };
      fair *= dec * Math.min(CLOSE_PROB_MAX, Math.max(CLOSE_PROB_MIN, l.fairProb));
    }
  }
  const value = Math.floor(fair * (1 - CLOSE_MARGIN));
  if (value < 1) return { ok: false, reason: "value_too_low" };
  return { ok: true, value, fairValue: fair };
}
