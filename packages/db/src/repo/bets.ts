import type { BetLegInput, BetStatus, LegResult } from "@alg/core";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Db } from "../client";
import { betLegs, bets, ledgerEntries, wallets } from "../schema";
import { InsufficientBalanceError, NotFoundError } from "./errors";
import { getWalletForDay } from "./wallets";

export type Bet = typeof bets.$inferSelect;
export type BetLeg = typeof betLegs.$inferSelect;
export type BetWithLegs = Bet & { legs: BetLeg[] };

export interface PlaceBetInput {
  userId: string;
  seasonId: string;
  /** Current book-timezone day, 'YYYY-MM-DD' (dayIdFor(now)); drives the daily allowance. */
  dayId: string;
  stake: number;
  potentialPayout: number;
  legs: (BetLegInput & { impliedProbNoVig: number })[];
  /** Place from this contest's wallet instead of the season wallet (caller validated eligibility). */
  contestId?: string | null;
  /** This bet copies (tail) or bets against (fade) another bet; the caller verified the legs match. */
  tailedFromBetId?: string | null;
  tailMode?: "tail" | "fade" | null;
}

/** Atomically debit the stake and record the bet. Odds/event validation is the caller's job. */
export async function placeBet(db: Db, input: PlaceBetInput): Promise<BetWithLegs> {
  const { userId, seasonId, dayId, stake, potentialPayout, legs } = input;
  const contestId = input.contestId ?? null;
  if (!Number.isInteger(stake) || stake <= 0) throw new RangeError("stake must be a positive integer");
  if (legs.length === 0) throw new RangeError("bet needs at least one leg");

  // Create the wallet / credit any owed daily allowance (own idempotent transaction), then lock it for the bet.
  if (!contestId) await getWalletForDay(db, userId, seasonId, dayId);

  return db.transaction(async (tx) => {
    const [wallet] = await tx
      .select()
      .from(wallets)
      .where(
        contestId
          ? and(eq(wallets.userId, userId), eq(wallets.contestId, contestId))
          : and(eq(wallets.userId, userId), eq(wallets.seasonId, seasonId), isNull(wallets.contestId)),
      )
      .for("update");
    if (!wallet) throw new NotFoundError("wallet");
    if (wallet.balance < stake) throw new InsufficientBalanceError(wallet.balance, stake);

    const [bet] = await tx
      .insert(bets)
      .values({
        userId,
        walletId: wallet.id,
        seasonId,
        contestId,
        stake,
        potentialPayout,
        tailedFromBetId: input.tailedFromBetId ?? null,
        tailMode: input.tailedFromBetId ? (input.tailMode ?? "tail") : null,
      })
      .returning();
    const legRows = await tx
      .insert(betLegs)
      .values(
        legs.map((l) => ({
          betId: bet!.id,
          selectionId: l.selectionId,
          eventId: l.eventId,
          marketType: l.marketType,
          side: l.side,
          americanOdds: l.americanOdds,
          line: l.line,
          propType: l.propType ?? null,
          playerName: l.playerName ?? null,
          impliedProbNoVig: l.impliedProbNoVig,
        })),
      )
      .returning();
    await tx
      .insert(ledgerEntries)
      .values({ walletId: wallet.id, kind: "bet_stake", amount: -stake, betId: bet!.id });
    await tx
      .update(wallets)
      .set({ balance: sql`${wallets.balance} - ${stake}` })
      .where(eq(wallets.id, wallet.id));
    return { ...bet!, legs: legRows };
  });
}

export interface SettleBetInput {
  betId: string;
  legResults: { legId: string; result: LegResult }[];
  status: Exclude<BetStatus, "open">;
  payout: number;
}

