// TODO: replace with @alg/core (`americanToDecimal`, `potentialPayout`) once it lands.
// Local minimal implementation so the UI shell is self-contained.

export const MIN_STAKE = 10;
export const MAX_STAKE = 1_000;

export function americanToDecimal(american: number): number {
  return american > 0 ? 1 + american / 100 : 1 + 100 / Math.abs(american);
}

export function decimalToAmerican(decimal: number): number {
  if (decimal >= 2) return Math.round((decimal - 1) * 100);
  return -Math.round(100 / (decimal - 1));
}

export function combinedDecimal(americanOdds: number[]): number {
  return americanOdds.reduce((acc, o) => acc * americanToDecimal(o), 1);
}

/** Total return (stake included), integer coins, rounded down. */
export function potentialPayout(stake: number, americanOdds: number[]): number {
  return Math.floor(stake * combinedDecimal(americanOdds));
}

export function formatOdds(american: number): string {
  return american > 0 ? `+${american}` : `${american}`;
}

export function formatLine(line: number, signed: boolean): string {
  return signed && line > 0 ? `+${line}` : `${line}`;
}
