// Futures: "Most wins this month" per league (ADR 0008). Prices come from the odds provider; these are
// the shared shapes and pure helpers.
import { americanPayout } from "./odds";
import { seasonBounds } from "./season";
import { FUTURES_CLOSE_DAYS_BEFORE_END } from "./tuning";
import type { League } from "./types";

export type FuturesStatus = "open" | "closed" | "settled";

export interface FuturesSelectionSnapshot {
  id: string;
  team: string;
  americanOdds: number;
}

export interface FuturesMarketSnapshot {
  id: string;
  league: League;
  /** 'YYYY-MM' in the book timezone (same ids as seasons) */
  periodKey: string;
  title: string;
  selections: FuturesSelectionSnapshot[];
}

/** Provider verdict on a month: complete once every game of the month is final or cancelled. */
export interface FuturesResult {
  marketId: string;
  complete: boolean;
  /** winning team name when complete (most wins; ties broken by point differential, then name) */
  winnerTeam: string | null;
}

/**
 * `fut-<league>-wins-<feed fingerprint>-<YYYY-MM>`. The fingerprint identifies the provider's seed so a market from
 * before a seed rotation is never settled against the new seed's games; omitted, it gives the legacy form.
 */
export const futuresMarketId = (league: League, periodKey: string, fingerprint?: string): string =>
  `fut-${league.toLowerCase()}-wins-${fingerprint ? `${fingerprint}-` : ""}${periodKey}`;
export const futuresSelectionId = (marketId: string, team: string): string =>
  `${marketId}-${team.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;
export const futuresTitle = (league: League): string => `${league} most wins this month`;

/** Betting closes this many days before the month ends (book timezone). */
export function futuresClosesAt(periodKey: string): Date {
  return new Date(seasonBounds(periodKey).end.getTime() - FUTURES_CLOSE_DAYS_BEFORE_END * 24 * 3_600_000);
}
export const futuresEndsAt = (periodKey: string): Date => seasonBounds(periodKey).end;

/** Total return (stake included) for a winning futures bet, rounded down. */
export const futuresPayout = (stake: number, americanOdds: number): number => americanPayout(stake, americanOdds);
