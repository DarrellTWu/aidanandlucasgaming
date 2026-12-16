// Social loops: follows, share-open-picks setting, bet visibility, tail/fade counts, activity feed, reactions.
import {
  REACTION_KINDS,
  type ActivityKind,
  type ReactionKind,
  type ReactionTarget,
} from "@alg/core";
import { and, desc, eq, inArray, lt, ne, or, sql } from "drizzle-orm";
import type { Db } from "../client";
import { activity, bets, contestEntries, contests, follows, reactions, user } from "../schema";
import { attachLegs, type BetWithLegs } from "./bets";

const rowsOf = <T>(res: unknown): T[] => (Array.isArray(res) ? res : (res as { rows: T[] }).rows) as T[];

// ---------------------------------------------------------------------------
// Follows
// ---------------------------------------------------------------------------

/** Idempotent. Returns true when a new follow was created; following yourself is a no-op (false). */
export async function followUser(db: Db, followerId: string, followeeId: string): Promise<boolean> {
  if (followerId === followeeId) return false;
  const rows = await db.insert(follows).values({ followerId, followeeId }).onConflictDoNothing().returning({ f: follows.followerId });
  return rows.length > 0;
}

export async function unfollowUser(db: Db, followerId: string, followeeId: string): Promise<boolean> {
  const rows = await db
    .delete(follows)
    .where(and(eq(follows.followerId, followerId), eq(follows.followeeId, followeeId)))
    .returning({ f: follows.followerId });
  return rows.length > 0;
}

export async function isFollowing(db: Db, followerId: string, followeeId: string): Promise<boolean> {
  const [r] = await db
    .select({ n: sql<number>`1` })
    .from(follows)
    .where(and(eq(follows.followerId, followerId), eq(follows.followeeId, followeeId)))
    .limit(1);
  return !!r;
}

export async function getFollowCounts(db: Db, userId: string): Promise<{ following: number; followers: number }> {
  const [[following], [followers]] = await Promise.all([
    db.select({ n: sql<number>`count(*)::int` }).from(follows).where(eq(follows.followerId, userId)),
    db.select({ n: sql<number>`count(*)::int` }).from(follows).where(eq(follows.followeeId, userId)),
  ]);
  return { following: following?.n ?? 0, followers: followers?.n ?? 0 };
}

/** Players the user follows (newest first), for the Social > Following list. */
export async function listFollowing(db: Db, userId: string): Promise<{ userId: string; displayName: string }[]> {
  const rows = await db
    .select({ userId: user.id, displayName: user.displayName })
    .from(follows)
    .innerJoin(user, eq(user.id, follows.followeeId))
    .where(eq(follows.followerId, userId))
    .orderBy(desc(follows.createdAt));
  return rows.map((r) => ({ userId: r.userId, displayName: r.displayName }));
}

// ---------------------------------------------------------------------------
// Sharing open picks (opt-in, default off)
// ---------------------------------------------------------------------------

export async function setShareOpenPicks(db: Db, userId: string, share: boolean): Promise<void> {
  await db.update(user).set({ shareOpenPicks: share }).where(eq(user.id, userId));
}

export async function getShareOpenPicks(db: Db, userId: string): Promise<boolean> {
  const [r] = await db.select({ s: user.shareOpenPicks }).from(user).where(eq(user.id, userId));
  return r?.s ?? false;
}

/** Do the two users share at least one group? */
export async function shareAGroup(db: Db, a: string, b: string): Promise<boolean> {
  const res = await db.execute(sql`
    select 1 as x from group_members g1 join group_members g2 on g1.group_id = g2.group_id
    where g1.user_id = ${a} and g2.user_id = ${b} limit 1
  `);
  return rowsOf(res).length > 0;
}

/**
 * Who may see a bet. Settled bets are public (profiles, share pages). Open bets are private to
 * their owner, except season bets of a user who turned on "share my open picks", which their
 * group co-members may also see. Contest picks are never shared this way.
 */
export async function canViewBet(
  db: Db,
  viewerId: string | null,
  bet: { userId: string; status: string; contestId: string | null },
): Promise<boolean> {
  if (bet.status !== "open") return true;
  if (!viewerId) return false;
  if (viewerId === bet.userId) return true;
  if (bet.contestId) return false;
  if (!(await getShareOpenPicks(db, bet.userId))) return false;
  return shareAGroup(db, viewerId, bet.userId);
}

export interface SharedOpenBet extends BetWithLegs {
  displayName: string;
}

