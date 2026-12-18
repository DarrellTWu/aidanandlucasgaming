// Knockout brackets (ADR 0009). Every match is a duel contest created by the tick; this file owns the
// tree, seeding, byes, advancement and the champion.
import {
  BRACKET_MIN_ENTRANTS,
  BRACKET_SIZES,
  CONTEST_NAME_MAX,
  ELO_START,
  MAX_ACTIVE_BRACKETS_PER_USER,
  advancesTo,
  bracketRoundName,
  bracketWinner,
  cadenceForLeague,
  firstLivePeriod,
  isValidBracketStart,
  periodWindow,
  planBracket,
  seedEntrants,
  type BracketCadence,
  type BracketStatus,
  type League,
} from "@alg/core";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "../client";
import { bracketEntries, bracketMatches, brackets, contestEntries, contests, duelRatings, groupMembers, groups, user } from "../schema";
import { createLinkedDuel, type Tx } from "./contests";
import { generateInviteCode } from "./groups";

export type Bracket = typeof brackets.$inferSelect;
export type BracketMatch = typeof bracketMatches.$inferSelect;

export type BracketErrorCode = "not_found" | "invalid" | "forbidden" | "closed" | "full" | "limit";
export class BracketError extends Error {
  constructor(
    public readonly code: BracketErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "BracketError";
  }
}

type Q = Tx | Db;

// ---------------------------------------------------------------------------
// Create / join / start
// ---------------------------------------------------------------------------

export interface CreateBracketInput {
  name: string;
  createdBy: string;
  /** null = invite-link bracket */
  groupId: string | null;
  league: League;
  size: number;
  firstRoundStartsAt: Date;
  now: Date;
}

export async function createBracket(db: Db, input: CreateBracketInput): Promise<Bracket> {
  const name = input.name.trim();
  if (name.length < 1 || name.length > CONTEST_NAME_MAX) throw new BracketError("invalid", `Name must be 1-${CONTEST_NAME_MAX} characters.`);
  if (!(BRACKET_SIZES as readonly number[]).includes(input.size)) throw new BracketError("invalid", `A bracket holds ${BRACKET_SIZES.join(", ")} players.`);
  if (!isValidBracketStart(input.league, input.firstRoundStartsAt, input.now)) throw new BracketError("invalid", "Pick one of the offered start dates.");
  return db.transaction(async (tx) => {
    await tx.execute(sql`select 1 from "user" where id = ${input.createdBy} for update`);
    if (input.groupId) {
      const [m] = await tx
        .select({ n: sql<number>`1` })
        .from(groupMembers)
        .where(and(eq(groupMembers.groupId, input.groupId), eq(groupMembers.userId, input.createdBy)));
      if (!m) throw new BracketError("forbidden", "Only group members can create a group bracket.");
    }
    const [active] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(brackets)
      .where(and(eq(brackets.createdBy, input.createdBy), inArray(brackets.status, ["open", "live"])));
    if ((active?.n ?? 0) >= MAX_ACTIVE_BRACKETS_PER_USER) {
      throw new BracketError("limit", `You can run at most ${MAX_ACTIVE_BRACKETS_PER_USER} brackets at once.`);
    }
    const [b] = await tx
      .insert(brackets)
      .values({
        name,
        createdBy: input.createdBy,
        groupId: input.groupId,
        visibility: input.groupId ? "group" : "invite",
        inviteCode: generateInviteCode(),
        league: input.league,
        cadence: cadenceForLeague(input.league),
        maxEntrants: input.size,
        firstRoundStartsAt: input.firstRoundStartsAt,
      })
      .returning();
    await tx.insert(bracketEntries).values({ bracketId: b!.id, userId: input.createdBy });
    return b!;
  });
}

async function lockBracket(tx: Tx, id: string): Promise<Bracket> {
  const [b] = await tx.select().from(brackets).where(eq(brackets.id, id)).for("update");
  if (!b) throw new BracketError("not_found", "That bracket no longer exists.");
  return b;
}

