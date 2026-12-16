import { describe, expect, it } from "vitest";
import { groupNameSchema, idSchema, inviteCodeSchema, signUpSchema, slipSchema } from "./schemas";
import { safeNextPath } from "./validation";

const leg = { selectionId: "sel-1", eventId: "ev_1", americanOdds: -110, line: null };

describe("slipSchema", () => {
  it("accepts a valid slip", () => expect(slipSchema.safeParse({ stake: 100, legs: [leg] }).success).toBe(true));
  it.each([
    ["fractional stake", { stake: 1.5, legs: [leg] }],
    ["NaN stake", { stake: NaN, legs: [leg] }],
    ["string stake", { stake: "100", legs: [leg] }],
    ["zero stake", { stake: 0, legs: [leg] }],
    ["no legs", { stake: 100, legs: [] }],
    ["11 legs", { stake: 100, legs: Array.from({ length: 11 }, () => leg) }],
    ["extreme odds", { stake: 100, legs: [{ ...leg, americanOdds: 1e12 }] }],
    ["bad id chars", { stake: 100, legs: [{ ...leg, eventId: "../etc" }] }],
  ])("rejects %s", (_n, v) => expect(slipSchema.safeParse(v).success).toBe(false));
});

describe("other schemas", () => {
  it("validates ids and invite codes", () => {
    expect(idSchema.safeParse("a".repeat(129)).success).toBe(false);
    expect(idSchema.safeParse("ok-id_1").success).toBe(true);
    expect(inviteCodeSchema.parse(" ABC123 ")).toBe("abc123");
    expect(inviteCodeSchema.safeParse("a/b").success).toBe(false);
  });
  it("enforces password length and age attestation on sign-up", () => {
    const ok = { displayName: "alice_1", email: "a@b.co", password: "12345678", age: "on" };
    expect(signUpSchema.safeParse(ok).success).toBe(true);
    expect(signUpSchema.safeParse({ ...ok, password: "1234567" }).success).toBe(false);
    expect(signUpSchema.safeParse({ ...ok, password: "x".repeat(129) }).success).toBe(false);
    expect(signUpSchema.safeParse({ ...ok, age: undefined }).success).toBe(false);
    expect(signUpSchema.safeParse({ ...ok, email: "nope" }).success).toBe(false);
  });
  it("bounds group names", () => {
    expect(groupNameSchema.safeParse("   ").success).toBe(false);
    expect(groupNameSchema.safeParse("x".repeat(41)).success).toBe(false);
  });
});

describe("safeNextPath", () => {
  it("allows same-origin paths", () => {
    expect(safeNextPath("/join/abc")).toBe("/join/abc");
    expect(safeNextPath("/a?b=1#c")).toBe("/a?b=1#c");
  });
  it.each(["//evil.com", "/\\evil.com", "https://evil.com", "javascript:alert(1)", "/a\nb", "", "/\t/evil.com", undefined, 5])(
    "rejects %j",
    (v) => expect(safeNextPath(v)).toBeNull(),
  );
});