/** Open season bets that group co-members of the viewer chose to share (newest first). */
export async function listSharedOpenBets(
  db: Db,
  viewerId: string,
  opts: { authorId?: string; groupId?: string; limit?: number } = {},
): Promise<SharedOpenBet[]> {
  const inGroup = opts.groupId
    ? sql`${bets.userId} in (select gm.user_id from group_members gm where gm.group_id = ${opts.groupId})`
    : sql`${bets.userId} in (select g2.user_id from group_members g1 join group_members g2 on g1.group_id = g2.group_id where g1.user_id = ${viewerId})`;
  const rows = await db
    .select({ bet: bets, displayName: user.displayName })
    .from(bets)
    .innerJoin(user, eq(user.id, bets.userId))
    .where(
      and(
        eq(bets.status, "open"),
        sql`${bets.contestId} is null`,
        eq(user.shareOpenPicks, true),
        ne(bets.userId, viewerId),
        opts.authorId ? eq(bets.userId, opts.authorId) : undefined,
        inGroup,
      ),
    )
    .orderBy(desc(bets.placedAt), desc(bets.id))
    .limit(opts.limit ?? 20);
  const withLegs = await attachLegs(db, rows.map((r) => r.bet));
  return withLegs.map((b, i) => ({ ...b, displayName: rows[i]!.displayName }));
}

// ---------------------------------------------------------------------------
// Tail / fade counts
// ---------------------------------------------------------------------------

/** Distinct people who tailed / faded each bet. Bets nobody copied are absent from the map. */
export async function getTailCounts(db: Db, betIds: string[]): Promise<Map<string, { tailed: number; faded: number }>> {
  const out = new Map<string, { tailed: number; faded: number }>();
  if (betIds.length === 0) return out;
  const rows = await db
    .select({
      from: bets.tailedFromBetId,
      mode: bets.tailMode,
      n: sql<number>`count(distinct ${bets.userId})::int`,
    })
    .from(bets)
    .where(inArray(bets.tailedFromBetId, betIds))
    .groupBy(bets.tailedFromBetId, bets.tailMode);
  for (const r of rows) {
    if (!r.from) continue;
    const c = out.get(r.from) ?? { tailed: 0, faded: 0 };
    if (r.mode === "fade") c.faded += r.n;
    else c.tailed += r.n;
    out.set(r.from, c);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Activity feed
// ---------------------------------------------------------------------------

export interface ActivityInput {
  actorId: string;
  kind: ActivityKind;
  /** Unique idempotency key */
  key: string;
  groupId?: string | null;
  payload: Record<string, unknown>;
  occurredAt: Date;
}

/** Idempotent on `key`. Returns true when a new row was written. */
export async function recordActivity(db: Db, input: ActivityInput): Promise<boolean> {
  const rows = await db
    .insert(activity)
    .values({
      actorId: input.actorId,
      kind: input.kind,
      key: input.key,
      groupId: input.groupId ?? null,
      payload: input.payload,
      occurredAt: input.occurredAt,
    })
    .onConflictDoNothing({ target: activity.key })
    .returning({ id: activity.id });
  return rows.length > 0;
}

export interface ActivityRow {
  id: string;
  actorId: string;
  actorName: string;
  kind: ActivityKind;
  groupId: string | null;
  payload: Record<string, unknown>;
  occurredAt: Date;
}

/** People whose activity the viewer sees: followees plus members of the viewer's groups (excluding the viewer). */
const visibleActors = (viewerId: string) => sql`${activity.actorId} in (
  select ${follows.followeeId} from ${follows} where ${follows.followerId} = ${viewerId}
  union
  select g2.user_id from group_members g1 join group_members g2 on g1.group_id = g2.group_id where g1.user_id = ${viewerId}
)`;
const visibleGroupScope = (viewerId: string) =>
  sql`(${activity.groupId} is null or ${activity.groupId} in (select gm.group_id from group_members gm where gm.user_id = ${viewerId}))`;

const toRow = (r: { a: typeof activity.$inferSelect; actorName: string }): ActivityRow => ({
  id: r.a.id,
  actorId: r.a.actorId,
  actorName: r.actorName,
  kind: r.a.kind,
  groupId: r.a.groupId,
  payload: r.a.payload,
  occurredAt: r.a.occurredAt,
});

/**
 * The viewer's feed, newest first, keyset-paginated: pass the previous page's `next` as `cursor`.
 * Only settled information is ever written to `activity`, so nothing here leaks an open pick.
 */
export async function getFeedPage(
  db: Db,
  viewerId: string,
  opts: { cursor?: { occurredAt: Date; id: string } | null; limit?: number } = {},
): Promise<{ items: ActivityRow[]; next: { occurredAt: Date; id: string } | null }> {
  const limit = Math.min(Math.max(opts.limit ?? 20, 1), 100);
  const c = opts.cursor;
  const rows = await db
    .select({ a: activity, actorName: user.displayName })
    .from(activity)
    .innerJoin(user, eq(user.id, activity.actorId))
    .where(
      and(
        ne(activity.actorId, viewerId),
        visibleActors(viewerId),
        visibleGroupScope(viewerId),
        c ? or(lt(activity.occurredAt, c.occurredAt), and(eq(activity.occurredAt, c.occurredAt), lt(activity.id, c.id))) : undefined,
      ),
    )
    .orderBy(desc(activity.occurredAt), desc(activity.id))
    .limit(limit + 1);
  const items = rows.slice(0, limit).map(toRow);
  const last = items[items.length - 1];
  return { items, next: rows.length > limit && last ? { occurredAt: last.occurredAt, id: last.id } : null };
}

/** One feed item if the viewer is allowed to see it (reactions use this as their access check). */
export async function getVisibleActivity(db: Db, viewerId: string, activityId: string): Promise<ActivityRow | null> {
  const [r] = await db
    .select({ a: activity, actorName: user.displayName })
    .from(activity)
    .innerJoin(user, eq(user.id, activity.actorId))
    .where(and(eq(activity.id, activityId), or(eq(activity.actorId, viewerId), and(visibleActors(viewerId), visibleGroupScope(viewerId)))))
    .limit(1);
  return r ? toRow(r) : null;
}

// ---------------------------------------------------------------------------
// Reactions
// ---------------------------------------------------------------------------

export interface ReactionSummary {
  counts: Record<ReactionKind, number>;
  mine: ReactionKind | null;
}

const emptyCounts = (): Record<ReactionKind, number> => ({ fire: 0, clap: 0, laugh: 0, ice: 0 });

/**
 * Sets the user's single reaction on an item. Picking the kind you already have removes it; picking
 * a different one replaces it. The caller checks the user may see the item.
 */
export async function toggleReaction(
  db: Db,
  userId: string,
  targetType: ReactionTarget,
  targetId: string,
  kind: ReactionKind,
): Promise<ReactionKind | null> {
  if (!REACTION_KINDS.includes(kind)) throw new RangeError("unknown reaction");
  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(reactions)
      .where(and(eq(reactions.userId, userId), eq(reactions.targetType, targetType), eq(reactions.targetId, targetId)))
      .for("update");
    if (existing?.kind === kind) {
      await tx
        .delete(reactions)
        .where(and(eq(reactions.userId, userId), eq(reactions.targetType, targetType), eq(reactions.targetId, targetId)));
      return null;
    }
    await tx
      .insert(reactions)
      .values({ userId, targetType, targetId, kind })
      .onConflictDoUpdate({ target: [reactions.userId, reactions.targetType, reactions.targetId], set: { kind, createdAt: new Date() } });
    return kind;
  });
}

