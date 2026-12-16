import type { Market, SportEvent } from "@alg/core";

export interface ProviderSnapshot {
  event: SportEvent;
  markets: Market[];
}

export interface OddsProvider {
  /** events starting in [from, to), with current markets and status/scores as of `now` */
  listEvents(opts: { from: Date; to: Date; now: Date }): Promise<ProviderSnapshot[]>;
  /** current status/score for the given event ids as of `now` (for settlement) */
  getEvents(ids: string[], now: Date): Promise<SportEvent[]>;
}
