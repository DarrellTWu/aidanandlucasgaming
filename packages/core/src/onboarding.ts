// Onboarding v1 (docs/design/onboarding-and-metagame.md): pure helpers for the odds explainer and
// the Starter checklist. No I/O. The db layer gathers StarterFacts; this module derives the items.
import { americanPayout, americanToDecimal, impliedProbability, noVigProbabilities } from "./odds";

// --- Odds explainer ------------------------------------------------------------------------

export interface PriceExplainer {
  /** Total return including the stake (rounded down, same rule as real bets) */
  payout: number;
  /** Profit if it wins */
  profit: number;
  /** Implied probability of the price, vig included, in [0, 1] */
  impliedProbability: number;
}

/** What a stake at an American price pays and what chance the price implies. */
export function explainPrice(stake: number, american: number): PriceExplainer {
  const payout = americanPayout(stake, american);
  return { payout, profit: payout - stake, impliedProbability: impliedProbability(american) };
}

export interface ParlayRow {
  legs: number;
  /** Total return per 1 staked (decimal odds product) */
  multiplier: number;
  /** Chance every leg wins, using the fair (no-vig) chance of one leg */
  hitChance: number;
  /** Average total return per 100 staked if every leg is priced like this: 100 x multiplier x hitChance */
  expectedReturnPer100: number;
}

/** Singles-to-parlay table for `legs` identical legs, each priced `american` in a two-way market at the same price. */
export function parlayTable(american: number, maxLegs = 4): ParlayRow[] {
  const fair = noVigProbabilities([american, american])[0]!;
  const dec = americanToDecimal(american);
  return Array.from({ length: maxLegs }, (_, i) => {
    const legs = i + 1;
    const multiplier = dec ** legs;
    const hitChance = fair ** legs;
    return { legs, multiplier, hitChance, expectedReturnPer100: 100 * multiplier * hitChance };
  });
}

// --- Starter checklist -----------------------------------------------------------------------

export const STARTER_ITEMS = [
  { id: "read_odds", label: "Read how odds work", hint: "A 60-second explainer", href: "/learn/odds" },
  { id: "first_single", label: "Place a single", hint: "One pick, one price", href: "/" },
  { id: "first_parlay", label: "Build a parlay", hint: "Two or more legs on one slip", href: "/" },
  { id: "join_group", label: "Join or start a group", hint: "Play with friends", href: "/groups" },
  { id: "go_social", label: "React to a bet or follow a player", hint: "Say hi in the feed", href: "/feed" },
] as const;

export type StarterItemId = (typeof STARTER_ITEMS)[number]["id"];

/** Everything the checklist reads; all derived from data the app already stores. */
export interface StarterFacts {
  readOddsGuide: boolean;
  /** Season or contest bets with exactly one leg */
  singleBets: number;
  /** Bets with two or more legs (parlay, same-game parlay, teaser, round robin child) */
  multiLegBets: number;
  groups: number;
  reactionsGiven: number;
  following: number;
}

export const emptyStarterFacts = (): StarterFacts => ({ readOddsGuide: false, singleBets: 0, multiLegBets: 0, groups: 0, reactionsGiven: 0, following: 0 });

export interface StarterItemState {
  id: StarterItemId;
  label: string;
  hint: string;
  href: string;
  done: boolean;
}

export interface StarterChecklist {
  items: StarterItemState[];
  doneCount: number;
  total: number;
  complete: boolean;
}

const DONE: Record<StarterItemId, (f: StarterFacts) => boolean> = {
  read_odds: (f) => f.readOddsGuide,
  first_single: (f) => f.singleBets > 0,
  first_parlay: (f) => f.multiLegBets > 0,
  join_group: (f) => f.groups > 0,
  go_social: (f) => f.reactionsGiven > 0 || f.following > 0,
};

export function deriveChecklist(facts: StarterFacts): StarterChecklist {
  const items = STARTER_ITEMS.map((i): StarterItemState => ({ ...i, done: DONE[i.id](facts) }));
  const doneCount = items.filter((i) => i.done).length;
  return { items, doneCount, total: items.length, complete: doneCount === items.length };
}