export async function getReactionSummaries(
  db: Db,
  targetType: ReactionTarget,
  targetIds: string[],
  viewerId: string | null,
): Promise<Map<string, ReactionSummary>> {
  const out = new Map<string, ReactionSummary>();
  for (const id of targetIds) out.set(id, { counts: emptyCounts(), mine: null });
  if (targetIds.length === 0) return out;
  const rows = await db
    .select({ targetId: reactions.targetId, kind: reactions.kind, userId: reactions.userId })
    .from(reactions)
    .where(and(eq(reactions.targetType, targetType), inArray(reactions.targetId, targetIds)));
  for (const r of rows) {
    const s = out.get(r.targetId);
    if (!s) continue;
    s.counts[r.kind]++;
    if (viewerId && r.userId === viewerId) s.mine = r.kind;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Finished contests (for feed items and achievements)
// ---------------------------------------------------------------------------

export interface ContestOutcome {
  id: string;
  kind: "duel" | "tournament";
  name: string;
  groupId: string | null;
  winnerUserId: string | null;
  finalizedAt: Date;
  entries: { userId: string; displayName: string; finalRank: number | null; played: boolean; ratingBefore: number | null }[];
}

/** A final contest with each entrant's recorded result; null if it is not final yet. */
export async function getContestOutcome(db: Db, contestId: string): Promise<ContestOutcome | null> {
  const [c] = await db.select().from(contests).where(and(eq(contests.id, contestId), eq(contests.status, "final")));
  if (!c) return null;
  const entries = await db
    .select({
      userId: contestEntries.userId,
      displayName: user.displayName,
      finalRank: contestEntries.finalRank,
      played: contestEntries.played,
      ratingBefore: contestEntries.ratingBefore,
    })
    .from(contestEntries)
    .innerJoin(user, eq(user.id, contestEntries.userId))
    .where(eq(contestEntries.contestId, contestId));
  return {
    id: c.id,
    kind: c.kind,
    name: c.name,
    groupId: c.groupId,
    winnerUserId: c.winnerUserId,
    finalizedAt: c.finalizedAt ?? c.endsAt,
    entries: entries.map((e) => ({ ...e, played: e.played ?? false })),
  };
}
