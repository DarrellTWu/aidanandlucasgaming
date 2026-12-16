import { SEASON_START_BANKROLL, seasonGrantedThrough } from "@alg/core";
import { and, eq, isNull, sql } from "drizzle-orm";
import type { Db } from "../client";
import { ledgerEntries, wallets } from "../schema";
import { NotFoundError } from "./errors";

export type Wallet = typeof wallets.$inferSelect;

/**
 * The only way to obtain a wallet for play. Brings the wallet up to date for `dayId`
 * (a 'YYYY-MM-DD' book-timezone day inside `seasonId`):
 *  - missing wallet: created holding what every player has been granted so far
 *    (start bankroll + allowance for each elapsed day), so mid-season joiners are level;
 *  - existing wallet whose lastTopUpDay !== dayId: credits the allowance owed since
 *    last time (missed days accrue) as a single 'daily_topup' ledger entry.
 * Idempotent and concurrency-safe (the wallet row is locked while crediting).
 * Season wallets only (contestId is null); contest wallets are created by joinContest.
 */
export async function getWalletForDay(
  db: Db,
  userId: string,
  seasonId: string,
  dayId: string,
): Promise<Wallet> {
  const target = seasonGrantedThrough(seasonId, dayId); // validates dayId belongs to seasonId
  return db.transaction(async (tx) => {
    const inserted = await tx
      .insert(wallets)
      .values({ userId, seasonId, balance: target, granted: target, lastTopUpDay: dayId })
      .onConflictDoNothing({ target: [wallets.userId, wallets.seasonId], where: isNull(wallets.contestId) })
      .returning();
    const created = inserted[0];
    if (created) {
      await tx
        .insert(ledgerEntries)
        .values({ walletId: created.id, kind: "season_grant", amount: SEASON_START_BANKROLL });
      if (target > SEASON_START_BANKROLL)
        await tx
          .insert(ledgerEntries)
          .values({ walletId: created.id, kind: "daily_topup", amount: target - SEASON_START_BANKROLL });
      return created;
    }

    const [existing] = await tx
      .select()
      .from(wallets)
      .where(and(eq(wallets.userId, userId), eq(wallets.seasonId, seasonId), isNull(wallets.contestId)))
      .for("update");
    if (!existing) throw new NotFoundError("wallet");
    if (existing.lastTopUpDay === dayId) return existing;

    const amount = Math.max(0, target - existing.granted);
    if (amount > 0)
      await tx.insert(ledgerEntries).values({ walletId: existing.id, kind: "daily_topup", amount });
    const [updated] = await tx
      .update(wallets)
      .set({
        balance: sql`${wallets.balance} + ${amount}`,
        granted: sql`${wallets.granted} + ${amount}`,
        lastTopUpDay: dayId,
      })
      .where(eq(wallets.id, existing.id))
      .returning();
    return updated!;
  });
}

// Columns are written fully qualified: drizzle omits the table prefix in single-table selects,
// which would make `wallet_id = id` inside a subquery resolve to the inner table.
const WALLET_ID = sql.raw('"wallets"."id"');
const openStakesSql = () =>
  sql<number>`coalesce((select sum("bets"."stake") from "bets" where "bets"."wallet_id" = ${WALLET_ID} and "bets"."status" = 'open'), 0)::float8`;

export async function getWalletWithOpenStakes(
  db: Db,
  userId: string,
  seasonId: string,
): Promise<(Wallet & { openStakes: number }) | null> {
  const [row] = await db
    .select({ wallet: wallets, openStakes: openStakesSql() })
    .from(wallets)
    .where(and(eq(wallets.userId, userId), eq(wallets.seasonId, seasonId), isNull(wallets.contestId)));
  return row ? { ...row.wallet, openStakes: row.openStakes } : null;
}

export async function checkLedgerIntegrity(db: Db, walletId: string): Promise<boolean> {
  const [row] = await db
    .select({
      balance: wallets.balance,
      ledgerSum: sql<number>`coalesce((select sum("ledger_entries"."amount") from "ledger_entries" where "ledger_entries"."wallet_id" = ${WALLET_ID}), 0)::float8`,
    })
    .from(wallets)
    .where(eq(wallets.id, walletId));
  if (!row) throw new NotFoundError("wallet");
  return row.balance === row.ledgerSum;
}
