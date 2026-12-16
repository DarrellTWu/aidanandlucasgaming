import { REBUY_THRESHOLD } from "./types";

/** Season id = UTC calendar month, e.g. "2026-03". */
export function seasonIdFor(date: Date): string {
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  return `${String(date.getUTCFullYear()).padStart(4, "0")}-${m}`;
}

/** [start, end) in UTC. */
export function seasonBounds(seasonId: string): { start: Date; end: Date } {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(seasonId);
  if (!match) throw new RangeError(`Invalid season id: ${seasonId}`);
  const y = Number(match[1]);
  const m = Number(match[2]) - 1;
  return { start: new Date(Date.UTC(y, m, 1)), end: new Date(Date.UTC(y, m + 1, 1)) };
}

export function canRebuy(balance: number, openStakes: number): boolean {
  return balance + openStakes < REBUY_THRESHOLD;
}
