// Progression repository: the XP ledger, equipped cosmetics, fandom picks, quest facts (ADR 0011).
import {
  AVATARS,
  DEFAULT_COSMETICS,
  FRAMES,
  TITLES,
  canEquip,
  dayIdFor,
  emptyQuestFacts,
  fandomSlots,
  levelForXp,
  levelProgress,
  unlocksAtLevel,
  type CosmeticKind,
  type League,
  type LevelProgress,
  type QuestFacts,
} from "@alg/core";
import { and, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "../client";
import { bracketEntries, contestEntries, groupMembers, poolEntries, userFandom, userMainSport, userOnboarding, userProfileCosmetics, xpEntries } from "../schema";
import { notify } from "./notifications";
import { getMainSports } from "./streaks-missions";

const rowsOf = <T>(res: unknown): T[] => (Array.isArray(res) ? res : (res as { rows: T[] }).rows) as T[];

// --- XP ledger -----------------------------------------------------------------------------------

export interface XpAward {
  userId: string;
  amount: number;
  reason: string;
  ref?: string | null;
  /** New York day id for daily caps; defaults to the day of `now`. */
  day?: string | null;
  /** Unique per (user, event): a repeat award is a no-op. */
  dedupeKey: string;
  now?: Date;
}

export interface XpAwardResult {
  awarded: boolean;
  total: number;
  level: number;
  /** Level before this award, when it was awarded */
  previousLevel: number;
}

export async function getXpTotal(db: Db, userId: string): Promise<number> {
  const [r] = await db.select({ n: sql<number>`coalesce(sum(${xpEntries.amount}), 0)::int` }).from(xpEntries).where(eq(xpEntries.userId, userId));
  return r?.n ?? 0;
}

export async function getXpTotals(db: Db, userIds: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (userIds.length === 0) return out;
  const rows = await db
    .select({ userId: xpEntries.userId, n: sql<number>`sum(${xpEntries.amount})::int` })
    .from(xpEntries)
    .where(inArray(xpEntries.userId, userIds))
    .groupBy(xpEntries.userId);
  for (const r of rows) out.set(r.userId, r.n);
  return out;
}

export async function getLevelProgress(db: Db, userId: string): Promise<LevelProgress> {
  return levelProgress(await getXpTotal(db, userId));
}

/**
 * Appends one ledger entry (idempotent by dedupe key) in a transaction and, when it crosses a level,
 * emits a `level_up` notification afterwards. Throws on database errors; use `awardXpSafe` from event paths.
 */
export async function awardXp(db: Db, a: XpAward): Promise<XpAwardResult> {
  if (!Number.isInteger(a.amount) || a.amount <= 0) throw new Error("XP award must be a positive integer");
  const now = a.now ?? new Date();
  const out = await db.transaction(async (tx) => {
    const inserted = await tx
      .insert(xpEntries)
      .values({ userId: a.userId, amount: a.amount, reason: a.reason, ref: a.ref ?? null, day: a.day ?? dayIdFor(now), dedupeKey: a.dedupeKey, createdAt: now })
      .onConflictDoNothing()
      .returning({ id: xpEntries.id });
    const [t] = await tx.select({ n: sql<number>`coalesce(sum(${xpEntries.amount}), 0)::int` }).from(xpEntries).where(eq(xpEntries.userId, a.userId));
    const total = t?.n ?? 0;
    const awarded = inserted.length > 0;
    return { awarded, total, level: levelForXp(total), previousLevel: levelForXp(awarded ? total - a.amount : total) };
  });
  if (out.awarded && out.level > out.previousLevel) {
    const unlocks = unlocksAtLevel(out.level).map((u) => u.label);
    await notify(db, {
      userId: a.userId,
      kind: "level_up",
      payload: { level: out.level, unlocks: unlocks.length ? `New: ${unlocks.join(", ")}.` : "Keep going. New cosmetics unlock as you level." },
      href: "/me/locker",
      dedupeKey: `level:${out.level}`,
      createdAt: now,
    });
  }
  return out;
}

/** An XP award must never fail the action behind it. */
export async function awardXpSafe(db: Db, a: XpAward): Promise<XpAwardResult | null> {
  try {
    return await awardXp(db, a);
  } catch (e) {
    console.error("[xp] award failed", a.reason, e);
    return null;
  }
}

/** Awards counted so far for one reason on one day (daily caps). */
export async function countXpEntries(db: Db, userId: string, reason: string, day: string): Promise<number> {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(xpEntries)
    .where(and(eq(xpEntries.userId, userId), eq(xpEntries.reason, reason), eq(xpEntries.day, day)));
  return r?.n ?? 0;
}

export async function countQuestAwards(db: Db, userId: string): Promise<number> {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(xpEntries).where(and(eq(xpEntries.userId, userId), eq(xpEntries.reason, "quest")));
  return r?.n ?? 0;
}

/** Latest bet, pool entry or competition entry time, for the "first action of the day" award. */
export async function latestPlayAt(db: Db, userId: string): Promise<Date | null> {
  const rows = rowsOf<{ t: string | Date | null }>(
    await db.execute(sql`
      select max(t) as t from (
        select max(placed_at) as t from bets where user_id = ${userId}
        union all select max(joined_at) from contest_entries where user_id = ${userId}
        union all select max(joined_at) from pool_entries where user_id = ${userId}
      ) x
    `),
  );
  const t = rows[0]?.t;
  return t ? new Date(t) : null;
}

// --- Quest facts ---------------------------------------------------------------------------------

export async function getQuestFacts(db: Db, userId: string): Promise<QuestFacts & { dismissed: boolean }> {
  const facts = emptyQuestFacts();
  const [flags] = await db.select().from(userOnboarding).where(eq(userOnboarding.userId, userId));
  const legCounts = rowsOf<{ legs: number; n: number }>(
    await db.execute(sql`
      select l.c::int as legs, count(*)::int as n from (
        select b.id, count(bl.id) as c from bets b join bet_legs bl on bl.bet_id = b.id
        where b.user_id = ${userId} group by b.id
      ) l group by l.c
    `),
  );
  for (const r of legCounts) {
    facts.bets += r.n;
    if (r.legs > 1) facts.multiLegBets += r.n;
  }
  const count = async (q: Promise<{ n: number }[]>) => (await q)[0]?.n ?? 0;
  facts.groups = await count(db.select({ n: sql<number>`count(*)::int` }).from(groupMembers).where(eq(groupMembers.userId, userId)));
  facts.mainPicked = (await count(db.select({ n: sql<number>`count(*)::int` }).from(userMainSport).where(eq(userMainSport.userId, userId)))) > 0;
  facts.fandomPicks = await count(db.select({ n: sql<number>`count(*)::int` }).from(userFandom).where(eq(userFandom.userId, userId)));
  const c1 = await count(db.select({ n: sql<number>`count(*)::int` }).from(contestEntries).where(eq(contestEntries.userId, userId)));
  const c2 = await count(db.select({ n: sql<number>`count(*)::int` }).from(poolEntries).where(eq(poolEntries.userId, userId)));
  const c3 = await count(db.select({ n: sql<number>`count(*)::int` }).from(bracketEntries).where(eq(bracketEntries.userId, userId)));
  facts.competitionEntries = c1 + c2 + c3;
  facts.readOddsGuide = flags?.oddsGuideReadAt != null;
  facts.leaderboardVisited = flags?.leaderboardVisitedAt != null;
  return { ...facts, dismissed: flags?.checklistDismissedAt != null };
}

export async function markLeaderboardVisited(db: Db, userId: string, now: Date): Promise<void> {
  await db
    .insert(userOnboarding)
    .values({ userId, leaderboardVisitedAt: now })
    .onConflictDoUpdate({
      target: userOnboarding.userId,
      set: { leaderboardVisitedAt: sql`coalesce(${userOnboarding.leaderboardVisitedAt}, ${now.toISOString()}::timestamptz)` },
    });
}

export async function getLevelSeen(db: Db, userId: string): Promise<number> {
  const [r] = await db.select({ n: userOnboarding.levelSeen }).from(userOnboarding).where(eq(userOnboarding.userId, userId));
  return r?.n ?? 1;
}

/** Records that the player has seen the level-up sheet for `level` (never goes backwards). */
export async function setLevelSeen(db: Db, userId: string, level: number): Promise<void> {
  await db
    .insert(userOnboarding)
    .values({ userId, levelSeen: level })
    .onConflictDoUpdate({ target: userOnboarding.userId, set: { levelSeen: sql`greatest(${userOnboarding.levelSeen}, ${level})` } });
}

// --- Fandom ----------------------------------------------------------------------------------------

export interface FandomRow {
  league: League;
  teamId: string;
}

export async function getFandom(db: Db, userId: string): Promise<FandomRow[]> {
  return db
    .select({ league: userFandom.league, teamId: userFandom.teamId })
    .from(userFandom)
    .where(eq(userFandom.userId, userId))
    .orderBy(userFandom.pickedAt, userFandom.league);
}

/** One favourite per league; picking again replaces it (and keeps its position). */
export async function setFandomPick(db: Db, userId: string, league: League, teamId: string, now: Date): Promise<void> {
  await db
    .insert(userFandom)
    .values({ userId, league, teamId, pickedAt: now })
    .onConflictDoUpdate({ target: [userFandom.userId, userFandom.league], set: { teamId } });
}

export async function clearFandomPick(db: Db, userId: string, league: League): Promise<void> {
  await db.delete(userFandom).where(and(eq(userFandom.userId, userId), eq(userFandom.league, league)));
}

// --- Cosmetics -------------------------------------------------------------------------------------

export interface EquippedCosmetics {
  avatar: string;
  frame: string;
  title: string;
  skin: string;
}

export async function getCosmetics(db: Db, userId: string): Promise<EquippedCosmetics> {
  const [r] = await db.select().from(userProfileCosmetics).where(eq(userProfileCosmetics.userId, userId));
  return {
    avatar: r?.avatar ?? DEFAULT_COSMETICS.avatar,
    frame: r?.frame ?? DEFAULT_COSMETICS.frame,
    title: r?.title ?? DEFAULT_COSMETICS.title,
    skin: r?.skin ?? DEFAULT_COSMETICS.skin,
  };
}

/** Equips one cosmetic if the player's level allows it. Returns false when it is unknown or still locked. */
export async function equipCosmetic(db: Db, userId: string, kind: CosmeticKind, id: string): Promise<boolean> {
  const level = levelForXp(await getXpTotal(db, userId));
  if (!canEquip(kind, id, level)) return false;
  await db
    .insert(userProfileCosmetics)
    .values({ userId, [kind]: id })
    .onConflictDoUpdate({ target: userProfileCosmetics.userId, set: { [kind]: id } });
  return true;
}

// --- Flair (what a name needs to render, for many users at once) ------------------------------------------

export interface FlairRow {
  level: number;
  avatar: string;
  frame: string;
  /** Title name, null for the default "Newcomer" (not worth showing everywhere) */
  titleId: string | null;
  /** Shown badges only (slots by level), in pick order */
  fandom: { league: League; teamId: string }[];
  /** Main sport, when picked */
  main: League | null;
}

export async function getFlairMany(db: Db, userIds: string[]): Promise<Map<string, FlairRow>> {
  const out = new Map<string, FlairRow>();
  const ids = [...new Set(userIds)];
  if (ids.length === 0) return out;
  const [totals, cos, fan, mains] = await Promise.all([
    getXpTotals(db, ids),
    db.select().from(userProfileCosmetics).where(inArray(userProfileCosmetics.userId, ids)),
    db.select().from(userFandom).where(inArray(userFandom.userId, ids)).orderBy(userFandom.pickedAt, userFandom.league),
    getMainSports(db, ids),
  ]);
  const cosBy = new Map(cos.map((c) => [c.userId, c]));
  const fanBy = new Map<string, FlairRow["fandom"]>();
  for (const f of fan) fanBy.set(f.userId, [...(fanBy.get(f.userId) ?? []), { league: f.league, teamId: f.teamId }]);
  for (const id of ids) {
    const level = levelForXp(totals.get(id) ?? 0);
    const c = cosBy.get(id);
    const avatar = c?.avatar && AVATARS.some((a) => a.id === c.avatar) ? c.avatar : DEFAULT_COSMETICS.avatar;
    const frame = c?.frame && FRAMES.some((f) => f.id === c.frame) ? c.frame : DEFAULT_COSMETICS.frame;
    const title = c?.title && TITLES.some((t) => t.id === c.title) && c.title !== DEFAULT_COSMETICS.title ? c.title : null;
    out.set(id, { level, avatar, frame, titleId: title, fandom: (fanBy.get(id) ?? []).slice(0, fandomSlots(level)), main: mains.get(id) ?? null });
  }
  return out;
}

