import { createTestDb } from "@alg/db/testing";
import { betaGateConfig } from "@alg/core";
import { createBetaCode, createGroup, recordInviteSignup, schema, type Db } from "@alg/db";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { abortBetaAccess, claimBetaAccess, finishBetaAccess, BETA_REQUIRED_MESSAGE, BETA_TOO_MANY } from "./beta-access";
import { recordShareReferral } from "./services";

let db: Db;
const on = betaGateConfig({ BETA_GATE: "on" });
const off = betaGateConfig({});
const allow = { attemptAllowed: async () => true };
const NOW = new Date("2026-12-18T12:00:00Z");

async function addUser(id: string, name = id) {
  await db.insert(schema.user).values({ id, name, email: `${id}@x.test`, displayName: name });
}
const usesOf = async (id: string) => (await db.select().from(schema.betaCodes).where(eq(schema.betaCodes.id, id)))[0]!.uses;

beforeEach(async () => {
  db = await createTestDb();
  await addUser("owner", "Owner");
});

describe("gate off", () => {
  it("lets anything through without touching the limiter or codes", async () => {
    const attempt = vi.fn(async () => false);
    expect(await claimBetaAccess(db, off, {}, { attemptAllowed: attempt })).toEqual({ ok: true, codeId: null });
    expect(await claimBetaAccess(db, off, { betaCode: "garbage" }, { attemptAllowed: attempt })).toEqual({ ok: true, codeId: null });
    expect(attempt).not.toHaveBeenCalled();
  });
});

describe("gate on", () => {
  it("requires a code or a group invite", async () => {
    expect(await claimBetaAccess(db, on, {}, allow)).toEqual({ ok: false, error: BETA_REQUIRED_MESSAGE });
  });

  it("accepts a valid code, claims a use, and records the redemption", async () => {
    const c = await createBetaCode(db, { maxUses: 2 });
    const access = await claimBetaAccess(db, on, { betaCode: c.code.toLowerCase() }, { ...allow, now: NOW });
    expect(access).toEqual({ ok: true, codeId: c.id });
    await addUser("new1");
    await finishBetaAccess(db, access, "new1");
    expect(await usesOf(c.id)).toBe(1);
    expect(await db.select().from(schema.betaRedemptions)).toHaveLength(1);
  });

  it("gives the use back when sign-up fails", async () => {
    const c = await createBetaCode(db, { maxUses: 1 });
    const access = await claimBetaAccess(db, on, { betaCode: c.code }, allow);
    expect(await usesOf(c.id)).toBe(1);
    await abortBetaAccess(db, access);
    expect(await usesOf(c.id)).toBe(0);
    expect((await claimBetaAccess(db, on, { betaCode: c.code }, allow)).ok).toBe(true);
  });

  it("concurrent sign-ups cannot exceed max uses", async () => {
    const c = await createBetaCode(db, { maxUses: 2 });
    const res = await Promise.all(Array.from({ length: 8 }, () => claimBetaAccess(db, on, { betaCode: c.code }, allow)));
    expect(res.filter((r) => r.ok)).toHaveLength(2);
    expect(await usesOf(c.id)).toBe(2);
  });

  it("gives clear messages for unknown, expired, revoked and exhausted codes", async () => {
    const expired = await createBetaCode(db, { expiresAt: new Date("2026-12-01T00:00:00Z") });
    const revoked = await createBetaCode(db, {});
    await db.update(schema.betaCodes).set({ revokedAt: NOW }).where(eq(schema.betaCodes.id, revoked.id));
    const used = await createBetaCode(db, { maxUses: 1 });
    await claimBetaAccess(db, on, { betaCode: used.code }, allow);
    const msg = async (betaCode: string) => {
      const r = await claimBetaAccess(db, on, { betaCode }, { ...allow, now: NOW });
      return r.ok ? "ok" : r.error;
    };
    expect(await msg("ZZZZZZZZ")).toMatch(/isn't valid/);
    expect(await msg(expired.code)).toMatch(/expired/);
    expect(await msg(revoked.code)).toMatch(/revoked/);
    expect(await msg(used.code)).toMatch(/used up/);
  });

  it("is rate limited per attempt", async () => {
    const c = await createBetaCode(db, {});
    expect(await claimBetaAccess(db, on, { betaCode: c.code }, { attemptAllowed: async () => false })).toEqual({ ok: false, error: BETA_TOO_MANY });
    expect(await usesOf(c.id)).toBe(0);
  });

  it("a valid group invite grants access without using a code", async () => {
    const g = await createGroup(db, { ownerId: "owner", name: "Crew" });
    expect(await claimBetaAccess(db, on, { invite: g.inviteCode }, allow)).toEqual({ ok: true, codeId: null });
    // ...and it still works to sign up into the group afterwards
    await addUser("friend");
    expect((await recordInviteSignup(db, "friend", g.inviteCode))?.id).toBe(g.id);
  });

  it("owner bootstrap needs an ADMIN_EMAILS address AND the secret BETA_BOOTSTRAP_CODE", async () => {
    const withAdmin = betaGateConfig({ BETA_GATE: "on", ADMIN_EMAILS: "Owner@x.com", BETA_BOOTSTRAP_CODE: "s3cret-boot" });
    expect(await claimBetaAccess(db, withAdmin, { email: "owner@x.com", betaCode: "s3cret-boot" }, allow)).toEqual({ ok: true, codeId: null });
    expect((await claimBetaAccess(db, withAdmin, { email: "owner@x.com" }, allow)).ok).toBe(false); // admin email alone is not enough
    expect((await claimBetaAccess(db, withAdmin, { email: "owner@x.com", betaCode: "wrong-boot1" }, allow)).ok).toBe(false);
    expect((await claimBetaAccess(db, withAdmin, { email: "other@x.com", betaCode: "s3cret-boot" }, allow)).ok).toBe(false);
    const noCode = betaGateConfig({ BETA_GATE: "on", ADMIN_EMAILS: "Owner@x.com" });
    expect((await claimBetaAccess(db, noCode, { email: "owner@x.com", betaCode: "" }, allow)).ok).toBe(false);
  });

  it("an unknown group invite does not grant access", async () => {
    expect((await claimBetaAccess(db, on, { invite: "nosuchcode" }, allow)).ok).toBe(false);
  });

  it("group invites are refused when BETA_ALLOW_GROUP_INVITES=off", async () => {
    const g = await createGroup(db, { ownerId: "owner", name: "Crew" });
    const strict = betaGateConfig({ BETA_GATE: "on", BETA_ALLOW_GROUP_INVITES: "off" });
    expect((await claimBetaAccess(db, strict, { invite: g.inviteCode }, allow)).ok).toBe(false);
  });

  it("a bad code plus a good group invite still gets in via the invite (no use claimed)", async () => {
    const g = await createGroup(db, { ownerId: "owner", name: "Crew" });
    expect(await claimBetaAccess(db, on, { betaCode: "ZZZZZZZZ", invite: g.inviteCode }, allow)).toEqual({ ok: true, codeId: null });
  });

  it("a ?ref= share referral alone never grants access", async () => {
    // claimBetaAccess has no ref input; a recorded share referral is recognition only.
    await addUser("sharer", "Sharer");
    expect((await claimBetaAccess(db, on, {}, allow)).ok).toBe(false);
    await addUser("rookie");
    expect(await recordShareReferral(db, "rookie", "Sharer")).toBe(true);
    expect((await claimBetaAccess(db, on, {}, allow)).ok).toBe(false);
  });
});
