// Futures sync and settlement (ADR 0008). Kept free of other service imports so `tick` can use it.
import { settleFuturesMarket, listFuturesMarkets, upsertFuturesMarkets, type Db } from "@alg/db";
import type { OddsProvider } from "@alg/odds";

/** Pull the current and next month's "most wins" markets and prices from the provider. Returns markets synced. */
export async function syncFutures(db: Db, provider: OddsProvider, now: Date): Promise<number> {
  const snaps = await provider.listFutures(now);
  await upsertFuturesMarkets(db, snaps, now);
  return snaps.length;
}

/**
 * Settles every futures market whose month is over and fully played. Idempotent. Returns bets settled.
 * A market's month results come from the simulated games themselves (most wins, tie-break point differential).
 */
export async function settleFutures(db: Db, provider: OddsProvider, now: Date): Promise<number> {
  const pending = (await listFuturesMarkets(db, { statuses: ["open", "closed"] })).filter((m) => m.endsAt.getTime() <= now.getTime());
  if (pending.length === 0) return 0;
  const results = await provider.getFuturesResults(pending.map((m) => m.id), now);
  let settled = 0;
  for (const r of results) {
    if (!r.complete || !r.winnerTeam) continue;
    settled += (await settleFuturesMarket(db, r.marketId, r.winnerTeam, now)).length;
  }
  return settled;
}
