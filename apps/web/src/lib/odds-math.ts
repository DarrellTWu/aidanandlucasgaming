// UI-only formatting helpers. Odds and payout math lives in @alg/core.

export function formatOdds(american: number): string {
  return american > 0 ? `+${american}` : `${american}`;
}

export function formatLine(line: number, signed: boolean): string {
  return signed && line > 0 ? `+${line}` : `${line}`;
}
