// Futures markets and bets (ADR 0008). A futures bet is an ordinary `bets` row (kind 'future', no legs)
// plus one `bet_futures` row naming the pick.
import { futuresClosesAt, futuresEndsAt, type FuturesMarketSnapshot } from "@alg/core";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Db } from "../client";
import { betFutures, bets, futuresMarkets, futuresSelections, ledgerEntries, wallets } from "../schema";
import { InsufficientBalanceError, NotFoundError } from "./errors";
import { getWalletForDay } from "./wallets";
import type { Bet } from "./bets";

export type FuturesMarketRow = typeof futuresMarkets.$inferSelect;
export type FuturesSelectionRow = typeof futuresSelections.$inferSelect;
export type FuturesMarketWithSelections = FuturesMarketRow & { selections: FuturesSelectionRow[] };

/** Insert/refresh markets and their prices. Settled markets are left alone; prices of closed ones are frozen. */
export async function upsertFuturesMarkets(db: Db, snaps: FuturesMarketSnapshot[], now: Date): Promise<void> {
  await db.transaction(async (tx) => {
    for (const m of snaps) {
      const [existing] = await tx.select().from(futuresMarkets).where(eq(futuresMarkets.id, m.id));
      if (existing && existing.status === "settled") continue;
      if (!existing) {
        const inserted = await tx.insert(futuresMarkets).values({
          id: m.id,
          league: m.league,
          periodKey: m.periodKey,
          title: m.title,
          closesAt: futuresClosesAt(m.periodKey),
          endsAt: futuresEndsAt(m.periodKey),
        })
          .onConflictDoNothing() // another instance's first sync may insert it concurrently
          .returning({ id: futuresMarkets.id });
        // Nothing inserted and nothing stored under this id: another market holds this league and month (one not yet
        // settled or voided, e.g. from a retired odds seed). Skip it until that one is voided.
        if (inserted.length === 0) {
          const [mine] = await tx.select({ id: futuresMarkets.id }).from(futuresMarkets).where(eq(futuresMarkets.id, m.id));
          if (!mine) continue;
        }
      }
      // Betting closes at closesAt; the stored prices stop moving then so no bet can use a later price.
      const frozen = now.getTime() >= futuresClosesAt(m.periodKey).getTime();
      if (frozen && existing && existing.status === "open") await tx.update(futuresMarkets).set({ status: "closed" }).where(eq(futuresMarkets.id, m.id));
      if (frozen && existing) continue;
      for (const s of m.selections)
        await tx
          .insert(futuresSelections)
          .values({ id: s.id, marketId: m.id, team: s.team, americanOdds: s.americanOdds, updatedAt: now })
          .onConflictDoUpdate({ target: futuresSelections.id, set: { americanOdds: s.americanOdds, updatedAt: now } });
    }
  });
}

export async function listFuturesMarkets(db: Db, opts: { statuses?: FuturesMarketRow["status"][] } = {}): Promise<FuturesMarketWithSelections[]> {
  const rows = opts.statuses
    ? await db.select().from(futuresMarkets).where(inArray(futuresMarkets.status, opts.statuses)).orderBy(futuresMarkets.periodKey, futuresMarkets.league)
    : await db.select().from(futuresMarkets).orderBy(futuresMarkets.periodKey, futuresMarkets.league);
  if (rows.length === 0) return [];
  const sels = await db.select().from(futuresSelections).where(inArray(futuresSelections.marketId, rows.map((r) => r.id)));
  return rows.map((m) => ({ ...m, selections: sels.filter((s) => s.marketId === m.id).sort((a, b) => a.americanOdds - b.americanOdds || a.team.localeCompare(b.team)) }));
}

export async function getFuturesSelection(db: Db, selectionId: string): Promise<{ selection: FuturesSelectionRow; market: FuturesMarketRow } | null> {
  const [row] = await db
    .select({ selection: futuresSelections, market: futuresMarkets })
    .from(futuresSelections)
    .innerJoin(futuresMarkets, eq(futuresSelections.marketId, futuresMarkets.id))
    .where(eq(futuresSelections.id, selectionId));
  return row ?? null;
}

export interface PlaceFutureInput {
  userId: string;
  seasonId: string;
  dayId: string;
  selectionId: string;
  stake: number;
  potentialPayout: number;
  /** Placement time (the service's `now`); defaults to the database clock. */
  placedAt?: Date;
}

/** Debit the stake and record a futures bet (season wallet). Price/market validation is the caller's job. */
export async function placeFutureBet(db: Db, input: PlaceFutureInput): Promise<Bet> {
  const { userId, seasonId, dayId, stake, potentialPayout } = input;
  if (!Number.isInteger(stake) || stake <= 0) throw new RangeError("stake must be a positive integer");
  await getWalletForDay(db, userId, seasonId, dayId);
  return db.transaction(async (tx) => {
    const [wallet] = await tx
      .select()
      .from(wallets)
      .where(and(eq(wallets.userId, userId), eq(wallets.seasonId, seasonId), isNull(wallets.contestId)))
      .for("update");
    if (!wallet) throw new NotFoundError("wallet");
    if (wallet.balance < stake) throw new InsufficientBalanceError(wallet.balance, stake);
    const [sel] = await tx
      .select({ selection: futuresSelections, market: futuresMarkets })
      .from(futuresSelections)
      .innerJoin(futuresMarkets, eq(futuresSelections.marketId, futuresMarkets.id))
      .where(eq(futuresSelections.id, input.selectionId));
    if (!sel) throw new NotFoundError("futures selection");
    const [bet] = await tx
      .insert(bets)
      .values({ userId, walletId: wallet.id, seasonId, contestId: null, stake, potentialPayout, kind: "future", ...(input.placedAt ? { placedAt: input.placedAt } : {}) })
      .returning();
    await tx.insert(betFutures).values({
      betId: bet!.id,
      marketId: sel.market.id,
      selectionId: sel.selection.id,
      team: sel.selection.team,
      americanOdds: sel.selection.americanOdds,
    });
    await tx.insert(ledgerEntries).values({ walletId: wallet.id, kind: "bet_stake", amount: -stake, betId: bet!.id });
    await tx.update(wallets).set({ balance: sql`${wallets.balance} - ${stake}` }).where(eq(wallets.id, wallet.id));
    return bet!;
  });
}

