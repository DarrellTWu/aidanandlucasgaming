import { SEASON_PRIZE_LINES } from "./tuning";
import { seasonBounds, seasonIdFor } from "./season";

export interface NextPrizeLine {
  /** The rank to reach: 100, 10 or 1. */
  line: number;
  /** Profit still needed to match the player sitting on that line (always >= 0). */
  gap: number;
}

/**
 * The next prize line above a ranked player and the profit gap to it. `rankedProfits` is the ranked
 * season board's profits, best first. Returns null when unranked or already #1. Ties share a rank,
 * so matching the line holder's profit is enough.
 */
export function nextPrizeLine(rank: number | null, profit: number, rankedProfits: readonly number[]): NextPrizeLine | null {
  if (rank === null || rank <= 1) return null;
  const line = SEASON_PRIZE_LINES.find((l) => l < rank);
  if (line === undefined) return null;
  const holder = rankedProfits[line - 1];
  if (holder === undefined) return null;
  return { line, gap: Math.max(0, holder - profit) };
}

/** Whole days until the current season (month) ends, counting today; at least 1 while it runs. */
export function seasonDaysLeft(now: Date): number {
  const end = seasonBounds(seasonIdFor(now)).end;
  return Math.max(1, Math.ceil((end.getTime() - now.getTime()) / 86_400_000));
}
