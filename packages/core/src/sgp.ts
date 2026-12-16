// Same-game parlay (SGP) rules and correlation-aware pricing. See docs/adr/0008-advanced-bet-types.md.
//
// Pricing is a closed form (no Monte Carlo): each leg is a threshold on a latent standard normal built
// from the simulated model (final margin U and final total V are independent normals). Pairs of legs get
// a correlation from those loadings, converted to a joint probability with the tetrachoric series in
// ./normal. The parlay price is the product of the leg prices divided by the (>= 1) correlation factor,
// less SGP_EXTRA_MARGIN. Negative correlation is never rewarded (the factor is floored at 1).

import { americanToDecimal } from "./odds";
import { bivariateJointProbability } from "./normal";
import {
  MAX_SGP_LEGS,
  MIN_SGP_LEGS,
  SGP_EXTRA_MARGIN,
  SGP_MIN_DECIMAL,
  SGP_MODEL,
  SGP_PROP_SCORE_CORR,
} from "./tuning";
import type { League, MarketType, PropType, SelectionSide } from "./types";

export interface SgpLeg {
  selectionId: string;
  marketId: string;
  eventId: string;
  marketType: MarketType;
  side: SelectionSide;
  line: number | null;
  americanOdds: number;
  /** no-vig probability of this leg from its own market */
  probNoVig: number;
  propType?: PropType | null;
  playerName?: string | null;
  /** player_prop legs: the player's team */
  playerTeam?: "home" | "away" | null;
}

export type SgpIssueCode =
  | "too_few_legs"
  | "too_many_legs"
  | "sgp_multiple_events"
  | "duplicate_selection"
  | "contradictory_legs"
  | "redundant_legs"
  | "unknown_player_team"
  | "price_too_short";

export interface SgpIssue {
  code: SgpIssueCode;
  message: string;
  selectionIds: string[];
}

const sideSign = (side: SelectionSide): 1 | -1 => (side === "home" || side === "over" ? 1 : -1);

/** Spread line of the side that is bet on (null for other markets). */
const spreadLine = (l: SgpLeg): number => l.line ?? 0;

/**
 * Logical conflicts between two legs of one game. Returns an issue code or null (allowed, possibly correlated).
 *  - same market, both sides, or the same selection twice
 *  - moneyline + spread on the SAME side: one implies the other (cover => win for a favourite, win => cover for
 *    an underdog), so the combo is the harder leg priced twice
 *  - moneyline on X + spread on the OTHER side Y with Y laying points (or pick'em): Y covering means Y wins
 */
export function sgpPairIssue(a: SgpLeg, b: SgpLeg): { code: SgpIssueCode; message: string } | null {
  if (a.selectionId === b.selectionId) return { code: "duplicate_selection", message: "The same selection cannot be added twice." };
  if (a.marketId === b.marketId) return { code: "contradictory_legs", message: "You can't bet both sides of one market." };
  const [ml, sp] = a.marketType === "moneyline" && b.marketType === "spread" ? [a, b] : b.marketType === "moneyline" && a.marketType === "spread" ? [b, a] : [null, null];
  if (ml && sp) {
    if (ml.side === sp.side) return { code: "redundant_legs", message: "Moneyline and spread on the same team overlap; pick one." };
    if (spreadLine(sp) <= 0) return { code: "contradictory_legs", message: "Those picks cannot both win." };
  }
  return null;
}

interface Loading {
  u: number;
  v: number;
}

function loadingFor(l: SgpLeg, league: League): Loading | null {
  const s = sideSign(l.side);
  switch (l.marketType) {
    case "moneyline":
    case "spread":
      return { u: s, v: 0 };
    case "total":
      return { u: 0, v: s };
    case "player_prop": {
      if (!l.propType || !l.playerTeam) return null;
      const { marginSd, totalSd } = SGP_MODEL[league];
      const norm = Math.hypot(marginSd, totalSd);
      const corr = SGP_PROP_SCORE_CORR[l.propType];
      const teamSign = l.playerTeam === "home" ? 1 : -1;
      return { u: s * corr * teamSign * (marginSd / norm), v: s * corr * (totalSd / norm) };
    }
  }
}

