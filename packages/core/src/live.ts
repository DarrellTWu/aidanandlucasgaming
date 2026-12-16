// Live (in-play) betting helpers (ADR 0008). Prices come from the odds provider at `now`; the server
// re-derives them at placement and accepts only an identical, fresh quote.
import { LIVE_MAX_QUOTE_AGE_MS } from "./tuning";
import type { MarketType } from "./types";

/** Market types offered in play. Spreads and props stay suspended once a game starts. */
export const LIVE_MARKET_TYPES: readonly MarketType[] = ["moneyline", "total"];

/** True when a quote taken at `quotedAtMs` is still fresh enough to bet on at `nowMs`. */
export function isLiveQuoteFresh(quotedAtMs: number, nowMs: number): boolean {
  return Number.isFinite(quotedAtMs) && nowMs >= quotedAtMs && nowMs - quotedAtMs <= LIVE_MAX_QUOTE_AGE_MS;
}
