/** American odds are valid if a finite integer outside (-100, 100). */
export function isValidAmericanOdds(a: number): boolean {
  return Number.isInteger(a) && (a >= 100 || a <= -100);
}

function assertValid(a: number): void {
  if (!isValidAmericanOdds(a)) throw new RangeError(`Invalid American odds: ${a}`);
}

export function americanToDecimal(a: number): number {
  assertValid(a);
  return a > 0 ? 1 + a / 100 : 1 + 100 / -a;
}

/** Rounds to the nearest integer American price; never returns a value in (-100, 100). */
export function decimalToAmerican(d: number): number {
  if (!Number.isFinite(d) || d <= 1) throw new RangeError(`Invalid decimal odds: ${d}`);
  if (d >= 2) return Math.max(100, Math.round((d - 1) * 100));
  return Math.min(-100, Math.round(-100 / (d - 1)));
}

/** Implied probability including vig. */
export function impliedProbability(american: number): number {
  return 1 / americanToDecimal(american);
}

/** Normalizes implied probabilities so they sum to 1. */
export function noVigProbabilities(americanOdds: number[]): number[] {
  if (americanOdds.length === 0) return [];
  const probs = americanOdds.map(impliedProbability);
  const total = probs.reduce((s, p) => s + p, 0);
  return probs.map((p) => p / total);
}

/** Fair (no-vig) American price for a probability in (0, 1). Exactly 0.5 gives +100. */
export function probabilityToAmerican(p: number): number {
  if (!(p > 0 && p < 1)) throw new RangeError(`Probability must be in (0, 1): ${p}`);
  return p > 0.5
    ? Math.min(-100, Math.round((-100 * p) / (1 - p)))
    : Math.max(100, Math.round((100 * (1 - p)) / p));
}

/** Total return (stake included) for a winning bet at American odds, rounded down, in exact integer arithmetic. */
export function americanPayout(stake: number, american: number): number {
  assertValid(american);
  return american > 0 ? Math.floor((stake * (100 + american)) / 100) : Math.floor((stake * (100 - american)) / -american);
}
