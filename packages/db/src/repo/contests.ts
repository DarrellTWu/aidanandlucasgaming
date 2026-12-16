// Contests engine (ADR 0005): duels and tournaments. Each entrant gets a wallet with contestId set;
// season queries elsewhere exclude those wallets and the bets placed from them.
import {
  CONTEST_BANKROLL,
  CONTEST_NAME_MAX,
  ELO_START,
  MAX_ACTIVE_GROUP_TOURNAMENTS_PER_USER,
  MAX_PENDING_DUELS_PER_USER,
  duelOutcome,
  eloUpdate,
  isEventEligible,
  nextContestStatus,
  rankContestEntries,
  seasonIdFor,
  type ContestKind,
  type ContestStanding,
  type ContestStatus,
  type League,
} from "@alg/core";
import { and, asc, desc, eq, gt, inArray, isNull, lte, ne, sql } from "drizzle-orm";
import type { Db } from "../client";
import { betLegs, bets, contestEntries, contests, duelRatings, events, groupMembers, ledgerEntries, user, wallets } from "../schema";
import { type BetWithLegs } from "./bets";
import { NotFoundError } from "./errors";
import { assertNotOnBreak } from "./health";

export type Contest = typeof contests.$inferSelect;
export type ContestEntry = typeof contestEntries.$inferSelect;
export type DuelRating = { userId: string; rating: number; wins: number; losses: number; draws: number };


export type ContestErrorCode = "not_found" | "invalid" | "forbidden" | "closed" | "full" | "limit";

export class ContestError extends Error {
  constructor(
    public readonly code: ContestErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "ContestError";
  }
}

export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type Q = Tx | Db;

const rowsOf = <T>(res: unknown): T[] => (Array.isArray(res) ? res : (res as { rows: T[] }).rows) as T[];

// ---------------------------------------------------------------------------
// Create / enter
// ---------------------------------------------------------------------------

export interface CreateContestInput {
  kind: ContestKind;
  name: string;
  createdBy: string | null;
  groupId?: string | null;
  visibility: "public" | "group" | "invite";
  leagues?: League[] | null;
  bankroll?: number;
  startsAt: Date;
  endsAt: Date;
  maxEntrants?: number | null;
  systemKey?: string | null;
  invitedUserId?: string | null;
  status?: ContestStatus;
  /** Set for bracket matches / league matchups (ADR 0009). */
  bracketId?: string | null;
  leagueId?: string | null;
  now?: Date;
}

function validateWindow(name: string, startsAt: Date, endsAt: Date, bankroll: number) {
  if (name.length < 1 || name.length > CONTEST_NAME_MAX) throw new ContestError("invalid", `Name must be 1-${CONTEST_NAME_MAX} characters.`);
  if (!(endsAt.getTime() > startsAt.getTime())) throw new ContestError("invalid", "That window has already ended.");
  if (!Number.isInteger(bankroll) || bankroll <= 0) throw new ContestError("invalid", "Bankroll must be a positive whole number.");
}

async function insertContest(tx: Q, input: CreateContestInput): Promise<Contest> {
  const name = input.name.trim();
  const bankroll = input.bankroll ?? CONTEST_BANKROLL;
  validateWindow(name, input.startsAt, input.endsAt, bankroll);
  const now = input.now ?? new Date();
  const status: ContestStatus = input.status ?? (input.startsAt.getTime() > now.getTime() ? "open" : "live");
  const [c] = await tx
    .insert(contests)
    .values({
      kind: input.kind,
      name,
      createdBy: input.createdBy,
      groupId: input.groupId ?? null,
      visibility: input.visibility,
      leagues: input.leagues && input.leagues.length > 0 ? input.leagues : null,
      bankroll,
      startsAt: input.startsAt,
      endsAt: input.endsAt,
      maxEntrants: input.maxEntrants ?? null,
      status,
      systemKey: input.systemKey ?? null,
      invitedUserId: input.invitedUserId ?? null,
      bracketId: input.bracketId ?? null,
      leagueId: input.leagueId ?? null,
    })
    .returning();
  return c!;
}