/** Joins an open bracket. Idempotent. Group brackets need membership; invite brackets need the code. */
export async function joinBracket(db: Db, bracketId: string, userId: string, now: Date, inviteCode?: string | null): Promise<void> {
  await db.transaction(async (tx) => {
    const b = await lockBracket(tx, bracketId);
    const [existing] = await tx
      .select({ n: sql<number>`1` })
      .from(bracketEntries)
      .where(and(eq(bracketEntries.bracketId, b.id), eq(bracketEntries.userId, userId)));
    if (existing) return;
    if (b.status !== "open" || now.getTime() >= b.firstRoundStartsAt.getTime()) throw new BracketError("closed", "Joining closed when this bracket started.");
    if (b.visibility === "group") {
      const [m] = b.groupId
        ? await tx
            .select({ n: sql<number>`1` })
            .from(groupMembers)
            .where(and(eq(groupMembers.groupId, b.groupId), eq(groupMembers.userId, userId)))
        : [];
      if (!m) throw new BracketError("forbidden", "Only members of the group can join this bracket.");
    } else if (!inviteCode || inviteCode !== b.inviteCode) {
      throw new BracketError("forbidden", "This bracket needs its invite link.");
    }
    const [n] = await tx.select({ n: sql<number>`count(*)::int` }).from(bracketEntries).where(eq(bracketEntries.bracketId, b.id));
    if ((n?.n ?? 0) >= b.maxEntrants) throw new BracketError("full", "This bracket is full.");
    await tx.insert(bracketEntries).values({ bracketId: b.id, userId });
  });
}

/** Creator starts the bracket early: seeds the field and builds the tree. Needs BRACKET_MIN_ENTRANTS. */
export async function startBracket(db: Db, bracketId: string, userId: string, now: Date): Promise<void> {
  await db.transaction(async (tx) => {
    const b = await lockBracket(tx, bracketId);
    if (b.createdBy !== userId) throw new BracketError("forbidden", "Only the creator can start this bracket.");
    if (b.status !== "open") throw new BracketError("closed", "This bracket has already started.");
    const [n] = await tx.select({ n: sql<number>`count(*)::int` }).from(bracketEntries).where(eq(bracketEntries.bracketId, b.id));
    if ((n?.n ?? 0) < BRACKET_MIN_ENTRANTS) throw new BracketError("invalid", `A bracket needs at least ${BRACKET_MIN_ENTRANTS} players to start.`);
    await seedAndBuild(tx, b, now);
  });
}

type MatchDraft = {
  round: number;
  slot: number;
  userAId: string | null;
  userBId: string | null;
  seedA: number | null;
  seedB: number | null;
  winnerUserId: string | null;
  decidedBy: "bye" | null;
};

