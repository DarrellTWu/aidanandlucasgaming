import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  addToWaitlist,
  createBetaCode,
  createDb,
  createGroup,
  generateBetaCode,
  getGroupByInviteCode,
  issueWaitlistCode,
  listBetaCodes,
  listWaitlist,
  migrate,
  recordBetaRedemption,
  releaseBetaUse,
  reserveBetaUse,
  revokeBetaCode,
  schema,
  type Db,
} from "./index";

const NOW = new Date("2026-12-18T12:00:00Z");
let db: Db;

beforeEach(async () => {
  db = createDb("pglite:memory");
  await migrate(db);
});

const usesOf = async (id: string) => (await db.select().from(schema.betaCodes).where(eq(schema.betaCodes.id, id)))[0]!.uses;

describe("beta codes", () => {
  it("generates 8-char lookalike-free codes", () => {
    for (let i = 0; i < 50; i++) expect(generateBetaCode()).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{8}$/);
  });

  it("reserves a use, case/hyphen-insensitively", async () => {
    const c = await createBetaCode(db, { code: "beta-dev1", label: "dev" });
    expect(c.code).toBe("BETADEV1");
    const r = await reserveBetaUse(db, "BETA-dev1", NOW);
    expect(r).toEqual({ ok: true, codeId: c.id });
    expect(await usesOf(c.id)).toBe(1);
  });

  it("rejects unknown and malformed codes", async () => {
    expect(await reserveBetaUse(db, "NOPE1234", NOW)).toEqual({ ok: false, problem: "unknown" });
    expect(await reserveBetaUse(db, "!!", NOW)).toEqual({ ok: false, problem: "unknown" });
    expect(await reserveBetaUse(db, undefined, NOW)).toEqual({ ok: false, problem: "unknown" });
  });

  it("enforces max uses, and the limit is race-safe", async () => {
    const c = await createBetaCode(db, { maxUses: 3 });
    const results = await Promise.all(Array.from({ length: 10 }, () => reserveBetaUse(db, c.code, NOW)));
    expect(results.filter((r) => r.ok)).toHaveLength(3);
    expect(results.filter((r) => !r.ok).every((r) => !r.ok && r.problem === "exhausted")).toBe(true);
    expect(await usesOf(c.id)).toBe(3);
  });

  it("null max uses is unlimited", async () => {
    const c = await createBetaCode(db, {});
    for (let i = 0; i < 5; i++) expect((await reserveBetaUse(db, c.code, NOW)).ok).toBe(true);
  });

  it("refuses expired codes (boundary inclusive) but accepts before expiry", async () => {
    const c = await createBetaCode(db, { expiresAt: new Date("2026-12-18T13:00:00Z") });
    expect((await reserveBetaUse(db, c.code, NOW)).ok).toBe(true);
    expect(await reserveBetaUse(db, c.code, new Date("2026-12-18T13:00:00Z"))).toEqual({ ok: false, problem: "expired" });
  });

  it("refuses revoked codes and revoke is idempotent", async () => {
    const c = await createBetaCode(db, {});
    expect(await revokeBetaCode(db, c.id, NOW)).toBe(true);
    expect(await revokeBetaCode(db, c.id, NOW)).toBe(false);
    expect(await reserveBetaUse(db, c.code, NOW)).toEqual({ ok: false, problem: "revoked" });
    expect(await usesOf(c.id)).toBe(0);
  });

  it("release gives a use back, never below zero", async () => {
    const c = await createBetaCode(db, { maxUses: 1 });
    const r = await reserveBetaUse(db, c.code, NOW);
    expect(r.ok).toBe(true);
    expect((await reserveBetaUse(db, c.code, NOW)).ok).toBe(false);
    await releaseBetaUse(db, c.id);
    expect((await reserveBetaUse(db, c.code, NOW)).ok).toBe(true);
    await releaseBetaUse(db, c.id);
    await releaseBetaUse(db, c.id);
    expect(await usesOf(c.id)).toBe(0);
  });

  it("records one redemption per user and lists status", async () => {
    await db.insert(schema.user).values({ id: "u1", name: "u1", email: "u1@x.test", displayName: "U1" });
    const c = await createBetaCode(db, { maxUses: 1 });
    await reserveBetaUse(db, c.code, NOW);
    await recordBetaRedemption(db, c.id, "u1");
    await recordBetaRedemption(db, c.id, "u1");
    expect(await db.select().from(schema.betaRedemptions)).toHaveLength(1);
    const rows = await listBetaCodes(db, NOW);
    expect(rows[0]).toMatchObject({ id: c.id, uses: 1, status: "exhausted" });
  });

  it("generated codes are unique", async () => {
    const codes = await Promise.all(Array.from({ length: 20 }, () => createBetaCode(db, {})));
    expect(new Set(codes.map((c) => c.code)).size).toBe(20);
  });
});

describe("group invites are not beta codes", () => {
  it("a group invite code does not reserve a beta use, but resolves as a group", async () => {
    await db.insert(schema.user).values({ id: "o", name: "o", email: "o@x.test", displayName: "Owner" });
    const g = await createGroup(db, { ownerId: "o", name: "Crew" });
    expect(await reserveBetaUse(db, g.inviteCode, NOW)).toEqual({ ok: false, problem: "unknown" });
    expect(await getGroupByInviteCode(db, g.inviteCode)).not.toBeNull();
  });
});

describe("waitlist", () => {
  it("dedupes by email (case-insensitive) and lists newest first", async () => {
    expect(await addToWaitlist(db, "A@x.com", "hi")).toBe(true);
    expect(await addToWaitlist(db, "a@X.com", "again")).toBe(false);
    await new Promise((r) => setTimeout(r, 5));
    expect(await addToWaitlist(db, "b@x.com", null)).toBe(true);
    const list = await listWaitlist(db);
    expect(list.map((w) => w.email)).toEqual(["b@x.com", "a@x.com"]);
    expect(list[1]!.note).toBe("hi");
  });

  it("issues one 1-use code per entry, reusing it on repeat", async () => {
    await addToWaitlist(db, "a@x.com", null);
    const [w] = await listWaitlist(db);
    const c1 = await issueWaitlistCode(db, w!.id, "admin@x.com");
    const c2 = await issueWaitlistCode(db, w!.id, "admin@x.com");
    expect(c1!.maxUses).toBe(1);
    expect(c2!.id).toBe(c1!.id);
    expect((await listWaitlist(db))[0]!.invitedCode).toBe(c1!.code);
    expect(await issueWaitlistCode(db, "missing", null)).toBeNull();
  });
});