export interface LinkedDuelInput {
  name: string;
  /** Exactly one of these is set. */
  bracketId?: string | null;
  leagueId?: string | null;
  groupId: string | null;
  leagues: League[] | null;
  startsAt: Date;
  endsAt: Date;
  userAId: string;
  userBId: string;
  now: Date;
}

/**
 * A bracket match or league matchup: an ordinary duel contest with both players already entered, so
 * no acceptance step. `open` before its window, `live` once it has begun. Runs inside the caller's
 * transaction (ADR 0009).
 */
export async function createLinkedDuel(tx: Tx, input: LinkedDuelInput): Promise<Contest> {
  const c = await insertContest(tx, {
    kind: "duel",
    name: input.name,
    createdBy: null,
    groupId: input.groupId,
    visibility: input.groupId ? "group" : "invite",
    leagues: input.leagues,
    startsAt: input.startsAt,
    endsAt: input.endsAt,
    maxEntrants: 2,
    bracketId: input.bracketId ?? null,
    leagueId: input.leagueId ?? null,
    now: input.now,
  });
  await enter(tx, c, input.userAId);
  await enter(tx, c, input.userBId);
  return c;
}

/**
 * Creates a contest. With a `systemKey` it is idempotent: an existing contest with that key is
 * returned untouched. A group tournament requires the creator to be a member and is capped per user.
 */
export async function createContest(db: Db, input: CreateContestInput): Promise<Contest> {
  if (input.systemKey) {
    const [existing] = await db.select().from(contests).where(eq(contests.systemKey, input.systemKey)).limit(1);
    if (existing) return existing;
  }
  try {
    return await db.transaction(async (tx) => {
      if (input.groupId && input.createdBy) {
        const [m] = await tx
          .select({ n: sql<number>`1` })
          .from(groupMembers)
          .where(and(eq(groupMembers.groupId, input.groupId), eq(groupMembers.userId, input.createdBy)));
        if (!m) throw new ContestError("forbidden", "Only group members can create a group tournament.");
      }
      if (input.kind === "tournament" && input.createdBy) {
        await tx.execute(sql`select 1 from "user" where id = ${input.createdBy} for update`);
        const [r] = await tx
          .select({ n: sql<number>`count(*)::int` })
          .from(contests)
          .where(
            and(
              eq(contests.createdBy, input.createdBy),
              eq(contests.kind, "tournament"),
              inArray(contests.status, ["open", "live"]),
            ),
          );
        if ((r?.n ?? 0) >= MAX_ACTIVE_GROUP_TOURNAMENTS_PER_USER) {
          throw new ContestError("limit", `You can run at most ${MAX_ACTIVE_GROUP_TOURNAMENTS_PER_USER} tournaments at once.`);
        }
      }
      return insertContest(tx, input);
    });
  } catch (e) {
    // Lost a race on the system key: the other writer's row is the answer.
    if (input.systemKey && /system_key/i.test(String((e as Error)?.message) + String((e as { cause?: Error })?.cause?.message))) {
      const [existing] = await db.select().from(contests).where(eq(contests.systemKey, input.systemKey)).limit(1);
      if (existing) return existing;
    }
    throw e;
  }
}

/** Creates the entrant's contest wallet (bankroll, 'contest_grant' ledger entry) and entry row. */
async function enter(tx: Tx, c: Contest, userId: string): Promise<ContestEntry> {
  const [wallet] = await tx
    .insert(wallets)
    .values({
      userId,
      seasonId: seasonIdFor(c.startsAt),
      contestId: c.id,
      balance: c.bankroll,
      granted: c.bankroll,
      lastTopUpDay: null,
    })
    .returning();
  await tx.insert(ledgerEntries).values({ walletId: wallet!.id, kind: "contest_grant", amount: c.bankroll });
  const [entry] = await tx.insert(contestEntries).values({ contestId: c.id, userId, walletId: wallet!.id }).returning();
  return entry!;
}

async function lockContest(tx: Tx, contestId: string): Promise<Contest> {
  const [c] = await tx.select().from(contests).where(eq(contests.id, contestId)).for("update");
  if (!c) throw new NotFoundError("contest");
  return c;
}

