import { randomInt } from "node:crypto";
import { and, asc, eq, sql } from "drizzle-orm";
import type { Db } from "../client";
import { groupMembers, groups, user } from "../schema";
import { NotFoundError } from "./errors";
import { getLeaderboardRows, type LeaderboardRow } from "./leaderboard";

export const MAX_GROUPS_PER_USER = 50;
export const MAX_MEMBERS_PER_GROUP = 500;
export const GROUP_NAME_MAX = 40;
export const INVITE_CODE_LENGTH = 10;
// No 0/O/1/l/I lookalikes.
const CODE_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";

export type Group = typeof groups.$inferSelect;

export class GroupLimitError extends Error {
  constructor(
    public readonly kind: "user_groups" | "group_members",
    public readonly limit: number,
  ) {
    super(
      kind === "user_groups"
        ? `You can be in at most ${limit} groups.`
        : `This group is full (${limit} members).`,
    );
    this.name = "GroupLimitError";
  }
}

export class InvalidGroupNameError extends Error {
  constructor() {
    super(`Group name must be 1-${GROUP_NAME_MAX} characters.`);
    this.name = "InvalidGroupNameError";
  }
}

export function generateInviteCode(): string {
  let s = "";
  for (let i = 0; i < INVITE_CODE_LENGTH; i++) s += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return s;
}

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

async function countUserGroups(tx: Tx | Db, userId: string): Promise<number> {
  const [r] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(groupMembers)
    .where(eq(groupMembers.userId, userId));
  return r?.n ?? 0;
}

/** Creates a group; the owner joins automatically. */
export async function createGroup(db: Db, input: { name: string; ownerId: string }): Promise<Group> {
  const name = input.name.trim();
  if (name.length < 1 || name.length > GROUP_NAME_MAX) throw new InvalidGroupNameError();

  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      return await db.transaction(async (tx) => {
        // Serialize per-user membership checks.
        await tx.execute(sql`select 1 from "user" where id = ${input.ownerId} for update`);
        if ((await countUserGroups(tx, input.ownerId)) >= MAX_GROUPS_PER_USER) {
          throw new GroupLimitError("user_groups", MAX_GROUPS_PER_USER);
        }
        const [g] = await tx
          .insert(groups)
          .values({ name, ownerId: input.ownerId, inviteCode: generateInviteCode() })
          .returning();
        await tx.insert(groupMembers).values({ groupId: g!.id, userId: input.ownerId });
        return g!;
      });
    } catch (e) {
      // Astronomically unlikely invite-code collision: retry with a fresh code.
      if (/invite_code|groups_invite_code_unique/i.test(String((e as Error)?.message)) ||
          /invite_code|groups_invite_code_unique/i.test(String((e as { cause?: Error })?.cause?.message))) continue;
      throw e;
    }
  }
  throw new Error("Could not generate a unique invite code.");
}

export async function getGroupByInviteCode(db: Db, code: string): Promise<Group | null> {
  const [g] = await db.select().from(groups).where(eq(groups.inviteCode, code.trim().toLowerCase())).limit(1);
  return g ?? null;
}

/**
 * Joins the group with this invite code. Idempotent: already a member -> no change.
 * Throws NotFoundError for an unknown code, GroupLimitError when a cap is hit.
 */
export async function joinGroupByCode(
  db: Db,
  userId: string,
  code: string,
): Promise<{ group: Group; joined: boolean }> {
  return db.transaction(async (tx) => {
    const [group] = await tx
      .select()
      .from(groups)
      .where(eq(groups.inviteCode, code.trim().toLowerCase()))
      .for("update");
    if (!group) throw new NotFoundError("group");

    const [existing] = await tx
      .select()
      .from(groupMembers)
      .where(and(eq(groupMembers.groupId, group.id), eq(groupMembers.userId, userId)));
    if (existing) return { group, joined: false };

    const [members] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(groupMembers)
      .where(eq(groupMembers.groupId, group.id));
    if ((members?.n ?? 0) >= MAX_MEMBERS_PER_GROUP) throw new GroupLimitError("group_members", MAX_MEMBERS_PER_GROUP);
    if ((await countUserGroups(tx, userId)) >= MAX_GROUPS_PER_USER) {
      throw new GroupLimitError("user_groups", MAX_GROUPS_PER_USER);
    }
    await tx.insert(groupMembers).values({ groupId: group.id, userId }).onConflictDoNothing();
    return { group, joined: true };
  });
}

/**
 * Leaves a group. If the owner leaves, ownership passes to the longest-standing member; the last
 * member leaving deletes the group. Returns false if the user was not a member.
 */