/** Seeds by duel rating, plans the tree for the entrants and resolves byes. Marks the bracket live. */
async function seedAndBuild(tx: Tx, b: Bracket, now: Date): Promise<void> {
  const entries = await tx.select().from(bracketEntries).where(eq(bracketEntries.bracketId, b.id));
  const ratings = await tx
    .select({ userId: duelRatings.userId, rating: duelRatings.rating })
    .from(duelRatings)
    .where(inArray(duelRatings.userId, entries.map((e) => e.userId)));
  const rating = new Map(ratings.map((r) => [r.userId, r.rating]));
  const seeded = seedEntrants(entries.map((e) => ({ userId: e.userId, rating: rating.get(e.userId) ?? ELO_START })), b.id);
  for (const s of seeded) {
    await tx
      .update(bracketEntries)
      .set({ seed: s.seed, ratingAtSeed: s.rating })
      .where(and(eq(bracketEntries.bracketId, b.id), eq(bracketEntries.userId, s.userId)));
  }
  const userOfSeed = new Map(seeded.map((s) => [s.seed, s.userId]));
  const plan = planBracket(seeded.length);
  const drafts = new Map<string, MatchDraft>();
  const key = (round: number, slot: number) => `${round}:${slot}`;
  for (const m of plan.matches) {
    drafts.set(key(m.round, m.slot), {
      round: m.round,
      slot: m.slot,
      userAId: m.seedA ? userOfSeed.get(m.seedA)! : null,
      userBId: m.seedB ? userOfSeed.get(m.seedB)! : null,
      seedA: m.seedA,
      seedB: m.seedB,
      winnerUserId: null,
      decidedBy: null,
    });
  }
  for (const m of plan.matches.filter((x) => x.bye)) {
    const d = drafts.get(key(m.round, m.slot))!;
    const onlyA = d.userAId !== null;
    d.winnerUserId = onlyA ? d.userAId : d.userBId;
    d.decidedBy = "bye";
    const next = advancesTo(m.round, m.slot, plan.rounds)!;
    const nd = drafts.get(key(next.round, next.slot))!;
    const seed = onlyA ? d.seedA : d.seedB;
    if (next.side === "a") {
      nd.userAId = d.winnerUserId;
      nd.seedA = seed;
    } else {
      nd.userBId = d.winnerUserId;
      nd.seedB = seed;
    }
  }
  await tx.insert(bracketMatches).values(
    [...drafts.values()].map((d) => {
      const w = periodWindow(b.cadence, b.firstRoundStartsAt, d.round);
      return {
        bracketId: b.id,
        round: d.round,
        slot: d.slot,
        userAId: d.userAId,
        userBId: d.userBId,
        seedA: d.seedA,
        seedB: d.seedB,
        periodIndex: d.round,
        windowStartsAt: w.startsAt,
        windowEndsAt: w.endsAt,
        winnerUserId: d.winnerUserId,
        decidedBy: d.decidedBy,
        resolvedAt: d.winnerUserId ? now : null,
      };
    }),
  );
  await tx.update(brackets).set({ status: "live", rounds: plan.rounds, startedAt: now }).where(eq(brackets.id, b.id));
}

// ---------------------------------------------------------------------------
// Tick
// ---------------------------------------------------------------------------

export interface BracketTickResult {
  started: number;
  cancelled: number;
  matchesCreated: number;
  matchesResolved: number;
  finalized: { bracketId: string; championUserId: string }[];
  /** Matches resolved by this run (callers notify both players). */
  resolvedMatches: ResolvedBracketMatch[];
}

export interface ResolvedBracketMatch {
  bracketId: string;
  bracketName: string;
  roundLabel: string;
  winnerUserId: string;
  loserUserId: string;
  /** the winner took the final */
  champion: boolean;
}

/**
 * Advances every open or live bracket: auto-starts at the first round (or cancels with too few
 * entrants), resolves matches whose duel has finalized, advances winners, creates the duels of
 * matches whose window has begun, and crowns the champion. One transaction per bracket; idempotent.
 */
export async function tickBrackets(db: Db, now: Date): Promise<BracketTickResult> {
  const result: BracketTickResult = { started: 0, cancelled: 0, matchesCreated: 0, matchesResolved: 0, finalized: [], resolvedMatches: [] };
  const active = await db.select({ id: brackets.id }).from(brackets).where(inArray(brackets.status, ["open", "live"]));
  for (const { id } of active) {
    await db.transaction(async (tx) => {
      let b = await lockBracket(tx, id);
      if (b.status === "open") {
        if (now.getTime() < b.firstRoundStartsAt.getTime()) return;
        const [n] = await tx.select({ n: sql<number>`count(*)::int` }).from(bracketEntries).where(eq(bracketEntries.bracketId, b.id));
        if ((n?.n ?? 0) < BRACKET_MIN_ENTRANTS) {
          await tx.update(brackets).set({ status: "cancelled", finalizedAt: now }).where(eq(brackets.id, b.id));
          result.cancelled++;
          return;
        }
        await seedAndBuild(tx, b, now);
        result.started++;
        b = await lockBracket(tx, id);
      }
      if (b.status !== "live") return;
      const r = await advanceLive(tx, b, now);
      result.matchesCreated += r.created;
      result.matchesResolved += r.resolved;
      for (const m of r.resolvedMatches) result.resolvedMatches.push({ ...m, bracketId: b.id, bracketName: b.name });
      if (r.champion) result.finalized.push({ bracketId: b.id, championUserId: r.champion });
    });
  }
  return result;
}