async function getEntry(tx: Q, contestId: string, userId: string): Promise<ContestEntry | null> {
  const [e] = await tx
    .select()
    .from(contestEntries)
    .where(and(eq(contestEntries.contestId, contestId), eq(contestEntries.userId, userId)));
  return e ?? null;
}

async function entrantCount(tx: Q, contestId: string): Promise<number> {
  const [r] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(contestEntries)
    .where(eq(contestEntries.contestId, contestId));
  return r?.n ?? 0;
}

/** True once any eligible game of the contest has started (tournament entry then closes). */
async function eligibleEventStarted(tx: Q, c: Contest, now: Date): Promise<boolean> {
  const rows = await tx
    .select({ league: events.league, startsAt: events.startsAt })
    .from(events)
    .where(and(sql`${events.startsAt} >= ${c.startsAt.toISOString()}::timestamptz`, lte(events.startsAt, now)));
  return rows.some((e) => isEventEligible(c, e));
}

/**
 * Joins a tournament. Idempotent. Tournaments accept entries while open, and also after startsAt
 * until the first eligible game starts. Group tournaments need group membership. Duels are entered
 * through createDuel / acceptDuel only.
 */
export async function joinContest(db: Db, contestId: string, userId: string, now: Date): Promise<ContestEntry> {
  return db.transaction(async (tx) => {
    const c = await lockContest(tx, contestId);
    const existing = await getEntry(tx, c.id, userId);
    if (existing) return existing;
    await assertNotOnBreak(tx, userId, now); // self-set break (ADR 0010)
    if (c.kind !== "tournament") throw new ContestError("forbidden", "Duels are joined by accepting a challenge.");
    if ((c.status !== "open" && c.status !== "live") || now.getTime() >= c.endsAt.getTime()) {
      throw new ContestError("closed", "Entry for this contest is closed.");
    }
    if (c.visibility === "invite") throw new ContestError("forbidden", "This contest is invite-only.");
    if (c.visibility === "group") {
      const [m] = c.groupId
        ? await tx
            .select({ n: sql<number>`1` })
            .from(groupMembers)
            .where(and(eq(groupMembers.groupId, c.groupId), eq(groupMembers.userId, userId)))
        : [];
      if (!m) throw new ContestError("forbidden", "Only members of the group can enter.");
    }
    if (now.getTime() >= c.startsAt.getTime() && (await eligibleEventStarted(tx, c, now))) {
      throw new ContestError("closed", "Entry closed when the first eligible game started.");
    }
    if (c.maxEntrants !== null && (await entrantCount(tx, c.id)) >= c.maxEntrants) {
      throw new ContestError("full", "This contest is full.");
    }
    return enter(tx, c, userId);
  });
}

// ---------------------------------------------------------------------------
// Duels
// ---------------------------------------------------------------------------

export interface CreateDuelInput {
  challengerId: string;
  /** null = open challenge anyone can accept */
  opponentId: string | null;
  name: string;
  startsAt: Date;
  endsAt: Date;
  leagues?: League[] | null;
  now: Date;
}

/** Creates a pending duel (status 'pending') and enters the challenger. */
export async function createDuel(db: Db, input: CreateDuelInput): Promise<Contest> {
  if (input.opponentId === input.challengerId) throw new ContestError("invalid", "You can't challenge yourself.");
  if (input.startsAt.getTime() <= input.now.getTime()) throw new ContestError("invalid", "A duel must start in the future.");
  return db.transaction(async (tx) => {
    await tx.execute(sql`select 1 from "user" where id = ${input.challengerId} for update`);
    await assertNotOnBreak(tx, input.challengerId, input.now); // self-set break (ADR 0010)
    if (input.opponentId) {
      const [o] = await tx.select({ id: user.id }).from(user).where(eq(user.id, input.opponentId));
      if (!o) throw new ContestError("not_found", "No player with that display name.");
    }
    const [pending] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(contests)
      .where(
        and(
          eq(contests.kind, "duel"),
          eq(contests.createdBy, input.challengerId),
          eq(contests.status, "pending"),
          gt(contests.startsAt, input.now),
        ),
      );
    if ((pending?.n ?? 0) >= MAX_PENDING_DUELS_PER_USER) {
      throw new ContestError("limit", `You can have at most ${MAX_PENDING_DUELS_PER_USER} unanswered challenges.`);
    }
    const c = await insertContest(tx, {
      kind: "duel",
      name: input.name,
      createdBy: input.challengerId,
      visibility: input.opponentId ? "invite" : "public",
      leagues: input.leagues,
      startsAt: input.startsAt,
      endsAt: input.endsAt,
      maxEntrants: 2,
      invitedUserId: input.opponentId,
      status: "pending",
      now: input.now,
    });
    await enter(tx, c, input.challengerId);
    return c;
  });
}