export async function leaveGroup(db: Db, userId: string, groupId: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [group] = await tx.select().from(groups).where(eq(groups.id, groupId)).for("update");
    if (!group) return false;
    const removed = await tx
      .delete(groupMembers)
      .where(and(eq(groupMembers.groupId, groupId), eq(groupMembers.userId, userId)))
      .returning();
    if (removed.length === 0) return false;

    const [next] = await tx
      .select({ userId: groupMembers.userId })
      .from(groupMembers)
      .where(eq(groupMembers.groupId, groupId))
      .orderBy(asc(groupMembers.joinedAt), asc(groupMembers.userId))
      .limit(1);
    if (!next) {
      await tx.delete(groups).where(eq(groups.id, groupId));
    } else if (group.ownerId === userId) {
      await tx.update(groups).set({ ownerId: next.userId }).where(eq(groups.id, groupId));
    }
    return true;
  });
}

export interface GroupSummary extends Group {
  memberCount: number;
}

export async function listGroupsForUser(db: Db, userId: string): Promise<GroupSummary[]> {
  const rows = await db
    .select({
      group: groups,
      memberCount: sql<number>`(select count(*)::int from group_members gm2 where gm2.group_id = ${groups.id})`,
    })
    .from(groupMembers)
    .innerJoin(groups, eq(groups.id, groupMembers.groupId))
    .where(eq(groupMembers.userId, userId))
    .orderBy(asc(groups.name), asc(groups.id));
  return rows.map((r) => ({ ...r.group, memberCount: r.memberCount }));
}

export interface GroupMember {
  userId: string;
  displayName: string;
  joinedAt: Date;
}

export interface GroupWithMembers extends Group {
  members: GroupMember[];
}

export async function getGroup(db: Db, groupId: string): Promise<GroupWithMembers | null> {
  const [g] = await db.select().from(groups).where(eq(groups.id, groupId)).limit(1);
  if (!g) return null;
  const members = await db
    .select({ userId: user.id, displayName: user.displayName, joinedAt: groupMembers.joinedAt })
    .from(groupMembers)
    .innerJoin(user, eq(user.id, groupMembers.userId))
    .where(eq(groupMembers.groupId, groupId))
    .orderBy(asc(groupMembers.joinedAt), asc(user.displayName));
  return { ...g, members };
}

export async function isGroupMember(db: Db, groupId: string, userId: string): Promise<boolean> {
  const [r] = await db
    .select({ n: sql<number>`1` })
    .from(groupMembers)
    .where(and(eq(groupMembers.groupId, groupId), eq(groupMembers.userId, userId)))
    .limit(1);
  return !!r;
}

/** Same rows as getLeaderboardRows, restricted to the group's members. */
export function getGroupLeaderboardRows(db: Db, groupId: string, seasonId: string): Promise<LeaderboardRow[]> {
  return getLeaderboardRows(db, seasonId, { groupId });
}

/** Groups both users belong to. */
export async function listCommonGroups(db: Db, userA: string, userB: string): Promise<Group[]> {
  const rows = await db.execute(sql`
    select g.id, g.name, g.owner_id as "ownerId", g.invite_code as "inviteCode", g.created_at as "createdAt"
    from groups g
    where exists (select 1 from group_members a where a.group_id = g.id and a.user_id = ${userA})
      and exists (select 1 from group_members b where b.group_id = g.id and b.user_id = ${userB})
    order by g.name, g.id
  `);
  const list = (Array.isArray(rows) ? rows : (rows as { rows: unknown[] }).rows) as Group[];
  return list.map((g) => ({ ...g, createdAt: new Date(g.createdAt) }));
}

// ---------------------------------------------------------------------------
// Referrals & profiles
// ---------------------------------------------------------------------------

/**
 * Records that a new user signed up through a group invite: credits the group owner as referrer
 * and joins the group. Safe to call once per new user; ignores unknown codes. Returns the group
 * joined (or null). A full group / group cap still records the referral but does not join.
 */
export async function recordInviteSignup(db: Db, newUserId: string, code: string): Promise<Group | null> {
  const group = await getGroupByInviteCode(db, code);
  if (!group) return null;
  const referrer = group.ownerId === newUserId ? null : group.ownerId;
  await db
    .update(user)
    .set({ referredByUserId: referrer, signupInviteCode: group.inviteCode })
    // Only a user with no recorded referral yet (first sign-up wins).
    .where(and(eq(user.id, newUserId), sql`${user.signupInviteCode} is null`));
  try {
    await joinGroupByCode(db, newUserId, group.inviteCode);
  } catch (e) {
    if (!(e instanceof GroupLimitError)) throw e;
  }
  return group;
}

/** "Friends you've brought in". */
export async function countReferrals(db: Db, userId: string): Promise<number> {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(user)
    .where(eq(user.referredByUserId, userId));
  return r?.n ?? 0;
}

export async function getUserByDisplayName(db: Db, displayName: string) {
  const [u] = await db
    .select({ id: user.id, displayName: user.displayName, createdAt: user.createdAt })
    .from(user)
    .where(sql`lower(${user.displayName}) = ${displayName.toLowerCase()}`)
    .limit(1);
  return u ?? null;
}
