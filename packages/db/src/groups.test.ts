import { MAX_GROUPS_PER_USER, MAX_MEMBERS_PER_GROUP } from "@alg/core";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  GroupLimitError,
  NotFoundError,
  countReferrals,
  createDb,
  createGroup,
  getBetRecord,
  getGroup,
  getGroupByInviteCode,
  getGroupLeaderboardRows,
  getLeaderboardRows,
  getWalletForDay,
  joinGroupByCode,
  leaveGroup,
  listCommonGroups,
  listGroupsForUser,
  migrate,
  recordInviteSignup,
  schema,
  type Db,
} from "./index";

const SEASON = "2026-12";
let db: Db;

async function addUser(id: string) {
  await db.insert(schema.user).values({ id, name: id, email: `${id}@x.test`, displayName: `P_${id}` });
}

beforeEach(async () => {
  db = createDb("pglite:memory");
  await migrate(db);
  for (const id of ["a", "b", "c"]) await addUser(id);
});

describe("groups", () => {
  it("creates with owner auto-joined and a 10-char unique invite code", async () => {
    const g1 = await createGroup(db, { name: "  Friends ", ownerId: "a" });
    const g2 = await createGroup(db, { name: "Work", ownerId: "a" });
    expect(g1.name).toBe("Friends");
    expect(g1.inviteCode).toMatch(/^[a-z0-9]{10}$/);
    expect(g1.inviteCode).not.toBe(g2.inviteCode);
    const full = await getGroup(db, g1.id);
    expect(full?.members.map((m) => m.userId)).toEqual(["a"]);
    expect((await listGroupsForUser(db, "a")).map((g) => g.name)).toEqual(["Friends", "Work"]);
    await expect(createGroup(db, { name: "  ", ownerId: "a" })).rejects.toThrow();
  });

  it("join is idempotent and unknown codes fail", async () => {
    const g = await createGroup(db, { name: "G", ownerId: "a" });
    expect((await joinGroupByCode(db, "b", g.inviteCode)).joined).toBe(true);
    expect((await joinGroupByCode(db, "b", g.inviteCode.toUpperCase())).joined).toBe(false);
    expect((await joinGroupByCode(db, "a", g.inviteCode)).joined).toBe(false);
    expect((await getGroup(db, g.id))!.members).toHaveLength(2);
    await expect(joinGroupByCode(db, "b", "nope")).rejects.toBeInstanceOf(NotFoundError);
  });

  it("leaving removes membership; ownership transfers; last member deletes the group", async () => {
    const g = await createGroup(db, { name: "G", ownerId: "a" });
    await joinGroupByCode(db, "b", g.inviteCode);
    expect(await leaveGroup(db, "c", g.id)).toBe(false);
    expect(await leaveGroup(db, "a", g.id)).toBe(true);
    expect((await getGroup(db, g.id))?.ownerId).toBe("b");
    expect(await listGroupsForUser(db, "a")).toEqual([]);
    expect(await leaveGroup(db, "b", g.id)).toBe(true);
    expect(await getGroup(db, g.id)).toBeNull();
    expect(await getGroupByInviteCode(db, g.inviteCode)).toBeNull();
  });

  it("enforces 50 groups per user", async () => {
    for (let i = 0; i < MAX_GROUPS_PER_USER; i++) await createGroup(db, { name: `g${i}`, ownerId: "a" });
    await expect(createGroup(db, { name: "one too many", ownerId: "a" })).rejects.toBeInstanceOf(GroupLimitError);
    const other = await createGroup(db, { name: "other", ownerId: "b" });
    await expect(joinGroupByCode(db, "a", other.inviteCode)).rejects.toMatchObject({ kind: "user_groups" });
    // already-a-member join stays idempotent at the cap
    const [mine] = await listGroupsForUser(db, "a");
    expect((await joinGroupByCode(db, "a", mine!.inviteCode)).joined).toBe(false);
  });

  it("enforces 500 members per group", async () => {
    const g = await createGroup(db, { name: "Big", ownerId: "a" });
    const ids = Array.from({ length: MAX_MEMBERS_PER_GROUP - 1 }, (_, i) => `m${i}`);
    await db.insert(schema.user).values(ids.map((id) => ({ id, name: id, email: `${id}@x.test`, displayName: `P_${id}` })));
    await db.insert(schema.groupMembers).values(ids.map((userId) => ({ groupId: g.id, userId })));
    await expect(joinGroupByCode(db, "b", g.inviteCode)).rejects.toMatchObject({ kind: "group_members" });
    expect((await getGroup(db, g.id))!.members).toHaveLength(MAX_MEMBERS_PER_GROUP);
  });

  it("group leaderboard only includes members, same row shape", async () => {
    const g = await createGroup(db, { name: "G", ownerId: "a" });
    await joinGroupByCode(db, "b", g.inviteCode);
    for (const u of ["a", "b", "c"]) await getWalletForDay(db, u, SEASON, "2026-12-01");
    const all = await getLeaderboardRows(db, SEASON);
    const rows = await getGroupLeaderboardRows(db, g.id, SEASON);
    expect(all.map((r) => r.userId).sort()).toEqual(["a", "b", "c"]);
    expect(rows.map((r) => r.userId)).toEqual(["a", "b"]);
    expect(rows[0]).toEqual(all.find((r) => r.userId === "a"));
    expect(await getGroupLeaderboardRows(db, g.id, "1999-01")).toEqual([]);
  });

  it("common groups", async () => {
    const g1 = await createGroup(db, { name: "G1", ownerId: "a" });
    await createGroup(db, { name: "G2", ownerId: "a" });
    await joinGroupByCode(db, "b", g1.inviteCode);
    expect((await listCommonGroups(db, "a", "b")).map((g) => g.name)).toEqual(["G1"]);
    expect(await listCommonGroups(db, "b", "c")).toEqual([]);
  });
});

describe("referrals", () => {
  it("records the group owner as referrer and joins the group, once", async () => {
    const g = await createGroup(db, { name: "G", ownerId: "a" });
    expect((await recordInviteSignup(db, "b", g.inviteCode))?.id).toBe(g.id);
    const [b] = await db.select().from(schema.user).where(eq(schema.user.id, "b"));
    expect(b).toMatchObject({ referredByUserId: "a", signupInviteCode: g.inviteCode });
    expect((await getGroup(db, g.id))!.members.map((m) => m.userId).sort()).toEqual(["a", "b"]);
    expect(await countReferrals(db, "a")).toBe(1);

    // a second, different invite does not steal the credit
    const g2 = await createGroup(db, { name: "G2", ownerId: "c" });
    await recordInviteSignup(db, "b", g2.inviteCode);
    expect(await countReferrals(db, "a")).toBe(1);
    expect(await countReferrals(db, "c")).toBe(0);

    expect(await recordInviteSignup(db, "c", "bogus")).toBeNull();
    expect(await countReferrals(db, "b")).toBe(0);
  });

  it("empty bet record", async () => {
    expect(await getBetRecord(db, "a")).toEqual({ won: 0, lost: 0, push: 0 });
  });
});