/** Accepts a pending duel: the invited player (or anyone, for an open challenge) enters; duel becomes 'open'. */
export async function acceptDuel(db: Db, contestId: string, userId: string, now: Date): Promise<Contest> {
  return db.transaction(async (tx) => {
    const c = await lockContest(tx, contestId);
    await assertNotOnBreak(tx, userId, now); // self-set break (ADR 0010)
    if (c.kind !== "duel") throw new ContestError("invalid", "That is not a duel.");
    if (c.status !== "pending" || now.getTime() >= c.startsAt.getTime()) {
      throw new ContestError("closed", "This challenge is no longer open.");
    }
    if (c.createdBy === userId) throw new ContestError("forbidden", "You can't accept your own challenge.");
    if (c.invitedUserId && c.invitedUserId !== userId) throw new ContestError("forbidden", "This challenge is for someone else.");
    if ((await entrantCount(tx, c.id)) >= 2) throw new ContestError("full", "This challenge was already accepted.");
    await enter(tx, c, userId);
    const [updated] = await tx.update(contests).set({ status: "open" }).where(eq(contests.id, c.id)).returning();
    return updated!;
  });
}

/** The invited player declines, or the challenger withdraws, a pending duel. Returns false if nothing changed. */
export async function declineDuel(db: Db, contestId: string, userId: string, now: Date = new Date()): Promise<boolean> {
  return db.transaction(async (tx) => {
    const c = await lockContest(tx, contestId);
    if (c.kind !== "duel" || c.status !== "pending") return false;
    if (c.invitedUserId !== userId && c.createdBy !== userId) throw new ContestError("forbidden", "Not your challenge.");
    await tx.update(contests).set({ status: "cancelled", finalizedAt: now }).where(eq(contests.id, c.id));
    return true;
  });
}

export async function getDuelRating(db: Db, userId: string): Promise<DuelRating> {
  const [r] = await db.select().from(duelRatings).where(eq(duelRatings.userId, userId));
  return r ?? { userId, rating: ELO_START, wins: 0, losses: 0, draws: 0 };
}

export interface ChallengeRow {
  contest: Contest;
  challengerId: string;
  challengerName: string;
  challengerRating: number;
}

async function challengeRows(db: Db, where: ReturnType<typeof and>): Promise<ChallengeRow[]> {
  const rows = await db
    .select({
      contest: contests,
      challengerId: user.id,
      challengerName: user.displayName,
      challengerRating: sql<number>`coalesce(${duelRatings.rating}, ${ELO_START})::int`,
    })
    .from(contests)
    .innerJoin(user, eq(user.id, contests.createdBy))
    .leftJoin(duelRatings, eq(duelRatings.userId, user.id))
    .where(where)
    .orderBy(asc(contests.startsAt));
  return rows;
}

/** Challenges addressed to this player that are still awaiting an answer. */
export function listIncomingChallenges(db: Db, userId: string, now: Date): Promise<ChallengeRow[]> {
  return challengeRows(
    db,
    and(eq(contests.kind, "duel"), eq(contests.status, "pending"), eq(contests.invitedUserId, userId), gt(contests.startsAt, now)),
  );
}

/** Open challenges from other players, closest rating to the viewer's first (matchmaking). */
export async function listOpenChallenges(db: Db, userId: string, now: Date): Promise<ChallengeRow[]> {
  const mine = (await getDuelRating(db, userId)).rating;
  const rows = await challengeRows(
    db,
    and(
      eq(contests.kind, "duel"),
      eq(contests.status, "pending"),
      isNull(contests.invitedUserId),
      ne(contests.createdBy, userId),
      gt(contests.startsAt, now),
    ),
  );
  return rows.sort(
    (a, b) =>
      Math.abs(a.challengerRating - mine) - Math.abs(b.challengerRating - mine) ||
      a.contest.startsAt.getTime() - b.contest.startsAt.getTime() ||
      (a.contest.id < b.contest.id ? -1 : 1),
  );
}

