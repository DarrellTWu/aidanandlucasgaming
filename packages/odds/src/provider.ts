import type { FuturesMarketSnapshot, FuturesResult, Market, MarketType, PropType, SelectionSide, SportEvent } from "@alg/core";

export interface ProviderSnapshot {
  event: SportEvent;
  markets: Market[];
}

/** What a bet leg is, enough to price its current chance of winning. */
export interface LegProbabilityQuery {
  eventId: string;
  selectionId: string;
  marketType: MarketType;
  side: SelectionSide;
  line: number | null;
  propType?: PropType | null;
  playerName?: string | null;
}

export interface OddsProvider {
  /** events starting in [from, to), with current markets and status/scores as of `now` */
  listEvents(opts: { from: Date; to: Date; now: Date }): Promise<ProviderSnapshot[]>;
  /** current status/score for the given event ids as of `now` (for settlement) */
  getEvents(ids: string[], now: Date): Promise<SportEvent[]>;
  /**
   * Event + markets exactly as `listEvents` would give them, for specific ids, as of `now`.
   * Live events carry `event.live` and live-priced moneyline/total markets. Unknown ids are skipped.
   */
  getSnapshots(ids: string[], now: Date): Promise<ProviderSnapshot[]>;
  /**
   * Fair (no-vig) probability that a leg wins as of `now`, honouring the leg's own line; null when the
   * event is over/cancelled or the leg cannot be priced (for example a player prop in play).
   */
  legFairProbability(leg: LegProbabilityQuery, now: Date): Promise<number | null>;
  /** Futures markets for the current and next book month, priced as of `now`. */
  listFutures(now: Date): Promise<FuturesMarketSnapshot[]>;
  /** Outcome of futures markets (by id) as of `now`. */
  getFuturesResults(marketIds: string[], now: Date): Promise<FuturesResult[]>;
}


