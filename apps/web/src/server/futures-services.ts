// Futures sync and settlement (ADR 0008). Kept free of other service imports so `tick` can use it.
import { getBetWithLegs, schema, settleFuturesMarket, listFuturesMarkets, upsertFuturesMarkets, type Db } from "@alg/db";
import { eq } from "drizzle-orm";
import type { OddsProvider } from "@alg/odds";
import { recordSettlements, type SettledBetInfo } from "./social-services";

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
    const done = await settleFuturesMarket(db, r.marketId, r.winnerTeam, now);
    settled += done.length;
    // Feed items for notable futures results (same rules as other bets). Derived data: never blocks settlement.
    try {
      const infos: SettledBetInfo[] = [];
      for (const d of done) {
        const bet = await getBetWithLegs(db, d.betId);
        if (!bet) continue;
        infos.push({ bet, status: d.won ? "won" : "lost", payout: d.payout, futureOdds: await futureOdds(db, d.betId) });
      }
      await recordSettlements(db, infos, now);
    } catch (e) {
      console.error("[settle] futures social follow-ups failed", e);
    }
  }
  return settled;
}

async function futureOdds(db: Db, betId: string): Promise<number | undefined> {
  const [row] = await db.select({ o: schema.betFutures.americanOdds }).from(schema.betFutures).where(eq(schema.betFutures.betId, betId));
  return row?.o;
}