// ---------------------------------------------------------------------------
// Listing & lookup
// ---------------------------------------------------------------------------

export interface ContestListItem {
  contest: Contest;
  entrants: { userId: string; displayName: string }[];
}

async function withEntrants(db: Db, list: Contest[]): Promise<ContestListItem[]> {
  if (list.length === 0) return [];
  const rows = await db
    .select({ contestId: contestEntries.contestId, userId: user.id, displayName: user.displayName })
    .from(contestEntries)
    .innerJoin(user, eq(user.id, contestEntries.userId))
    .where(inArray(contestEntries.contestId, list.map((c) => c.id)))
    .orderBy(asc(contestEntries.joinedAt));
  return list.map((contest) => ({
    contest,
    entrants: rows.filter((r) => r.contestId === contest.id).map((r) => ({ userId: r.userId, displayName: r.displayName })),
  }));
}

export async function getContest(db: Db, contestId: string): Promise<Contest | null> {
  const [c] = await db.select().from(contests).where(eq(contests.id, contestId));
  return c ?? null;
}

export async function getContestEntry(db: Db, contestId: string, userId: string): Promise<ContestEntry | null> {
  return getEntry(db, contestId, userId);
}

export async function getContestWithEntrants(db: Db, contestId: string): Promise<ContestListItem | null> {
  const c = await getContest(db, contestId);
  return c ? (await withEntrants(db, [c]))[0]! : null;
}

/** Contests the user has entered (any status), newest window first. */
export async function listContestsForUser(db: Db, userId: string, limit = 100): Promise<ContestListItem[]> {
  const rows = await db
    .select({ contest: contests })
    .from(contestEntries)
    .innerJoin(contests, eq(contests.id, contestEntries.contestId))
    .where(eq(contestEntries.userId, userId))
    .orderBy(desc(contests.startsAt))
    .limit(limit);
  return withEntrants(db, rows.map((r) => r.contest));
}

/**
 * Tournaments the viewer can see and still enter or follow: public ones, plus group tournaments of
 * groups they belong to. Open or live only; system (flagship) tournaments first.
 */
export async function listLobbyTournaments(db: Db, userId: string | null): Promise<ContestListItem[]> {
  const visible = userId
    ? sql`(${contests.visibility} = 'public' or (${contests.visibility} = 'group' and ${contests.groupId} in (select group_id from group_members where user_id = ${userId})))`
    : sql`${contests.visibility} = 'public'`;
  const rows = await db
    .select()
    .from(contests)
    .where(and(eq(contests.kind, "tournament"), inArray(contests.status, ["open", "live"]), visible))
    .orderBy(sql`${contests.systemKey} is null`, asc(contests.startsAt), asc(contests.id))
    .limit(100);
  return withEntrants(db, rows);
}

export async function listGroupTournaments(db: Db, groupId: string): Promise<ContestListItem[]> {
  const rows = await db
    .select()
    .from(contests)
    .where(and(eq(contests.kind, "tournament"), eq(contests.groupId, groupId)))
    .orderBy(desc(contests.startsAt))
    .limit(30);
  return withEntrants(db, rows);
}

export interface EnteredContest {
  contest: Contest;
  balance: number;
}

/** Contests the user can place bets in right now (open or live, window not over), with their wallet balance. */
export async function listBettableContests(db: Db, userId: string, now: Date): Promise<EnteredContest[]> {
  const rows = await db
    .select({ contest: contests, balance: wallets.balance })
    .from(contestEntries)
    .innerJoin(contests, eq(contests.id, contestEntries.contestId))
    .innerJoin(wallets, eq(wallets.id, contestEntries.walletId))
    .where(
      and(
        eq(contestEntries.userId, userId),
        inArray(contests.status, ["open", "live"]),
        sql`${contests.endsAt} > ${now.toISOString()}::timestamptz`,
      ),
    )
    .orderBy(asc(contests.startsAt));
  return rows;
}