async function advanceLive(tx: Tx, b: Bracket, now: Date): Promise<{ created: number; resolved: number; champion: string | null; resolvedMatches: Omit<ResolvedBracketMatch, "bracketId" | "bracketName">[] }> {
  const rounds = b.rounds!;
  const rows = await tx.select().from(bracketMatches).where(eq(bracketMatches.bracketId, b.id)).orderBy(asc(bracketMatches.round), asc(bracketMatches.slot));
  const at = new Map(rows.map((m) => [`${m.round}:${m.slot}`, m]));
  let created = 0;
  let resolved = 0;
  let champion: string | null = null;
  const resolvedMatches: Omit<ResolvedBracketMatch, "bracketId" | "bracketName">[] = [];

  // 1. Resolve matches whose duel is done.
  for (const m of rows) {
    if (!m.contestId || m.winnerUserId || !m.userAId || !m.userBId) continue;
    const [c] = await tx.select({ status: contests.status, winnerUserId: contests.winnerUserId }).from(contests).where(eq(contests.id, m.contestId));
    if (!c || (c.status !== "final" && c.status !== "cancelled")) continue;
    const outcome = c.status === "final" && c.winnerUserId === m.userAId ? "a" : c.status === "final" && c.winnerUserId === m.userBId ? "b" : "draw";
    const { winner, decidedBy } = bracketWinner({ userId: m.userAId, seed: m.seedA ?? 99 }, { userId: m.userBId, seed: m.seedB ?? 99 }, outcome);
    await tx
      .update(bracketMatches)
      .set({ winnerUserId: winner.userId, decidedBy, resolvedAt: now })
      .where(eq(bracketMatches.id, m.id));
    m.winnerUserId = winner.userId;
    resolved++;
    const next = advancesTo(m.round, m.slot, rounds);
    resolvedMatches.push({
      roundLabel: bracketRoundName(m.round, rounds),
      winnerUserId: winner.userId,
      loserUserId: winner.userId === m.userAId ? m.userBId : m.userAId,
      champion: !next,
    });
    if (!next) {
      champion = winner.userId;
      continue;
    }
    const nm = at.get(`${next.round}:${next.slot}`)!;
    const patch = next.side === "a" ? { userAId: winner.userId, seedA: winner.seed } : { userBId: winner.userId, seedB: winner.seed };
    await tx.update(bracketMatches).set(patch).where(eq(bracketMatches.id, nm.id));
    Object.assign(nm, patch);
  }

  // 2. Create duels for matches whose players are known and whose window has begun.
  for (const m of rows) {
    if (m.contestId || m.winnerUserId || !m.userAId || !m.userBId) continue;
    const prev = rows.filter((x) => x.round === m.round - 1 && x.contestId);
    const minPeriod = Math.max(m.periodIndex, prev.length ? Math.max(...prev.map((x) => x.periodIndex)) + 1 : 0);
    const k = firstLivePeriod(b.cadence, b.firstRoundStartsAt, minPeriod, now);
    const w = periodWindow(b.cadence, b.firstRoundStartsAt, k);
    if (w.startsAt.getTime() > now.getTime()) continue;
    const c = await createLinkedDuel(tx, {
      name: `${b.name} · ${bracketRoundName(m.round, rounds)}`,
      bracketId: b.id,
      groupId: b.groupId,
      leagues: [b.league],
      startsAt: w.startsAt,
      endsAt: w.endsAt,
      userAId: m.userAId,
      userBId: m.userBId,
      now,
    });
    await tx
      .update(bracketMatches)
      .set({ contestId: c.id, periodIndex: k, windowStartsAt: w.startsAt, windowEndsAt: w.endsAt })
      .where(eq(bracketMatches.id, m.id));
    m.contestId = c.id;
    m.periodIndex = k;
    created++;
    // Later rounds cannot start before this one; push their planned windows if play ran late.
    for (const later of rows) {
      if (later.round <= m.round || later.contestId) continue;
      const want = k + (later.round - m.round);
      if (want <= later.periodIndex) continue;
      const lw = periodWindow(b.cadence, b.firstRoundStartsAt, want);
      await tx
        .update(bracketMatches)
        .set({ periodIndex: want, windowStartsAt: lw.startsAt, windowEndsAt: lw.endsAt })
        .where(eq(bracketMatches.id, later.id));
      later.periodIndex = want;
    }
  }

  if (champion) {
    await tx.update(brackets).set({ status: "final", championUserId: champion, finalizedAt: now }).where(eq(brackets.id, b.id));
  }
  return { created, resolved, champion, resolvedMatches };
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

export interface BracketListItem {
  bracket: Bracket;
  entrants: number;
  groupName: string | null;
  championName: string | null;
  entered: boolean;
}

async function toListItems(db: Db, list: Bracket[], viewerId: string | null): Promise<BracketListItem[]> {
  if (list.length === 0) return [];
  const ids = list.map((b) => b.id);
  const counts = await db
    .select({ bracketId: bracketEntries.bracketId, n: sql<number>`count(*)::int` })
    .from(bracketEntries)
    .where(inArray(bracketEntries.bracketId, ids))
    .groupBy(bracketEntries.bracketId);
  const mine = viewerId
    ? await db.select({ bracketId: bracketEntries.bracketId }).from(bracketEntries).where(and(inArray(bracketEntries.bracketId, ids), eq(bracketEntries.userId, viewerId)))
    : [];
  const gids = [...new Set(list.map((b) => b.groupId).filter((x): x is string => !!x))];
  const gs = gids.length ? await db.select({ id: groups.id, name: groups.name }).from(groups).where(inArray(groups.id, gids)) : [];
  const uids = [...new Set(list.map((b) => b.championUserId).filter((x): x is string => !!x))];
  const us = uids.length ? await db.select({ id: user.id, name: user.displayName }).from(user).where(inArray(user.id, uids)) : [];
  return list.map((bracket) => ({
    bracket,
    entrants: counts.find((c) => c.bracketId === bracket.id)?.n ?? 0,
    groupName: gs.find((g) => g.id === bracket.groupId)?.name ?? null,
    championName: us.find((u) => u.id === bracket.championUserId)?.name ?? null,
    entered: mine.some((m) => m.bracketId === bracket.id),
  }));
}

export async function listGroupBrackets(db: Db, groupId: string, viewerId: string | null, limit = 20): Promise<BracketListItem[]> {
  const rows = await db.select().from(brackets).where(eq(brackets.groupId, groupId)).orderBy(desc(brackets.createdAt)).limit(limit);
  return toListItems(db, rows, viewerId);
}

/** Brackets the user is in (any status) plus open/live ones in their groups, newest first. */
export async function listBracketsForUser(db: Db, userId: string, limit = 30): Promise<BracketListItem[]> {
  const rows = await db
    .select()
    .from(brackets)
    .where(
      sql`${brackets.id} in (select bracket_id from bracket_entries where user_id = ${userId})
        or (${brackets.status} in ('open','live') and ${brackets.groupId} in (select group_id from group_members where user_id = ${userId}))`,
    )
    .orderBy(desc(brackets.createdAt))
    .limit(limit);
  return toListItems(db, rows, userId);
}

export interface BracketMatchDetail {
  id: string;
  round: number;
  slot: number;
  userA: { id: string; name: string; seed: number | null } | null;
  userB: { id: string; name: string; seed: number | null } | null;
  /** null = not played yet (or bye) */
  scoreA: number | null;
  scoreB: number | null;
  winnerUserId: string | null;
  decidedBy: "score" | "seed" | "bye" | null;
  contestId: string | null;
  contestStatus: string | null;
  windowStartsAt: Date;
  windowEndsAt: Date;
  /** One side is a bye (a seed with no opponent in round 1). */
  bye: boolean;
}

export interface BracketDetail {
  bracket: Bracket;
  groupName: string | null;
  creatorName: string | null;
  championName: string | null;
  entrants: { userId: string; displayName: string; seed: number | null; rating: number | null }[];
  matches: BracketMatchDetail[];
}

export async function getBracketDetail(db: Db, bracketId: string): Promise<BracketDetail | null> {
  const [bracket] = await db.select().from(brackets).where(eq(brackets.id, bracketId));
  if (!bracket) return null;
  const entries = await db
    .select({ userId: bracketEntries.userId, displayName: user.displayName, seed: bracketEntries.seed, rating: bracketEntries.ratingAtSeed, joinedAt: bracketEntries.joinedAt })
    .from(bracketEntries)
    .innerJoin(user, eq(user.id, bracketEntries.userId))
    .where(eq(bracketEntries.bracketId, bracketId))
    .orderBy(asc(sql`coalesce(${bracketEntries.seed}, 9999)`), asc(bracketEntries.joinedAt));
  const rows = await db.select().from(bracketMatches).where(eq(bracketMatches.bracketId, bracketId)).orderBy(asc(bracketMatches.round), asc(bracketMatches.slot));
  const name = new Map(entries.map((e) => [e.userId, e.displayName]));
  const cids = rows.map((r) => r.contestId).filter((x): x is string => !!x);
  const cs = cids.length ? await db.select({ id: contests.id, status: contests.status }).from(contests).where(inArray(contests.id, cids)) : [];
  const scores = cids.length
    ? await db
        .select({ contestId: contestEntries.contestId, userId: contestEntries.userId, score: contestEntries.finalScore })
        .from(contestEntries)
        .where(inArray(contestEntries.contestId, cids))
    : [];
  const [group] = bracket.groupId ? await db.select({ name: groups.name }).from(groups).where(eq(groups.id, bracket.groupId)) : [];
  const [creator] = bracket.createdBy ? await db.select({ n: user.displayName }).from(user).where(eq(user.id, bracket.createdBy)) : [];
  const side = (id: string | null, seed: number | null) => (id ? { id, name: name.get(id) ?? "Player", seed } : null);
  const scoreOf = (cid: string | null, uid: string | null) =>
    cid && uid ? (scores.find((s) => s.contestId === cid && s.userId === uid)?.score ?? null) : null;
  return {
    bracket,
    groupName: group?.name ?? null,
    creatorName: creator?.n ?? null,
    championName: bracket.championUserId ? (name.get(bracket.championUserId) ?? null) : null,
    entrants: entries.map(({ userId, displayName, seed, rating }) => ({ userId, displayName, seed, rating })),
    matches: rows.map((m) => ({
      id: m.id,
      round: m.round,
      slot: m.slot,
      userA: side(m.userAId, m.seedA),
      userB: side(m.userBId, m.seedB),
      scoreA: scoreOf(m.contestId, m.userAId),
      scoreB: scoreOf(m.contestId, m.userBId),
      winnerUserId: m.winnerUserId,
      decidedBy: m.decidedBy,
      contestId: m.contestId,
      contestStatus: cs.find((c) => c.id === m.contestId)?.status ?? null,
      windowStartsAt: m.windowStartsAt,
      windowEndsAt: m.windowEndsAt,
      bye: m.decidedBy === "bye",
    })),
  };
}

/** The bracket match a duel contest belongs to (for the contest page breadcrumb). */
export async function getBracketLinkForContest(db: Db, contestId: string): Promise<{ bracketId: string; name: string; roundLabel: string } | null> {
  const [r] = await db
    .select({ bracketId: brackets.id, name: brackets.name, round: bracketMatches.round, rounds: brackets.rounds })
    .from(bracketMatches)
    .innerJoin(brackets, eq(brackets.id, bracketMatches.bracketId))
    .where(eq(bracketMatches.contestId, contestId));
  return r ? { bracketId: r.bracketId, name: r.name, roundLabel: bracketRoundName(r.round, r.rounds ?? r.round + 1) } : null;
}

export type { BracketCadence, BracketStatus };
