import { describe, expect, it } from "vitest";
import {
  BETA_CODE_ALPHABET,
  betaCodeProblem,
  betaGateConfig,
  formatBetaCode,
  isAdminEmail,
  isAdminUser,
  normalizeBetaCode,
  parseEmailList,
} from "./beta";

const now = new Date("2026-12-18T12:00:00Z");
const base = { maxUses: null, uses: 0, expiresAt: null, revokedAt: null };

describe("betaCodeProblem", () => {
  it("usable codes", () => {
    expect(betaCodeProblem(base, now)).toBeNull();
    expect(betaCodeProblem({ ...base, maxUses: 3, uses: 2 }, now)).toBeNull();
    expect(betaCodeProblem({ ...base, expiresAt: new Date("2026-12-19T00:00:00Z") }, now)).toBeNull();
  });
  it("flags revoked, expired (inclusive), exhausted", () => {
    expect(betaCodeProblem({ ...base, revokedAt: now }, now)).toBe("revoked");
    expect(betaCodeProblem({ ...base, expiresAt: now }, now)).toBe("expired");
    expect(betaCodeProblem({ ...base, maxUses: 1, uses: 1 }, now)).toBe("exhausted");
  });
  it("revoked beats expired beats exhausted", () => {
    const all = { maxUses: 1, uses: 1, expiresAt: new Date(0), revokedAt: new Date(0) };
    expect(betaCodeProblem(all, now)).toBe("revoked");
    expect(betaCodeProblem({ ...all, revokedAt: null }, now)).toBe("expired");
  });
});

describe("codes", () => {
  it("normalizes", () => {
    expect(normalizeBetaCode(" beta-dev1 ")).toBe("BETADEV1");
    expect(normalizeBetaCode("ab cd_ef gh")).toBe("ABCDEFGH");
    expect(normalizeBetaCode("a!")).toBeNull();
    expect(normalizeBetaCode("")).toBeNull();
    expect(normalizeBetaCode(5)).toBeNull();
  });
  it("formats", () => expect(formatBetaCode("ABCDEFGH")).toBe("ABCD-EFGH"));
  it("alphabet has no lookalikes", () => expect(BETA_CODE_ALPHABET).not.toMatch(/[0O1LI]/));
});

describe("config", () => {
  it("defaults: gate off, group invites on", () => {
    const c = betaGateConfig({});
    expect(c).toEqual({ enabled: false, allowGroupInvites: true, adminUserIds: [], adminEmails: [], bootstrapCode: null });
  });
  it("reads env", () => {
    const c = betaGateConfig({ BETA_GATE: "ON", BETA_ALLOW_GROUP_INVITES: "off", ADMIN_EMAILS: "A@x.com, b@y.com" });
    expect(c.enabled).toBe(true);
    expect(c.allowGroupInvites).toBe(false);
    expect(isAdminEmail(c, "a@X.com")).toBe(true);
    expect(isAdminEmail(c, "z@x.com")).toBe(false);
    expect(isAdminEmail(c, null)).toBe(false);
  });
  it("admins are user IDs, not emails (audit S-02)", () => {
    const c = betaGateConfig({ ADMIN_USER_IDS: " usr_Abc123, demo_x;y ", ADMIN_EMAILS: "owner@x.com" });
    expect(c.adminUserIds).toEqual(["usr_Abc123", "demo_x", "y"]);
    expect(isAdminUser(c, "usr_Abc123")).toBe(true);
    expect(isAdminUser(c, "usr_abc123")).toBe(false);
    expect(isAdminUser(c, "owner@x.com")).toBe(false);
    expect(isAdminUser(c, null)).toBe(false);
    expect(isAdminUser(betaGateConfig({ ADMIN_EMAILS: "owner@x.com" }), "owner@x.com")).toBe(false);
  });
  it("parses lists", () => expect(parseEmailList("a@x.com;b@x.com  c@x.com,")).toEqual(["a@x.com", "b@x.com", "c@x.com"]));
});