export interface ContestStandingRow extends ContestStanding {
  walletId: string;
  ratingBefore: number | null;
  ratingAfter: number | null;
}

/** Ranked entrants: balance + open stakes at cost, non-bettors last. */
export async function getContestStandings(db: Db, contestId: string): Promise<ContestStandingRow[]> {
  return standingsQ(db, contestId);
}

async function standingsQ(q: Q, contestId: string): Promise<ContestStandingRow[]> {
  const res = await q.execute(sql`
    select
      e.user_id as "userId",
      u.display_name as "displayName",
      w.id as "walletId",
      w.balance::float8 as "balance",
      coalesce(sum(b.stake) filter (where b.status = 'open'), 0)::float8 as "openStakes",
      (count(b.id))::int as "betCount",
      e.rating_before as "ratingBefore",
      e.rating_after as "ratingAfter"
    from contest_entries e
    join "user" u on u.id = e.user_id
    join wallets w on w.id = e.wallet_id
    left join bets b on b.wallet_id = w.id
    where e.contest_id = ${contestId}
    group by e.user_id, u.display_name, w.id, w.balance, e.rating_before, e.rating_after
  `);
  const raw = rowsOf<Omit<ContestStandingRow, "score" | "played" | "rank">>(res);
  const ranked = rankContestEntries(raw);
  const extra = new Map(raw.map((r) => [r.userId, r]));
  return ranked.map((r) => ({
    ...r,
    walletId: extra.get(r.userId)!.walletId,
    ratingBefore: extra.get(r.userId)!.ratingBefore,
    ratingAfter: extra.get(r.userId)!.ratingAfter,
  }));
}

/** Every bet placed in the contest (all entrants) with legs. Callers decide what the viewer may see. */
export async function listContestBets(db: Db, contestId: string): Promise<BetWithLegs[]> {
  const rows = await db.select().from(bets).where(eq(bets.contestId, contestId)).orderBy(desc(bets.placedAt));
  if (rows.length === 0) return [];
  const legs = await db.select().from(betLegs).where(inArray(betLegs.betId, rows.map((b) => b.id)));
  return rows.map((b) => ({ ...b, legs: legs.filter((l) => l.betId === b.id) }));
}

export async function countOpenContestBets(q: Q, contestId: string): Promise<number> {
  const [r] = await q
    .select({ n: sql<number>`count(*)::int` })
    .from(bets)
    .where(and(eq(bets.contestId, contestId), eq(bets.status, "open")));
  return r?.n ?? 0;
}

export interface TournamentFinish {
  contestId: string;
  name: string;
  finalRank: number | null;
  entrants: number;
  endsAt: Date;
}

/** Finished tournaments the user entered, newest first. finalRank null = did not play. */
export async function listTournamentFinishes(db: Db, userId: string, limit = 10): Promise<TournamentFinish[]> {
  return db
    .select({
      contestId: contests.id,
      name: contests.name,
      finalRank: contestEntries.finalRank,
      entrants: sql<number>`(select count(*)::int from contest_entries ce where ce.contest_id = ${contests.id})`,
      endsAt: contests.endsAt,
    })
    .from(contestEntries)
    .innerJoin(contests, eq(contests.id, contestEntries.contestId))
    .where(and(eq(contestEntries.userId, userId), eq(contests.kind, "tournament"), eq(contests.status, "final")))
    .orderBy(desc(contests.endsAt))
    .limit(limit);
}

// ---------------------------------------------------------------------------
// Finalize & tick
// ---------------------------------------------------------------------------

/**
 * Finalizes a contest whose window has closed and which has no open bets: records each entrant's
 * rank/score and, for duels, the winner and Elo updates, all in one transaction. Idempotent:
 * returns false (changing nothing) if already final/cancelled, not yet over, or bets are still open.
 */