/** Correlation of the latent variables of two different legs of one game. */
export function sgpLegCorrelation(a: SgpLeg, b: SgpLeg, league: League): number {
  const la = loadingFor(a, league);
  const lb = loadingFor(b, league);
  if (!la || !lb) return 0;
  return la.u * lb.u + la.v * lb.v;
}

/** Structural checks for an SGP: leg count, single event, and pairwise conflicts. */
export function sgpValidateLegs(legs: SgpLeg[], league: League): SgpIssue[] {
  const issues: SgpIssue[] = [];
  if (legs.length < MIN_SGP_LEGS)
    issues.push({ code: "too_few_legs", message: `A same-game parlay needs at least ${MIN_SGP_LEGS} legs.`, selectionIds: [] });
  if (legs.length > MAX_SGP_LEGS)
    issues.push({ code: "too_many_legs", message: `A same-game parlay can have at most ${MAX_SGP_LEGS} legs.`, selectionIds: [] });
  if (new Set(legs.map((l) => l.eventId)).size > 1)
    issues.push({ code: "sgp_multiple_events", message: "All legs of a same-game parlay must be on one game.", selectionIds: [] });
  for (const l of legs)
    if (l.marketType === "player_prop" && !l.playerTeam)
      issues.push({ code: "unknown_player_team", message: "This player prop cannot be used in a same-game parlay.", selectionIds: [l.selectionId] });
  for (let i = 0; i < legs.length; i++)
    for (let j = i + 1; j < legs.length; j++) {
      const issue = sgpPairIssue(legs[i]!, legs[j]!);
      if (issue) issues.push({ ...issue, selectionIds: [legs[i]!.selectionId, legs[j]!.selectionId] });
    }
  return issues;
}

export interface SgpPrice {
  /** product of the legs' decimal odds */
  baseDecimal: number;
  /** 1 / correlation factor, in (0, 1]: how much of the base price survives positive correlation */
  adjustment: number;
  /** final decimal price after correlation and SGP_EXTRA_MARGIN */
  decimal: number;
  /** product of the pairwise joint/independent ratios, before the floor at 1 and the joint-probability cap */
  correlationFactor: number;
  /** estimated probability all legs win */
  jointProb: number;
}

/**
 * Price of a structurally valid SGP (call sgpValidateLegs first). Pairwise joint probabilities come from the
 * latent-normal model; the joint of all legs is the independent product times the product of pairwise ratios,
 * capped at the least likely leg.
 */
export function sgpPrice(legs: SgpLeg[], league: League): SgpPrice {
  const baseDecimal = legs.reduce((p, l) => p * americanToDecimal(l.americanOdds), 1);
  const independent = legs.reduce((p, l) => p * l.probNoVig, 1);
  let ratio = 1;
  for (let i = 0; i < legs.length; i++)
    for (let j = i + 1; j < legs.length; j++) {
      const a = legs[i]!;
      const b = legs[j]!;
      const rho = sgpLegCorrelation(a, b, league);
      if (rho === 0) continue;
      const joint = bivariateJointProbability(a.probNoVig, b.probNoVig, rho);
      ratio *= joint / (a.probNoVig * b.probNoVig);
    }
  const minP = Math.min(...legs.map((l) => l.probNoVig));
  const jointProb = Math.min(independent * ratio, minP);
  const factor = Math.max(1, jointProb / independent);
  const adjustment = 1 / factor;
  const decimal = baseDecimal * adjustment * (1 - SGP_EXTRA_MARGIN);
  return { baseDecimal, adjustment, decimal, correlationFactor: ratio, jointProb };
}

/** Full validation plus pricing; `price_too_short` when the adjusted price is not worth offering. */
export function priceSgp(
  legs: SgpLeg[],
  league: League,
): { ok: true; price: SgpPrice } | { ok: false; issues: SgpIssue[] } {
  const issues = sgpValidateLegs(legs, league);
  if (issues.length > 0) return { ok: false, issues };
  const price = sgpPrice(legs, league);
  if (price.decimal < SGP_MIN_DECIMAL)
    return { ok: false, issues: [{ code: "price_too_short", message: "These picks are too closely related to price as a parlay.", selectionIds: [] }] };
  return { ok: true, price };
}

/** Total return (stake included) for an SGP, rounded down. */
export const sgpPayout = (stake: number, price: SgpPrice): number => Math.floor(stake * price.decimal);
