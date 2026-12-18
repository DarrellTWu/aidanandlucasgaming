// Pools engine (ADR 0006): survivor, pick'em and prop pick'em. No coins move; this module never
// touches wallets or ledgers. Rules live in @alg/core (pools.ts); this layer loads, validates, stores.
import {
  MAX_ACTIVE_POOLS_PER_USER,
  POOL_NAME_MAX,
  PROP_ENTRY_MAX,
  buildRounds,
  computePickemStandings,
  computePropStandings,
  computeSurvivor,
  gradePoolPick,
  isEventOpen,
  isPickVisible,
  joinPoolError,
  poolStatusAt,
  propEntryLocked,
  roundKeyFor,
  roundLabel,
  teamForSide,
  validateConfidence,
  type League,
  type PoolKind,
  type PoolPick,
  type PoolRound,
  type PoolScoreRow,
  type PropEntryResult,
  type PropStandingRow,
  type SelectionSide,
  type SportEvent,
  type SurvivorState,
} from "@alg/core";
import { and, asc, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import type { Db } from "../client";
import { events, groupMembers, markets, poolEntries, poolPicks, pools, selections, user } from "../schema";
import { getSelectionsWithContext, type EventRow } from "./events";
import { NotFoundError } from "./errors";
import { assertNotOnBreak } from "./health";

export type Pool = typeof pools.$inferSelect;
export type PoolPickRow = typeof poolPicks.$inferSelect;

export type PoolErrorCode = "not_found" | "invalid" | "forbidden" | "closed" | "locked" | "limit";

export class PoolError extends Error {
  constructor(
    public readonly code: PoolErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "PoolError";
  }
}

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

const toSportEvent = (e: EventRow): SportEvent => ({
  id: e.id,
  league: e.league,
  homeTeam: e.homeTeam,
  awayTeam: e.awayTeam,
  startsAt: e.startsAt,
  status: e.status,
  homeScore: e.homeScore,
  awayScore: e.awayScore,
  playerStats: e.playerStats,
});

const toPoolPick = (p: PoolPickRow): PoolPick => ({
  userId: p.userId,
  roundKey: p.roundKey,
  eventId: p.eventId,
  marketType: p.marketType,
  side: p.side,
  line: p.line,
  propType: p.propType,
  playerName: p.playerName,
  team: p.team,
  confidence: p.confidence,
  result: p.result,
});

// ---------------------------------------------------------------------------
// Create / read
// ---------------------------------------------------------------------------

export interface CreatePoolInput {
  kind: PoolKind;
  name: string;
  league: League;
  createdBy: string | null;
  groupId?: string | null;
  visibility: "public" | "group";
  startsAt: Date;
  endsAt: Date;
  confidence?: boolean;
  systemKey?: string | null;
  now: Date;
}

/**
 * Creates a pool. With a `systemKey` it is idempotent: an existing pool with that key is returned
 * untouched. Group pools need a member creator; users have at most MAX_ACTIVE_POOLS_PER_USER open/live pools.
 */
export async function createPool(db: Db, input: CreatePoolInput): Promise<Pool> {
  const name = input.name.trim();
  if (name.length < 1 || name.length > POOL_NAME_MAX) throw new PoolError("invalid", `Name must be 1-${POOL_NAME_MAX} characters.`);
  if (!(input.endsAt.getTime() > input.startsAt.getTime())) throw new PoolError("invalid", "That window has already ended.");
  if (input.visibility === "group" && !input.groupId) throw new PoolError("invalid", "A group pool needs a group.");
  if (input.systemKey) {
    const [existing] = await db.select().from(pools).where(eq(pools.systemKey, input.systemKey)).limit(1);
    if (existing) return existing;
  }
  try {
    return await db.transaction(async (tx) => {
      if (input.groupId && input.createdBy) {
        const [m] = await tx
          .select({ n: sql<number>`1` })
          .from(groupMembers)
          .where(and(eq(groupMembers.groupId, input.groupId), eq(groupMembers.userId, input.createdBy)));
        if (!m) throw new PoolError("forbidden", "Only group members can create a group pool.");
      }
      if (input.createdBy) {
        await tx.execute(sql`select 1 from "user" where id = ${input.createdBy} for update`);
        const [r] = await tx
          .select({ n: sql<number>`count(*)::int` })
          .from(pools)
          .where(and(eq(pools.createdBy, input.createdBy), inArray(pools.status, ["open", "live"])));
        if ((r?.n ?? 0) >= MAX_ACTIVE_POOLS_PER_USER) {
          throw new PoolError("limit", `You can run at most ${MAX_ACTIVE_POOLS_PER_USER} pools at once.`);
        }
      }
      const [p] = await tx
        .insert(pools)
        .values({
          kind: input.kind,
          name,
          league: input.league,
          createdBy: input.createdBy,
          groupId: input.groupId ?? null,
          visibility: input.visibility,
          startsAt: input.startsAt,
          endsAt: input.endsAt,
          status: poolStatusAt("open", input.startsAt, input.now),
          options: input.kind === "pickem" && input.confidence ? { confidence: true } : {},
          systemKey: input.systemKey ?? null,
        })
        .returning();
      return p!;
    });
  } catch (e) {
    if (input.systemKey && /system_key/i.test(String((e as Error)?.message) + String((e as { cause?: Error })?.cause?.message))) {
      const [existing] = await db.select().from(pools).where(eq(pools.systemKey, input.systemKey)).limit(1);
      if (existing) return existing;
    }
    throw e;
  }
}

export async function getPool(db: Db, id: string): Promise<Pool | null> {
  const [p] = await db.select().from(pools).where(eq(pools.id, id)).limit(1);
  return p ?? null;
}

/** Whether the viewer may see the pool at all: public, or a group pool of a group they belong to. */
export async function canViewPool(db: Db, pool: Pool, userId: string | null): Promise<boolean> {
  if (pool.visibility === "public") return true;
  if (!userId || !pool.groupId) return false;
  const [m] = await db
    .select({ n: sql<number>`1` })
    .from(groupMembers)
    .where(and(eq(groupMembers.groupId, pool.groupId), eq(groupMembers.userId, userId)));
  return !!m;
}

async function loadEvents(q: Db | Tx, pool: Pick<Pool, "league" | "startsAt" | "endsAt">): Promise<SportEvent[]> {
  const rows = await q
    .select()
    .from(events)
    .where(
      and(
        eq(events.league, pool.league),
        sql`${events.startsAt} >= ${pool.startsAt.toISOString()}::timestamptz`,
        sql`${events.startsAt} < ${pool.endsAt.toISOString()}::timestamptz`,
      ),
    )
    .orderBy(asc(events.startsAt));
  return rows.map(toSportEvent);
}

export async function listPoolRounds(db: Db, pool: Pool): Promise<PoolRound[]> {
  return buildRounds(pool.league, await loadEvents(db, pool), pool);
}

async function isEntered(q: Db | Tx, poolId: string, userId: string): Promise<boolean> {
  const [e] = await q
    .select({ n: sql<number>`1` })
    .from(poolEntries)
    .where(and(eq(poolEntries.poolId, poolId), eq(poolEntries.userId, userId)));
  return !!e;
}

/** Enter a pool (idempotent). Returns true when newly entered. */
export async function joinPool(db: Db, poolId: string, userId: string, now: Date): Promise<boolean> {
  const pool = await getPool(db, poolId);
  if (!pool || !(await canViewPool(db, pool, userId))) throw new NotFoundError("Pool");
  if (await isEntered(db, poolId, userId)) return false;
  await assertNotOnBreak(db, userId, now); // self-set break (ADR 0010)
  const rounds = await listPoolRounds(db, pool);
  const err = joinPoolError({ kind: pool.kind, status: pool.status, endsAt: pool.endsAt, rounds, now });
  if (err) throw new PoolError("closed", err);
  const res = await db.insert(poolEntries).values({ poolId, userId }).onConflictDoNothing().returning();
  return res.length > 0;
}

// ---------------------------------------------------------------------------
// Lobby
// ---------------------------------------------------------------------------

export interface PoolListItem {
  pool: Pool;
  entrants: number;
  entered: boolean;
}

async function withCounts(db: Db, rows: Pool[], userId: string | null): Promise<PoolListItem[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const counts = await db
    .select({ poolId: poolEntries.poolId, n: sql<number>`count(*)::int` })
    .from(poolEntries)
    .where(inArray(poolEntries.poolId, ids))
    .groupBy(poolEntries.poolId);
  const mine = userId
    ? await db
        .select({ poolId: poolEntries.poolId })
        .from(poolEntries)
        .where(and(eq(poolEntries.userId, userId), inArray(poolEntries.poolId, ids)))
    : [];
  const countBy = new Map(counts.map((c) => [c.poolId, c.n]));
  const mineSet = new Set(mine.map((m) => m.poolId));
  return rows.map((pool) => ({ pool, entrants: countBy.get(pool.id) ?? 0, entered: mineSet.has(pool.id) }));
}

export interface PoolLobby {
  featured: PoolListItem[];
  group: PoolListItem[];
  mine: PoolListItem[];
}

/** Featured = open/live system pools. Group = open/live pools of the viewer's groups. Mine = entered, any status. */
export async function listPoolLobby(db: Db, userId: string | null): Promise<PoolLobby> {
  const featured = await db
    .select()
    .from(pools)
    .where(and(isNull(pools.createdBy), inArray(pools.status, ["open", "live"])))
    .orderBy(asc(pools.startsAt), asc(pools.id))
    .limit(50);
  if (!userId) return { featured: await withCounts(db, featured, null), group: [], mine: [] };
  const group = await db
    .select()
    .from(pools)
    .where(
      and(
        eq(pools.visibility, "group"),
        inArray(pools.status, ["open", "live"]),
        sql`${pools.groupId} in (select group_id from group_members where user_id = ${userId})`,
      ),
    )
    .orderBy(desc(pools.startsAt), asc(pools.id))
    .limit(50);
  const mine = await db
    .select({ pool: pools })
    .from(poolEntries)
    .innerJoin(pools, eq(pools.id, poolEntries.poolId))
    .where(eq(poolEntries.userId, userId))
    .orderBy(desc(pools.startsAt))
    .limit(50);
  return {
    featured: await withCounts(db, featured, userId),
    group: await withCounts(db, group, userId),
    mine: await withCounts(db, mine.map((m) => m.pool), userId),
  };
}

export async function listGroupPools(db: Db, groupId: string, userId: string | null): Promise<PoolListItem[]> {
  const rows = await db.select().from(pools).where(eq(pools.groupId, groupId)).orderBy(desc(pools.startsAt)).limit(30);
  return withCounts(db, rows, userId);
}

// ---------------------------------------------------------------------------
// Pool detail (standings, picks with hiding)
// ---------------------------------------------------------------------------

export interface PoolEntrantRow {
  userId: string;
  displayName: string;
}

export interface PoolPickView extends PoolPick {
  id: string;
  /** hidden = someone else's pick whose game has not started; side/line/team are blanked */
  hidden: boolean;
  slotKey: string;
}

export interface PoolDetail {
  pool: Pool;
  rounds: PoolRound[];
  entrants: PoolEntrantRow[];
  viewerEntered: boolean;
  picks: PoolPickView[];
  survivor: SurvivorState | null;
  pickem: { overall: PoolScoreRow[]; byRound: Record<string, PoolScoreRow[]> } | null;
  props: { overall: PropStandingRow[]; entries: [string, PropEntryResult][] } | null;
}

async function loadPoolData(q: Db | Tx, pool: Pool) {
  const [rows, entrantRows, pickRows] = await Promise.all([
    loadEvents(q, pool),
    q
      .select({ userId: poolEntries.userId, displayName: user.displayName })
      .from(poolEntries)
      .innerJoin(user, eq(user.id, poolEntries.userId))
      .where(eq(poolEntries.poolId, pool.id))
      .orderBy(asc(poolEntries.joinedAt), asc(poolEntries.userId)),
    q.select().from(poolPicks).where(eq(poolPicks.poolId, pool.id)),
  ]);
  const rounds = buildRounds(pool.league, rows, pool);
  const eventsById = new Map(rounds.flatMap((r) => r.events).map((e) => [e.id, e]));
  return { rounds, entrants: entrantRows, pickRows, eventsById };
}

/** Everything the pool page needs, with other entrants' picks hidden until their game starts. */
export async function getPoolDetail(db: Db, poolId: string, viewerId: string | null, now: Date): Promise<PoolDetail | null> {
  const pool = await getPool(db, poolId);
  if (!pool || !(await canViewPool(db, pool, viewerId))) return null;
  const { rounds, entrants, pickRows, eventsById } = await loadPoolData(db, pool);
  const ids = entrants.map((e) => e.userId);
  const picks = pickRows.map(toPoolPick);
  const poolEnded = now.getTime() >= pool.endsAt.getTime();

  let survivor: SurvivorState | null = null;
  let pickem: PoolDetail["pickem"] = null;
  let props: PoolDetail["props"] = null;
  if (pool.kind === "survivor") {
    survivor = computeSurvivor({ rounds, entrants: ids, picks, eventsById, now, poolEnded });
  } else if (pool.kind === "pickem") {
    pickem = computePickemStandings({ entrants: ids, picks, eventsById, confidence: !!pool.options.confidence });
  } else {
    const r = computePropStandings({ entrants: ids, picks, eventsById, now });
    props = { overall: r.overall, entries: [...r.entries.entries()] };
  }

  const visible = (p: PoolPickRow) =>
    isPickVisible({
      isOwner: p.userId === viewerId,
      betStatus: p.result ? "settled" : "open",
      eventStartsAt: eventsById.get(p.eventId)?.startsAt ?? null,
      now,
    });
  const views: PoolPickView[] = pickRows.map((p) => {
    const hidden = !visible(p);
    const base = toPoolPick(p);
    return hidden
      ? { ...base, id: p.id, slotKey: p.slotKey, hidden, side: "home", line: null, team: null, confidence: null, propType: null, playerName: null, result: null }
      : { ...base, id: p.id, slotKey: p.slotKey, hidden };
  });
  if (survivor) {
    // Never leak another entrant's pending pick through used teams or history.
    const startedOrMine = (userId: string, eventId: string | null) =>
      userId === viewerId || (eventId !== null && (eventsById.get(eventId)?.startsAt.getTime() ?? Infinity) <= now.getTime());
    for (const e of survivor.entrants) {
      for (const h of e.history) if (!startedOrMine(e.userId, h.eventId)) h.team = null;
      if (e.userId !== viewerId) {
        e.usedTeams = e.history.filter((h) => h.team && h.status !== "cancelled").map((h) => h.team!);
      }
    }
  }
  return {
    pool,
    rounds,
    entrants,
    viewerEntered: !!viewerId && ids.includes(viewerId),
    picks: views,
    survivor,
    pickem,
    props,
  };
}

// ---------------------------------------------------------------------------
// Making picks
// ---------------------------------------------------------------------------

async function requireEntrant(tx: Tx, pool: Pool | null, kind: PoolKind, userId: string): Promise<Pool> {
  if (!pool) throw new NotFoundError("Pool");
  if (pool.kind !== kind) throw new PoolError("invalid", "That pick does not belong to this kind of pool.");
  if (pool.status === "final" || pool.status === "cancelled") throw new PoolError("closed", "This pool is over.");
  // Row lock serialises one user's concurrent edits.
  const rows = await tx
    .select({ n: sql<number>`1` })
    .from(poolEntries)
    .where(and(eq(poolEntries.poolId, pool.id), eq(poolEntries.userId, userId)))
    .for("update");
  if (rows.length === 0) throw new PoolError("forbidden", "Join this pool to make picks.");
  return pool;
}

/**
 * Survivor: pick (or change) the one team to win this round. Only the entrant's active round, only
 * unstarted games, never a team used in an earlier round, never after the current pick's game started.
 */
export async function saveSurvivorPick(
  db: Db,
  i: { poolId: string; userId: string; eventId: string; side: SelectionSide; now: Date },
): Promise<void> {
  if (i.side !== "home" && i.side !== "away") throw new PoolError("invalid", "Pick a team to win.");
  await db.transaction(async (tx) => {
    await assertNotOnBreak(tx, i.userId, i.now); // self-set break (ADR 0010)
    const pool = await requireEntrant(tx, await getPoolIn(tx, i.poolId), "survivor", i.userId);
    const { rounds, entrants, pickRows, eventsById } = await loadPoolData(tx, pool);
    const state = computeSurvivor({
      rounds,
      entrants: entrants.map((e) => e.userId),
      picks: pickRows.map(toPoolPick),
      eventsById,
      now: i.now,
      poolEnded: i.now.getTime() >= pool.endsAt.getTime(),
    });
    const me = state.entrants.find((e) => e.userId === i.userId);
    if (!me || me.status === "eliminated") throw new PoolError("closed", "You are out of this pool, so there is nothing left to pick.");
    if (state.finished || !state.activeRoundKey) throw new PoolError("closed", "There is no round to pick right now.");
    const active = state.activeRoundKey;
    const event = eventsById.get(i.eventId);
    if (!event || roundKeyFor(pool.league, event.startsAt) !== active) {
      throw new PoolError("invalid", `Pick a game from ${roundLabel(pool.league, active)}.`);
    }
    if (!isEventOpen(event, i.now)) throw new PoolError("locked", "That game has already started or was cancelled.");
    const slotKey = `round:${active}`;
    const existing = pickRows.find((p) => p.userId === i.userId && p.slotKey === slotKey);
    const existingEvent = existing ? eventsById.get(existing.eventId) : undefined;
    if (existing && existingEvent && !isEventOpen(existingEvent, i.now)) {
      throw new PoolError("locked", "Your pick is locked because its game has started.");
    }
    const team = teamForSide(event, i.side);
    const used = me.history.filter((h) => h.roundKey !== active && h.team && h.status !== "cancelled").map((h) => h.team);
    if (used.includes(team)) throw new PoolError("invalid", `You already used ${team} in an earlier round.`);
    await tx
      .insert(poolPicks)
      .values({
        poolId: pool.id,
        userId: i.userId,
        roundKey: active,
        slotKey,
        eventId: event.id,
        marketType: "moneyline",
        side: i.side,
        team,
        pickedAt: i.now,
        updatedAt: i.now,
      })
      .onConflictDoUpdate({
        target: [poolPicks.poolId, poolPicks.userId, poolPicks.slotKey],
        set: { eventId: event.id, side: i.side, team, result: null, updatedAt: i.now },
      });
  });
}

async function getPoolIn(tx: Tx, id: string): Promise<Pool | null> {
  const [p] = await tx.select().from(pools).where(eq(pools.id, id)).limit(1);
  return p ?? null;
}

export interface PickemSubmission {
  eventId: string;
  side: SelectionSide;
  confidence?: number | null;
}

/**
 * Pick'em: replaces the entrant's picks for the unstarted games of one round. Started games keep
 * whatever pick they had. Spread lines are locked per pick: re-picking the same side keeps its line.
 */
export async function savePickemPicks(
  db: Db,
  i: { poolId: string; userId: string; roundKey: string; picks: PickemSubmission[]; now: Date },
): Promise<void> {
  await db.transaction(async (tx) => {
    await assertNotOnBreak(tx, i.userId, i.now); // self-set break (ADR 0010)
    const pool = await requireEntrant(tx, await getPoolIn(tx, i.poolId), "pickem", i.userId);
    const { rounds, pickRows } = await loadPoolData(tx, pool);
    const round = rounds.find((r) => r.key === i.roundKey);
    if (!round) throw new PoolError("invalid", "That round is not part of this pool.");
    const confidence = !!pool.options.confidence;
    const desired = new Map<string, PickemSubmission>();
    for (const p of i.picks) {
      if (p.side !== "home" && p.side !== "away") throw new PoolError("invalid", "Pick home or away.");
      if (!round.events.some((e) => e.id === p.eventId)) throw new PoolError("invalid", "That game is not in this round.");
      if (desired.has(p.eventId)) throw new PoolError("invalid", "Each game can only be picked once.");
      desired.set(p.eventId, p);
    }
    const mine = pickRows.filter((p) => p.userId === i.userId && p.roundKey === i.roundKey);
    const next: { eventId: string; side: SelectionSide; line: number | null; confidence: number | null; keep: boolean }[] = [];
    for (const event of round.events) {
      const ex = mine.find((p) => p.slotKey === `event:${event.id}`);
      if (!isEventOpen(event, i.now)) {
        if (ex) next.push({ eventId: event.id, side: ex.side, line: ex.line, confidence: ex.confidence, keep: true });
        continue;
      }
      const want = desired.get(event.id);
      if (!want) continue; // unpicked (or removed)
      let line: number | null;
      if (ex && ex.side === want.side && ex.line !== null) {
        line = ex.line;
      } else {
        const [row] = await tx
          .select({ line: selections.line })
          .from(selections)
          .innerJoin(markets, eq(markets.id, selections.marketId))
          .where(and(eq(markets.eventId, event.id), eq(markets.type, "spread"), eq(markets.status, "open"), eq(selections.side, want.side)));
        if (!row || row.line === null) throw new PoolError("invalid", `There is no spread line for ${event.awayTeam} at ${event.homeTeam} right now.`);
        line = row.line;
      }
      next.push({ eventId: event.id, side: want.side, line, confidence: confidence ? (want.confidence ?? null) : null, keep: false });
    }
    if (confidence) {
      if (next.some((p) => p.confidence === null)) throw new PoolError("invalid", "Give every pick a confidence number.");
      const err = validateConfidence(next.map((p) => p.confidence!), round.events.length);
      if (err) throw new PoolError("invalid", err);
    }
    await tx.delete(poolPicks).where(
      and(
        eq(poolPicks.poolId, pool.id),
        eq(poolPicks.userId, i.userId),
        eq(poolPicks.roundKey, i.roundKey),
        inArray(poolPicks.eventId, round.events.filter((e) => isEventOpen(e, i.now)).map((e) => e.id)),
      ),
    );
    for (const p of next.filter((n) => !n.keep)) {
      await tx.insert(poolPicks).values({
        poolId: pool.id,
        userId: i.userId,
        roundKey: i.roundKey,
        slotKey: `event:${p.eventId}`,
        eventId: p.eventId,
        marketType: "spread",
        side: p.side,
        line: p.line,
        confidence: p.confidence,
        pickedAt: i.now,
        updatedAt: i.now,
      });
    }
  });
}

/**
 * Prop pick'em: replaces the entrant's entry for a round with the given prop selections (2-6 count
 * for payout; fewer can be saved as a draft). The entry freezes once any of its games has started.
 */
export async function savePropPicks(
  db: Db,
  i: { poolId: string; userId: string; roundKey: string; selectionIds: string[]; now: Date },
): Promise<void> {
  const ids = [...new Set(i.selectionIds)];
  if (ids.length > PROP_ENTRY_MAX) throw new PoolError("invalid", `An entry can have at most ${PROP_ENTRY_MAX} picks.`);
  await db.transaction(async (tx) => {
    await assertNotOnBreak(tx, i.userId, i.now); // self-set break (ADR 0010)
    const pool = await requireEntrant(tx, await getPoolIn(tx, i.poolId), "prop_pickem", i.userId);
    const { rounds, pickRows, eventsById } = await loadPoolData(tx, pool);
    const round = rounds.find((r) => r.key === i.roundKey);
    if (!round) throw new PoolError("invalid", "That round is not part of this pool.");
    const mine = pickRows.filter((p) => p.userId === i.userId && p.roundKey === i.roundKey);
    const locked = propEntryLocked(mine.map((p) => eventsById.get(p.eventId)).filter((e): e is SportEvent => !!e), i.now);
    const ctx = await getSelectionsWithContext(tx as unknown as Db, ids);
    if (ctx.length !== ids.length) throw new PoolError("invalid", "One of those picks is no longer on the board.");
    if (locked) {
      // Frozen: re-saving the exact same entry is a harmless no-op, anything else is refused.
      const same =
        mine.length === ctx.length && ctx.every((c) => mine.some((p) => p.slotKey === `market:${c.market.id}` && p.side === c.selection.side));
      if (same) return;
      throw new PoolError("locked", "Your entry is locked because its first game has started.");
    }
    const markets_ = new Set<string>();
    const rows = ctx.map((c) => {
      const event = round.events.find((e) => e.id === c.event.id);
      if (!event) throw new PoolError("invalid", "Every pick must be a game in this round.");
      if (c.market.type !== "player_prop" || !c.market.propType || !c.market.playerName || c.selection.line === null) {
        throw new PoolError("invalid", "Only player over/unders can go in this pool.");
      }
      if (c.selection.side !== "over" && c.selection.side !== "under") throw new PoolError("invalid", "Pick over or under.");
      if (c.market.status !== "open" || !isEventOpen(event, i.now)) throw new PoolError("locked", `${c.market.playerName} is no longer available (game started or line pulled).`);
      if (markets_.has(c.market.id)) throw new PoolError("invalid", "Pick only one side of each player prop.");
      markets_.add(c.market.id);
      return { c, event };
    });
    await tx.delete(poolPicks).where(and(eq(poolPicks.poolId, pool.id), eq(poolPicks.userId, i.userId), eq(poolPicks.roundKey, i.roundKey)));
    for (const { c } of rows) {
      await tx.insert(poolPicks).values({
        poolId: pool.id,
        userId: i.userId,
        roundKey: i.roundKey,
        slotKey: `market:${c.market.id}`,
        eventId: c.event.id,
        marketType: "player_prop",
        side: c.selection.side,
        line: c.selection.line,
        propType: c.market.propType,
        playerName: c.market.playerName,
        pickedAt: i.now,
        updatedAt: i.now,
      });
    }
  });
}

// ---------------------------------------------------------------------------
// Tick: grade picks, advance and finalize pools. Idempotent.
// ---------------------------------------------------------------------------

/** Persists the grade of every ungraded pick whose game is decided. Returns picks graded. */
export async function gradePoolPicks(db: Db): Promise<number> {
  const rows = await db
    .select({ pick: poolPicks, event: events })
    .from(poolPicks)
    .innerJoin(events, eq(events.id, poolPicks.eventId))
    .innerJoin(pools, eq(pools.id, poolPicks.poolId))
    .where(and(isNull(poolPicks.result), inArray(events.status, ["final", "cancelled"]), inArray(pools.status, ["open", "live"])));
  let n = 0;
  for (const { pick, event } of rows) {
    const result = gradePoolPick(toPoolPick(pick), toSportEvent(event));
    if (result === null) continue; // e.g. prop stats not in yet
    await db.update(poolPicks).set({ result }).where(and(eq(poolPicks.id, pick.id), isNull(poolPicks.result)));
    n++;
  }
  return n;
}

/** Rank for survivors: winners 1, then by how late they were eliminated; equal rounds share a rank. */
function survivorRanks(state: SurvivorState): Map<string, { rank: number; score: number; won: boolean }> {
  const key = (e: SurvivorState["entrants"][number]) => (e.status === "winner" ? "~" : (e.eliminatedRound ?? "~"));
  const out = new Map<string, { rank: number; score: number; won: boolean }>();
  for (const e of state.entrants) {
    const better = state.entrants.filter((o) => key(o) > key(e)).length;
    out.set(e.userId, {
      rank: better + 1,
      score: e.history.filter((h) => h.status === "survived" || h.status === "cancelled").length,
      won: e.status === "winner",
    });
  }
  return out;
}

/** Writes final standings and marks the pool final. Idempotent: returns false if it was already final/cancelled. */
async function finalizePool(db: Db, pool: Pool, results: Map<string, { rank: number; score: number; won: boolean }>, now: Date): Promise<boolean> {
  return db.transaction(async (tx) => {
    // Row lock: a concurrent finalizer waits here, then sees 'final' and leaves the standings alone.
    const [locked] = await tx.select({ status: pools.status }).from(pools).where(eq(pools.id, pool.id)).for("update");
    if (!locked || locked.status === "final" || locked.status === "cancelled") return false;
    for (const [userId, r] of results) {
      await tx
        .update(poolEntries)
        .set({ finalRank: r.rank, finalScore: r.score, won: r.won })
        .where(and(eq(poolEntries.poolId, pool.id), eq(poolEntries.userId, userId)));
    }
    await tx.update(pools).set({ status: "final", finalizedAt: now }).where(eq(pools.id, pool.id));
    return true;
  });
}

/**
 * Advances every open/live pool: open -> live at startsAt, and finalizes pools whose outcome is
 * decided (survivor: a winner/co-winners exist; pick'em / props: the window is over and every game
 * and pick is graded). Safe to run repeatedly. Returns pools finalized.
 */
export async function tickPools(db: Db, now: Date): Promise<number> {
  return (await tickPoolsDetailed(db, now)).finalized;
}

export interface PoolTickDetail {
  finalized: number;
  /** Survivor entrants currently eliminated, with the round (callers notify once; dedupe keys make repeats no-ops). */
  eliminations: { poolId: string; poolName: string; userId: string; roundKey: string; roundNo: number }[];
  /** Survivor entrants that survived a resolved round. */
  survivals: { poolId: string; poolName: string; userId: string; roundKey: string; roundNo: number }[];
  /** Pools finalized by this run with every entrant's result. */
  finals: { poolId: string; poolName: string; results: { userId: string; rank: number; won: boolean }[] }[];
}

/** tickPools plus what happened, for notifications. */
export async function tickPoolsDetailed(db: Db, now: Date): Promise<PoolTickDetail> {
  const detail: PoolTickDetail = { finalized: 0, eliminations: [], survivals: [], finals: [] };
  await gradePoolPicks(db);
  const active = await db.select().from(pools).where(inArray(pools.status, ["open", "live"]));
  for (const pool of active) {
    const clock = poolStatusAt(pool.status, pool.startsAt, now);
    if (clock !== pool.status) await db.update(pools).set({ status: clock }).where(and(eq(pools.id, pool.id), eq(pools.status, pool.status)));
    if (clock !== "live") continue;
    const { rounds, entrants, pickRows, eventsById } = await loadPoolData(db, pool);
    const ids = entrants.map((e) => e.userId);
    const picks = pickRows.map(toPoolPick);
    const ended = now.getTime() >= pool.endsAt.getTime();
    const allDecided = [...eventsById.values()].every((e) => e.status === "final" || e.status === "cancelled");
    if (pool.kind === "survivor") {
      const state = computeSurvivor({ rounds, entrants: ids, picks, eventsById, now, poolEnded: ended });
      const roundNo = (key: string) => rounds.findIndex((r) => r.key === key) + 1;
      for (const e of state.entrants) {
        for (const h of e.history) {
          if (h.status === "survived") detail.survivals.push({ poolId: pool.id, poolName: pool.name, userId: e.userId, roundKey: h.roundKey, roundNo: roundNo(h.roundKey) });
        }
        if (e.status === "eliminated" && e.eliminatedRound) {
          detail.eliminations.push({ poolId: pool.id, poolName: pool.name, userId: e.userId, roundKey: e.eliminatedRound, roundNo: roundNo(e.eliminatedRound) });
        }
      }
      if (state.finished) {
        const ranks = survivorRanks(state);
        if (await finalizePool(db, pool, ranks, now)) {
          detail.finalized++;
          detail.finals.push({ poolId: pool.id, poolName: pool.name, results: [...ranks].map(([userId, r]) => ({ userId, rank: r.rank, won: r.won })) });
        }
      } else if (ended && allDecided && ids.length === 0) {
        if (await finalizePool(db, pool, new Map(), now)) detail.finalized++;
      }
      continue;
    }
    if (!ended || !allDecided) continue;
    if (pickRows.some((p) => p.result === null)) continue;
    const rows: { userId: string; rank: number; score: number }[] =
      pool.kind === "pickem"
        ? computePickemStandings({ entrants: ids, picks, eventsById, confidence: !!pool.options.confidence }).overall
        : computePropStandings({ entrants: ids, picks, eventsById, now }).overall;
    const results = new Map(rows.map((r) => [r.userId, { rank: r.rank, score: r.score, won: r.rank === 1 && r.score > 0 }]));
    if (await finalizePool(db, pool, results, now)) {
      detail.finalized++;
      detail.finals.push({ poolId: pool.id, poolName: pool.name, results: [...results].map(([userId, r]) => ({ userId, rank: r.rank, won: r.won })) });
    }
  }
  return detail;
}

/** Pool wins (finished pools) for a profile or achievements. */
export async function countPoolWins(db: Db, userId: string): Promise<number> {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(poolEntries)
    .where(and(eq(poolEntries.userId, userId), isNotNull(poolEntries.won), eq(poolEntries.won, true)));
  return r?.n ?? 0;
}