export async function finalizeContest(db: Db, contestId: string, now: Date): Promise<boolean> {
  return db.transaction(async (tx) => {
    const c = await lockContest(tx, contestId);
    if (c.status === "final" || c.status === "cancelled" || c.status === "pending") return false;
    if (now.getTime() < c.endsAt.getTime()) return false;
    if ((await countOpenContestBets(tx, c.id)) > 0) return false;

    const standings = await standingsQ(tx, c.id);
    let winnerUserId: string | null = null;
    const rating = new Map<string, { before: number; after: number }>();

    if (c.kind === "duel") {
      if (standings.length !== 2) {
        await tx.update(contests).set({ status: "cancelled", finalizedAt: now }).where(eq(contests.id, c.id));
        return true;
      }
      // Lock both rating rows in a stable order so concurrent finalizations cannot deadlock.
      const ids = standings.map((s) => s.userId).sort();
      await tx.insert(duelRatings).values(ids.map((userId) => ({ userId }))).onConflictDoNothing();
      const locked = await tx.select().from(duelRatings).where(inArray(duelRatings.userId, ids)).orderBy(asc(duelRatings.userId)).for("update");
      const ratingOf = new Map(locked.map((r) => [r.userId, r]));
      const [a, b] = [standings.find((s) => s.userId === ids[0])!, standings.find((s) => s.userId === ids[1])!];
      const outcome = duelOutcome(a, b);
      const ra = ratingOf.get(a.userId)!;
      const rb = ratingOf.get(b.userId)!;
      const next = eloUpdate(ra.rating, rb.rating, outcome);
      winnerUserId = outcome === "a" ? a.userId : outcome === "b" ? b.userId : null;
      rating.set(a.userId, { before: ra.rating, after: next.a });
      rating.set(b.userId, { before: rb.rating, after: next.b });
      for (const [s, r, next_] of [[a, ra, next.a], [b, rb, next.b]] as const) {
        const won = winnerUserId === s.userId;
        const drew = winnerUserId === null;
        await tx
          .update(duelRatings)
          .set({
            rating: next_,
            wins: r.wins + (won ? 1 : 0),
            losses: r.losses + (!won && !drew ? 1 : 0),
            draws: r.draws + (drew ? 1 : 0),
            updatedAt: now,
          })
          .where(eq(duelRatings.userId, s.userId));
      }
    }

    for (const s of standings) {
      const r = rating.get(s.userId);
      await tx
        .update(contestEntries)
        .set({
          finalRank: s.rank,
          finalScore: s.score,
          played: s.played,
          ratingBefore: r?.before ?? null,
          ratingAfter: r?.after ?? null,
        })
        .where(and(eq(contestEntries.contestId, c.id), eq(contestEntries.userId, s.userId)));
    }
    await tx.update(contests).set({ status: "final", winnerUserId, finalizedAt: now }).where(eq(contests.id, c.id));
    return true;
  });
}

export interface ContestTickResult {
  expired: number;
  live: number;
  finalized: number;
  /** Ids finalized by this run (callers write feed items / achievements for them). */
  finalizedIds: string[];
}

/**
 * Advances every non-terminal contest to the status it should have at `now`: expires unaccepted
 * duels at startsAt, opens -> live, and finalizes finished contests. Safe to run repeatedly.
 */
export async function tickContests(db: Db, now: Date): Promise<ContestTickResult> {
  const result: ContestTickResult = { expired: 0, live: 0, finalized: 0, finalizedIds: [] };
  const active = await db.select().from(contests).where(inArray(contests.status, ["pending", "open", "live"]));
  for (const c of active) {
    const needsBets = c.status !== "pending" && now.getTime() >= c.endsAt.getTime();
    const openBets = needsBets ? await countOpenContestBets(db, c.id) : 0;
    const next = nextContestStatus({ kind: c.kind, status: c.status, startsAt: c.startsAt, endsAt: c.endsAt, now, openBets });
    if (next === c.status) continue;
    if (next === "cancelled") {
      const done = await db
        .update(contests)
        .set({ status: "cancelled", finalizedAt: now })
        .where(and(eq(contests.id, c.id), eq(contests.status, "pending")))
        .returning({ id: contests.id });
      result.expired += done.length;
      continue;
    }
    if (c.status === "open") {
      await db.update(contests).set({ status: "live" }).where(and(eq(contests.id, c.id), eq(contests.status, "open")));
      result.live++;
    }
    if (next === "final" && (await finalizeContest(db, c.id, now))) {
      result.finalized++;
      result.finalizedIds.push(c.id);
    }
  }
  return result;
}
