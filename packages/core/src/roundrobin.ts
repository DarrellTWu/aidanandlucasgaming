// Round robins: every k-leg parlay out of N selections, each staked separately (ADR 0008).
import { RR_MAX_SELECTIONS, RR_MIN_SELECTIONS } from "./tuning";

/** All index combinations of size k out of n, in lexicographic order. */
export function combinations(n: number, k: number): number[][] {
  const out: number[][] = [];
  const cur: number[] = [];
  const go = (start: number): void => {
    if (cur.length === k) {
      out.push([...cur]);
      return;
    }
    for (let i = start; i <= n - (k - cur.length); i++) {
      cur.push(i);
      go(i + 1);
      cur.pop();
    }
  };
  if (k >= 0 && k <= n) go(0);
  return out;
}

export function roundRobinCount(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return Math.round(r);
}

/** Why a round robin shape is invalid, or null. */
export function roundRobinShapeError(n: number, k: number): string | null {
  if (!Number.isInteger(n) || n < RR_MIN_SELECTIONS || n > RR_MAX_SELECTIONS)
    return `A round robin needs ${RR_MIN_SELECTIONS} to ${RR_MAX_SELECTIONS} selections.`;
  if (!Number.isInteger(k) || k < 2 || k > n - 1) return `Choose parlays of 2 to ${n - 1} legs ("by 2s" ... "by ${n - 1}s").`;
  return null;
}
