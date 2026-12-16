import { describe, expect, it } from "vitest";
import { feedCursorSchema, reactionSchema, seasonIdSchema, tailRequestSchema, challengeSchema, groupNameSchema, groupTournamentSchema, idSchema, inviteCodeSchema, placeBetSchema, signUpSchema, slipSchema } from "./schemas";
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

describe("contest schemas", () => {
  it("placeBetSchema allows an optional contest id and rejects junk ids", () => {
    expect(placeBetSchema.safeParse({ stake: 100, legs: [leg] }).success).toBe(true);
    expect(placeBetSchema.safeParse({ stake: 100, legs: [leg], contestId: null }).success).toBe(true);
    expect(placeBetSchema.safeParse({ stake: 100, legs: [leg], contestId: "c-1" }).success).toBe(true);
    expect(placeBetSchema.safeParse({ stake: 100, legs: [leg], contestId: "a b; drop" }).success).toBe(false);
  });
  it("challengeSchema: blank opponent = open challenge; window and league are enums", () => {
    const ok = challengeSchema.safeParse({ opponent: "  ", window: "week", league: "all" });
    expect(ok.success && ok.data.opponent).toBeUndefined();
    const named = challengeSchema.safeParse({ opponent: " Casey_1 ", window: "tonight", league: "NBA" });
    expect(named.success && named.data.opponent).toBe("Casey_1");
    expect(challengeSchema.safeParse({ opponent: "", window: "month", league: "all" }).success).toBe(false);
    expect(challengeSchema.safeParse({ opponent: "", window: "week", league: "MLB" }).success).toBe(false);
    expect(challengeSchema.safeParse({ opponent: "no spaces allowed!", window: "week", league: "all" }).success).toBe(false);
  });
  it("groupTournamentSchema needs a name and a valid group id", () => {
    expect(groupTournamentSchema.safeParse({ groupId: "g1", name: "Sunday", window: "weekend", league: "NFL" }).success).toBe(true);
    expect(groupTournamentSchema.safeParse({ groupId: "g1", name: "  ", window: "weekend", league: "NFL" }).success).toBe(false);
    expect(groupTournamentSchema.safeParse({ groupId: "", name: "x", window: "weekend", league: "NFL" }).success).toBe(false);
    expect(groupTournamentSchema.safeParse({ groupId: "g1", name: "x".repeat(61), window: "weekend", league: "NFL" }).success).toBe(false);
  });
});

describe("social schemas", () => {
  const slip = { stake: 100, legs: [leg] };
  it("placeBetSchema takes tail origin as both fields or neither", () => {
    expect(placeBetSchema.safeParse({ ...slip, tailedFromBetId: "b1", tailMode: "fade" }).success).toBe(true);
    expect(placeBetSchema.safeParse({ ...slip, tailedFromBetId: null, tailMode: null }).success).toBe(true);
    expect(placeBetSchema.safeParse({ ...slip, tailedFromBetId: "b1" }).success).toBe(false);
    expect(placeBetSchema.safeParse({ ...slip, tailMode: "tail" }).success).toBe(false);
    expect(placeBetSchema.safeParse({ ...slip, tailedFromBetId: "b1", tailMode: "copy" }).success).toBe(false);
    expect(placeBetSchema.safeParse({ ...slip, tailedFromBetId: "../x", tailMode: "tail" }).success).toBe(false);
  });
  it("tail requests need a valid id and mode", () => {
    expect(tailRequestSchema.safeParse({ betId: "abc", mode: "tail" }).success).toBe(true);
    expect(tailRequestSchema.safeParse({ betId: "abc", mode: "x" }).success).toBe(false);
  });
  it("reactions only accept the fixed icon set", () => {
    expect(reactionSchema.safeParse({ targetType: "bet", targetId: "b1", kind: "fire" }).success).toBe(true);
    expect(reactionSchema.safeParse({ targetType: "activity", targetId: "a1", kind: "ice" }).success).toBe(true);
    expect(reactionSchema.safeParse({ targetType: "bet", targetId: "b1", kind: "\u{1F525}" }).success).toBe(false);
    expect(reactionSchema.safeParse({ targetType: "user", targetId: "b1", kind: "fire" }).success).toBe(false);
  });
  it("validates season ids and cursors", () => {
    expect(seasonIdSchema.safeParse("2026-12").success).toBe(true);
    expect(seasonIdSchema.safeParse("2026-13").success).toBe(false);
    expect(seasonIdSchema.safeParse("2026-1").success).toBe(false);
    expect(feedCursorSchema.safeParse(undefined).success).toBe(true);
    expect(feedCursorSchema.safeParse("x".repeat(201)).success).toBe(false);
  });
});