/**
 * Settle a futures market: mark it settled with the winning team and pay/lose every open bet on it.
 * Idempotent (a settled market does nothing). Returns the bets settled.
 */
export async function settleFuturesMarket(db: Db, marketId: string, winnerTeam: string, now: Date): Promise<{ betId: string; userId: string; won: boolean; payout: number }[]> {
  return db.transaction(async (tx) => {
    const [market] = await tx
      .update(futuresMarkets)
      .set({ status: "settled", settledAt: now })
      .where(sql`${futuresMarkets.id} = ${marketId} and ${futuresMarkets.status} <> 'settled'`)
      .returning();
    if (!market) return [];
    const [winner] = await tx
      .select()
      .from(futuresSelections)
      .where(and(eq(futuresSelections.marketId, marketId), eq(futuresSelections.team, winnerTeam)));
    await tx.update(futuresMarkets).set({ winnerSelectionId: winner?.id ?? null }).where(eq(futuresMarkets.id, marketId));
    const open = await tx
      .select({ bet: bets, pick: betFutures })
      .from(betFutures)
      .innerJoin(bets, eq(betFutures.betId, bets.id))
      .where(and(eq(betFutures.marketId, marketId), eq(bets.status, "open")));
    const out: { betId: string; userId: string; won: boolean; payout: number }[] = [];
    for (const { bet, pick } of open) {
      const won = pick.team === winnerTeam;
      const payout = won ? bet.potentialPayout : 0;
      // Conditional on 'open' so a bet that changed state since the read above is never paid twice.
      const [updated] = await tx
        .update(bets)
        .set({ status: won ? "won" : "lost", payout, settledAt: now })
        .where(and(eq(bets.id, bet.id), eq(bets.status, "open")))
        .returning({ id: bets.id });
      if (!updated) continue;
      await tx.update(betFutures).set({ result: won ? "won" : "lost" }).where(eq(betFutures.betId, bet.id));
      if (payout > 0) {
        await tx.insert(ledgerEntries).values({ walletId: bet.walletId, kind: "bet_payout", amount: payout, betId: bet.id });
        await tx.update(wallets).set({ balance: sql`${wallets.balance} + ${payout}` }).where(eq(wallets.id, bet.walletId));
      }
      out.push({ betId: bet.id, userId: bet.userId, won, payout });
    }
    return out;
  });
}

/**
 * Void a futures market that can no longer be settled (issued under a retired odds seed): the market is closed out
 * as settled with no winner and every open bet on it is voided with its stake refunded through the ledger.
 * Idempotent (a settled market does nothing). Returns the bets voided.
 */
export async function voidFuturesMarket(db: Db, marketId: string, now: Date): Promise<{ betId: string; userId: string; refund: number }[]> {
  return db.transaction(async (tx) => {
    const [market] = await tx
      .update(futuresMarkets)
      .set({ status: "settled", settledAt: now, winnerSelectionId: null })
      .where(sql`${futuresMarkets.id} = ${marketId} and ${futuresMarkets.status} <> 'settled'`)
      .returning();
    if (!market) return [];
    const open = await tx
      .select({ bet: bets })
      .from(betFutures)
      .innerJoin(bets, eq(betFutures.betId, bets.id))
      .where(and(eq(betFutures.marketId, marketId), eq(bets.status, "open")));
    const out: { betId: string; userId: string; refund: number }[] = [];
    for (const { bet } of open) {
      const [updated] = await tx
        .update(bets)
        .set({ status: "void", payout: bet.stake, settledAt: now })
        .where(and(eq(bets.id, bet.id), eq(bets.status, "open")))
        .returning({ id: bets.id });
      if (!updated) continue;
      await tx.update(betFutures).set({ result: "void" }).where(eq(betFutures.betId, bet.id));
      await tx.insert(ledgerEntries).values({ walletId: bet.walletId, kind: "bet_refund", amount: bet.stake, betId: bet.id });
      await tx.update(wallets).set({ balance: sql`${wallets.balance} + ${bet.stake}` }).where(eq(wallets.id, bet.walletId));
      out.push({ betId: bet.id, userId: bet.userId, refund: bet.stake });
    }
    return out;
  });
}

export type FutureBetRow = { bet: Bet; pick: typeof betFutures.$inferSelect; market: FuturesMarketRow };

export async function listFutureBetsForUser(db: Db, userId: string): Promise<FutureBetRow[]> {
  return db
    .select({ bet: bets, pick: betFutures, market: futuresMarkets })
    .from(betFutures)
    .innerJoin(bets, eq(betFutures.betId, bets.id))
    .innerJoin(futuresMarkets, eq(betFutures.marketId, futuresMarkets.id))
    .where(eq(bets.userId, userId))
    .orderBy(sql`${bets.placedAt} desc`);
}
