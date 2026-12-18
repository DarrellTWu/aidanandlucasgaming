import type { BetKind, BetLegInput, BetStatus, LegResult } from "@alg/core";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Db } from "../client";
import { betGroups, betLegs, bets, ledgerEntries, wallets } from "../schema";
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
  /** Placement time (the service's `now`); defaults to the database clock. Daily-limit counts use it. */
  placedAt?: Date;
  /** standard (default) | sgp | teaser. Futures use placeFutureBet. */
  kind?: Exclude<BetKind, "future">;
  /** Placed in play at a re-derived live price. */
  isLive?: boolean;
}

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** Create the wallet / credit any owed daily allowance (own idempotent transaction). Season wallets only. */
async function ensureWallet(db: Db, userId: string, seasonId: string, dayId: string, contestId: string | null): Promise<void> {
  if (!contestId) await getWalletForDay(db, userId, seasonId, dayId);
}

async function lockWallet(tx: Tx, userId: string, seasonId: string, contestId: string | null) {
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
  return wallet;
}

/** Inserts one bet (+ legs + stake ledger entry + wallet debit) inside an open transaction on a locked wallet. */
async function insertBetTx(
  tx: Tx,
  wallet: { id: string },
  input: PlaceBetInput & { groupId?: string | null },
): Promise<BetWithLegs> {
  const { userId, seasonId, stake, potentialPayout, legs } = input;
  const [bet] = await tx
    .insert(bets)
    .values({
      userId,
      walletId: wallet.id,
      seasonId,
      contestId: input.contestId ?? null,
      stake,
      potentialPayout,
      tailedFromBetId: input.tailedFromBetId ?? null,
      tailMode: input.tailedFromBetId ? (input.tailMode ?? "tail") : null,
      kind: input.kind ?? "standard",
      isLive: input.isLive ?? false,
      groupId: input.groupId ?? null,
      ...(input.placedAt ? { placedAt: input.placedAt } : {}),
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
  await tx.insert(ledgerEntries).values({ walletId: wallet.id, kind: "bet_stake", amount: -stake, betId: bet!.id });
  await tx
    .update(wallets)
    .set({ balance: sql`${wallets.balance} - ${stake}` })
    .where(eq(wallets.id, wallet.id));
  return { ...bet!, legs: legRows };
}

/** Atomically debit the stake and record the bet. Odds/event validation is the caller's job. */
export async function placeBet(db: Db, input: PlaceBetInput): Promise<BetWithLegs> {
  const { userId, seasonId, dayId, stake, legs } = input;
  const contestId = input.contestId ?? null;
  if (!Number.isInteger(stake) || stake <= 0) throw new RangeError("stake must be a positive integer");
  if (legs.length === 0) throw new RangeError("bet needs at least one leg");

  await ensureWallet(db, userId, seasonId, dayId, contestId);
  return db.transaction(async (tx) => {
    const wallet = await lockWallet(tx, userId, seasonId, contestId);
    if (wallet.balance < stake) throw new InsufficientBalanceError(wallet.balance, stake);
    return insertBetTx(tx, wallet, input);
  });
}

export interface PlaceBetGroupInput {
  userId: string;
  seasonId: string;
  dayId: string;
  contestId?: string | null;
  /** selections in the round robin (N) and legs per parlay (k) */
  selectionCount: number;
  legsPerParlay: number;
  stakePerBet: number;
  /** one entry per parlay: its legs (already priced/validated) and locked payout */
  bets: { legs: PlaceBetInput["legs"]; potentialPayout: number }[];
  /** Placement time for every parlay in the group (see PlaceBetInput.placedAt). */
  placedAt?: Date;
}

/** Atomically place every parlay of a round robin: one balance check, one group row, one transaction. */
export async function placeBetGroup(db: Db, input: PlaceBetGroupInput): Promise<{ groupId: string; bets: BetWithLegs[] }> {
  const { userId, seasonId, dayId, stakePerBet } = input;
  const contestId = input.contestId ?? null;
  if (!Number.isInteger(stakePerBet) || stakePerBet <= 0) throw new RangeError("stake must be a positive integer");
  if (input.bets.length === 0) throw new RangeError("round robin needs at least one parlay");
  const total = stakePerBet * input.bets.length;

  await ensureWallet(db, userId, seasonId, dayId, contestId);
  return db.transaction(async (tx) => {
    const wallet = await lockWallet(tx, userId, seasonId, contestId);
    if (wallet.balance < total) throw new InsufficientBalanceError(wallet.balance, total);
    const [group] = await tx
      .insert(betGroups)
      .values({
        userId,
        contestId,
        selectionCount: input.selectionCount,
        legsPerParlay: input.legsPerParlay,
        stakePerBet,
      })
      .returning();
    const placed: BetWithLegs[] = [];
    for (const b of input.bets)
      placed.push(
        await insertBetTx(tx, wallet, {
          userId,
          seasonId,
          dayId,
          contestId,
          stake: stakePerBet,
          potentialPayout: b.potentialPayout,
          legs: b.legs,
          groupId: group!.id,
          placedAt: input.placedAt,
        }),
      );
    return { groupId: group!.id, bets: placed };
  });
}

export type BetGroup = typeof betGroups.$inferSelect;
export interface BetGroupSummary {
  group: BetGroup;
  bets: BetWithLegs[];
  totalStake: number;
  /** sum of payouts of settled/closed children */
  totalPayout: number;
  openCount: number;
  /** open while any parlay is open; otherwise settled */
  status: "open" | "settled";
}

export async function getBetGroup(db: Db, groupId: string): Promise<BetGroupSummary | null> {
  const [group] = await db.select().from(betGroups).where(eq(betGroups.id, groupId)).limit(1);
  if (!group) return null;
  const rows = await db.select().from(bets).where(eq(bets.groupId, groupId)).orderBy(bets.placedAt, bets.id);
  const children = await attachLegs(db, rows);
  const openCount = children.filter((b) => b.status === "open").length;
  return {
    group,
    bets: children,
    totalStake: children.reduce((s, b) => s + b.stake, 0),
    totalPayout: children.reduce((s, b) => s + (b.payout ?? 0), 0),
    openCount,
    status: openCount > 0 ? "open" : "settled",
  };
}

export async function listBetGroupsForUser(db: Db, userId: string, limit = 20): Promise<BetGroupSummary[]> {
  const groups = await db.select().from(betGroups).where(eq(betGroups.userId, userId)).orderBy(desc(betGroups.createdAt)).limit(limit);
  const out: BetGroupSummary[] = [];
  for (const g of groups) {
    const s = await getBetGroup(db, g.id);
    if (s) out.push(s);
  }
  return out;
}

export interface CloseBetInput {
  betId: string;
  userId: string;
  /** coins paid out now (stake included); computed by the caller from the fair value */
  payout: number;
}

/**
 * Early settlement ("Close bet"): the bet becomes `closed` with `payout`, and the wallet is credited via a
 * `bet_close` ledger entry. Idempotent: returns null if the bet is not open (already settled/closed/unknown).
 */
export async function closeBet(db: Db, input: CloseBetInput): Promise<Bet | null> {
  const { betId, userId, payout } = input;
  if (!Number.isInteger(payout) || payout < 1) throw new RangeError("payout must be a positive integer");
  return db.transaction(async (tx) => {
    const [bet] = await tx
      .update(bets)
      .set({ status: "closed", payout, settledAt: new Date() })
      .where(sql`${bets.id} = ${betId} and ${bets.userId} = ${userId} and ${bets.status} = 'open'`)
      .returning();
    if (!bet) return null;
    await tx.insert(ledgerEntries).values({ walletId: bet.walletId, kind: "bet_close", amount: payout, betId });
    await tx
      .update(wallets)
      .set({ balance: sql`${wallets.balance} + ${payout}` })
      .where(eq(wallets.id, bet.walletId));
    return bet;
  });
}

export interface SettleBetInput {
  betId: string;
  legResults: { legId: string; result: LegResult }[];
  status: Exclude<BetStatus, "open" | "closed">;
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
