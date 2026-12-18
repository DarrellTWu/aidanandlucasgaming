// Cross-instance job coordination (see `jobLeases` in schema.ts).
import { and, eq, sql } from "drizzle-orm";
import type { Db } from "../client";
import { jobLeases } from "../schema";

/**
 * Try to take the named lease for `ttlMs` (database clock). Non-blocking: returns false at once if another
 * holder's lease has not expired. A single conditional upsert, so two instances racing for it cannot
 * both win (the loser's ON CONFLICT re-checks the WHERE against the winner's committed row).
 */
export async function tryAcquireJobLease(db: Db, name: string, holder: string, ttlMs: number): Promise<boolean> {
  if (!Number.isInteger(ttlMs) || ttlMs <= 0) throw new RangeError("ttlMs must be a positive integer");
  const expires = sql`now() + (${String(ttlMs)}::integer * interval '1 millisecond')`;
  const rows = await db
    .insert(jobLeases)
    .values({ name, holder, expiresAt: expires })
    .onConflictDoUpdate({
      target: jobLeases.name,
      set: { holder, expiresAt: expires },
      setWhere: sql`${jobLeases.expiresAt} is null or ${jobLeases.expiresAt} <= now()`,
    })
    .returning({ name: jobLeases.name });
  return rows.length > 0;
}

/** Release a lease this holder took. A no-op if it expired and someone else holds it now. */
export async function releaseJobLease(db: Db, name: string, holder: string): Promise<void> {
  await db
    .update(jobLeases)
    .set({ expiresAt: null })
    .where(and(eq(jobLeases.name, name), eq(jobLeases.holder, holder)));
}

/** When any instance last synced odds for this job (null if never). */
export async function getJobLastSync(db: Db, name: string): Promise<Date | null> {
  const [row] = await db.select({ at: jobLeases.lastSyncAt }).from(jobLeases).where(eq(jobLeases.name, name));
  return row?.at ?? null;
}

export async function setJobLastSync(db: Db, name: string, at: Date): Promise<void> {
  await db
    .insert(jobLeases)
    .values({ name, lastSyncAt: at })
    .onConflictDoUpdate({ target: jobLeases.name, set: { lastSyncAt: at } });
}
