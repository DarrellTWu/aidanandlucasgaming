import { REBUY_THRESHOLD, SEASON_GRANT } from "@alg/core";
import { and, eq, sql } from "drizzle-orm";
import type { Db } from "../client";
import { ledgerEntries, wallets } from "../schema";
import { NotFoundError, RebuyNotAllowedError } from "./errors";

export type Wallet = typeof wallets.$inferSelect;

export async function getOrCreateWallet(db: Db, userId: string, seasonId: string): Promise<Wallet> {
  return db.transaction(async (tx) => {
    const inserted = await tx
      .insert(wallets)
      .values({ userId, seasonId, balance: SEASON_GRANT })
      .onConflictDoNothing({ target: [wallets.userId, wallets.seasonId] })
      .returning();
    const created = inserted[0];
    if (created) {
      await tx
        .insert(ledgerEntries)
        .values({ walletId: created.id, kind: "season_grant", amount: SEASON_GRANT });
      return created;
    }
    const [existing] = await tx
      .select()
      .from(wallets)
      .where(and(eq(wallets.userId, userId), eq(wallets.seasonId, seasonId)));
    if (!existing) throw new NotFoundError("wallet");
    return existing;
  });
}

// Columns are written fully qualified: drizzle omits the table prefix in single-table selects,
// which would make `wallet_id = id` inside a subquery resolve to the inner table.
const WALLET_ID = sql.raw('"wallets"."id"');
const openStakesSql = () =>
  sql<number>`coalesce((select sum("bets"."stake") from "bets" where "bets"."wallet_id" = ${WALLET_ID} and "bets"."status" = 'open'), 0)::int`;

export async function getWalletWithOpenStakes(
  db: Db,
  userId: string,
  seasonId: string,
): Promise<(Wallet & { openStakes: number }) | null> {
  const [row] = await db
    .select({ wallet: wallets, openStakes: openStakesSql() })
    .from(wallets)
    .where(and(eq(wallets.userId, userId), eq(wallets.seasonId, seasonId)));
  return row ? { ...row.wallet, openStakes: row.openStakes } : null;
}

/**
 * Reset balance to SEASON_GRANT. Throws RebuyNotAllowedError unless
 * balance + open stakes < REBUY_THRESHOLD (computed in SQL under a row lock).
 */
export async function rebuy(db: Db, walletId: string): Promise<Wallet> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({
        balance: wallets.balance,
        eligible: sql<boolean>`(${wallets.balance} + ${openStakesSql()}) < ${REBUY_THRESHOLD}`,
        total: sql<number>`(${wallets.balance} + ${openStakesSql()})::int`,
      })
      .from(wallets)
      .where(eq(wallets.id, walletId))
      .for("update", { of: wallets });
    if (!row) throw new NotFoundError("wallet");
    if (!row.eligible) throw new RebuyNotAllowedError(row.total);

    const [updated] = await tx
      .update(wallets)
      .set({ balance: SEASON_GRANT, rebuys: sql`${wallets.rebuys} + 1` })
      .where(eq(wallets.id, walletId))
      .returning();
    await tx
      .insert(ledgerEntries)
      .values({ walletId, kind: "rebuy", amount: SEASON_GRANT - row.balance });
    return updated!;
  });
}

export async function checkLedgerIntegrity(db: Db, walletId: string): Promise<boolean> {
  const [row] = await db
    .select({
      balance: wallets.balance,
      ledgerSum: sql<number>`coalesce((select sum("ledger_entries"."amount") from "ledger_entries" where "ledger_entries"."wallet_id" = ${WALLET_ID}), 0)::int`,
    })
    .from(wallets)
    .where(eq(wallets.id, walletId));
  if (!row) throw new NotFoundError("wallet");
  return row.balance === row.ledgerSum;
}