/** Idempotent: returns false if the bet was not open (already settled / unknown). */
export async function settleBet(db: Db, input: SettleBetInput): Promise<boolean> {
  const { betId, legResults, status, payout } = input;
  return db.transaction(async (tx) => {
    const [bet] = await tx
      .update(bets)
      .set({ status, payout, settledAt: new Date() })
      .where(sql`${bets.id} = ${betId} and ${bets.status} = 'open'`)
      .returning();
    if (!bet) return false;

    for (const { legId, result } of legResults) {
      await tx
        .update(betLegs)
        .set({ result })
        .where(sql`${betLegs.id} = ${legId} and ${betLegs.betId} = ${betId}`);
    }
    if (payout > 0) {
      await tx.insert(ledgerEntries).values({
        walletId: bet.walletId,
        kind: status === "won" ? "bet_payout" : "bet_refund",
        amount: payout,
        betId,
      });
      await tx
        .update(wallets)
        .set({ balance: sql`${wallets.balance} + ${payout}` })
        .where(eq(wallets.id, bet.walletId));
    }
    return true;
  });
}

export async function attachLegs(db: Db, rows: Bet[]): Promise<BetWithLegs[]> {
  if (rows.length === 0) return [];
  const legs = await db
    .select()
    .from(betLegs)
    .where(inArray(betLegs.betId, rows.map((b) => b.id)));
  return rows.map((b) => ({ ...b, legs: legs.filter((l) => l.betId === b.id) }));
}

/** Season bets only: contest bets are listed with their contest (listContestBets). */
export async function listBetsForUser(db: Db, userId: string, seasonId: string): Promise<BetWithLegs[]> {
  const rows = await db
    .select()
    .from(bets)
    .where(and(eq(bets.userId, userId), eq(bets.seasonId, seasonId), isNull(bets.contestId)))
    .orderBy(desc(bets.placedAt));
  return attachLegs(db, rows);
}

/** All open bets with legs, for the settler. */
export async function listOpenBetsWithLegs(db: Db): Promise<BetWithLegs[]> {
  const rows = await db.select().from(bets).where(eq(bets.status, "open"));
  return attachLegs(db, rows);
}

/** Open bets that have at least one leg on one of the given events (with all their legs). */
export async function listOpenBetsForEvents(db: Db, eventIds: string[]): Promise<BetWithLegs[]> {
  if (eventIds.length === 0) return [];
  const rows = await db
    .select()
    .from(bets)
    .where(
      sql`${bets.status} = 'open' and ${bets.id} in (select ${betLegs.betId} from ${betLegs} where ${inArray(betLegs.eventId, eventIds)})`,
    );
  return attachLegs(db, rows);
}

export async function getBetWithLegs(db: Db, betId: string): Promise<BetWithLegs | null> {
  const rows = await db.select().from(bets).where(eq(bets.id, betId)).limit(1);
  return (await attachLegs(db, rows))[0] ?? null;
}

/** Most recently settled bets (anything not open), newest first. */
export async function listSettledBetsForUser(db: Db, userId: string, limit: number): Promise<BetWithLegs[]> {
  const rows = await db
    .select()
    .from(bets)
    .where(sql`${bets.userId} = ${userId} and ${bets.status} <> 'open' and ${bets.contestId} is null`)
    .orderBy(sql`${bets.settledAt} desc nulls last`, desc(bets.placedAt))
    .limit(limit);
  return attachLegs(db, rows);
}

/** All-time settled season record (void bets and contest bets are not counted). */
export async function getBetRecord(db: Db, userId: string): Promise<{ won: number; lost: number; push: number }> {
  const [r] = await db
    .select({
      won: sql<number>`(count(*) filter (where ${bets.status} = 'won'))::int`,
      lost: sql<number>`(count(*) filter (where ${bets.status} = 'lost'))::int`,
      push: sql<number>`(count(*) filter (where ${bets.status} = 'push'))::int`,
    })
    .from(bets)
    .where(and(eq(bets.userId, userId), isNull(bets.contestId)));
  return { won: r?.won ?? 0, lost: r?.lost ?? 0, push: r?.push ?? 0 };
}
