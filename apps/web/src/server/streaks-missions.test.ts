import { createTestDb } from "@alg/db/testing";
import { beforeEach, describe, expect, it } from "vitest";
import {
  getMainSport,
  getStreak,
  getXpTotal,
  listActiveMissions,
  listNotifications,
  listUpcomingEvents,
  rerollMission,
  schema,
  setMainSport,
  startBreak,
  type Db,
} from "@alg/db";
import { MISSION_SLOTS, XP_FIRST_ACTION_DAILY, XP_MISSION, dayIdFor } from "@alg/core";
import { SimulatedOddsProvider } from "@alg/odds";
import { and, eq } from "drizzle-orm";
import { placeBetForUser, syncOdds } from "./services";
import { awardSettledBets, getMissionViews, recordVisit, refreshMissions, refreshProgress } from "./progression-services";
import type { SettledBetInfo } from "./social-services";

const NOW = new Date("2026-12-16T15:00:00Z");
const day = (n: number) => new Date(NOW.getTime() + n * 24 * 3600_000);
const provider = new SimulatedOddsProvider({ seed: "test" });
let db: Db;

const addUser = (id: string) => db.insert(schema.user).values({ id, name: id, email: `${id}@example.com`, displayName: id, ageAttestedAt: NOW });
const upcoming = () => listUpcomingEvents(db, { now: NOW, limit: 100 });
type Ev = Awaited<ReturnType<typeof upcoming>>[number];
const legOf = (ev: Ev) => {
  const sel = ev.markets.find((m) => m.type === "moneyline")!.selections.find((s) => s.side === "home")!;
  return { selectionId: sel.id, eventId: ev.id, americanOdds: sel.americanOdds, line: sel.line };
};
const xpOf = async (u: string, reason: string) => (await db.select().from(schema.xpEntries)).filter((r) => r.userId === u && r.reason === reason).reduce((n, r) => n + r.amount, 0);
const kinds = async (u: string) => (await listNotifications(db, u)).map((n) => n.kind);
/** Replace a user's hand with chosen templates so completion tests do not depend on the draw. */
async function setHand(u: string, templates: string[]) {
  const held = await listActiveMissions(db, u);
  for (const [i, m] of held.entries()) await db.update(schema.userMissions).set({ templateId: templates[i]!, league: null }).where(eq(schema.userMissions.id, m.id));
}

beforeEach(async () => {
  db = await createTestDb();
  for (const u of ["alice", "bob"]) await addUser(u);
  await syncOdds(db, provider, NOW);
});

describe("play streak", () => {
  it("counts a visit a day, pays 10 x length once per day, and earns a freeze on day 7", async () => {
    await recordVisit(db, "alice", NOW);
    await recordVisit(db, "alice", NOW); // same day: no-op
    expect(await xpOf("alice", "streak")).toBe(10);
    for (let i = 1; i < 7; i++) await recordVisit(db, "alice", day(i));
    // 10+20+30+40+50+60+70
    expect(await xpOf("alice", "streak")).toBe(280);
    expect(await getStreak(db, "alice")).toMatchObject({ current: 7, longest: 7, freezes: 1 });
    expect(await kinds("alice")).toContain("streak_milestone");
    await recordVisit(db, "alice", day(7));
    expect(await xpOf("alice", "streak")).toBe(350); // capped at 70 a day
  });

  it("spends a freeze on a missed day and restarts when none is left", async () => {
    for (let i = 0; i < 7; i++) await recordVisit(db, "alice", day(i)); // freeze earned
    await recordVisit(db, "alice", day(8)); // missed day 7: freeze used, streak continues
    expect(await getStreak(db, "alice")).toMatchObject({ current: 8, freezes: 0 });
    await recordVisit(db, "alice", day(11)); // missed two, no freeze
    expect(await getStreak(db, "alice")).toMatchObject({ current: 1, longest: 8 });
  });

  it("a self-chosen break pauses it: missed days neither break it nor use freezes", async () => {
    await recordVisit(db, "alice", NOW);
    await recordVisit(db, "alice", day(1));
    await startBreak(db, "alice", "7d", day(1));
    await recordVisit(db, "alice", day(6)); // four missed days inside the break
    expect(await getStreak(db, "alice")).toMatchObject({ current: 3, freezes: 0 });
    // the same gap without a break ends the streak
    await recordVisit(db, "bob", NOW);
    await recordVisit(db, "bob", day(1));
    await recordVisit(db, "bob", day(6));
    expect(await getStreak(db, "bob")).toMatchObject({ current: 1 });
  });
});

describe("daily missions", () => {
  it("deals three on the first visit, none more the same day, and none while the hand is full", async () => {
    await refreshProgress(db, "alice", NOW, { force: true });
    const hand = await listActiveMissions(db, "alice");
    expect(hand).toHaveLength(MISSION_SLOTS);
    expect(new Set(hand.map((m) => m.slot))).toEqual(new Set([0, 1, 2]));
    expect(new Set(hand.map((m) => m.templateId)).size).toBe(3);
    await refreshProgress(db, "alice", new Date(NOW.getTime() + 3600_000), { force: true });
    await refreshProgress(db, "alice", day(1), { force: true }); // full hand: nothing new, and nothing expires
    expect((await listActiveMissions(db, "alice")).map((m) => m.id).sort()).toEqual(hand.map((m) => m.id).sort());
  });

  it("completes from existing data once, pays 100 XP idempotently and deals a replacement the next day", async () => {
    await refreshProgress(db, "alice", NOW, { force: true });
    await setHand("alice", ["bets_three", "tournament_enter", "follow_player"]);
    const evs = await upcoming();
    for (let i = 0; i < 2; i++) await placeBetForUser(db, "alice", { stake: 10, legs: [legOf(evs[i]!)] }, NOW);
    await refreshMissions(db, "alice", NOW);
    expect(await xpOf("alice", "mission")).toBe(0);
    await placeBetForUser(db, "alice", { stake: 10, legs: [legOf(evs[2]!)] }, NOW);
    await refreshMissions(db, "alice", NOW);
    await refreshMissions(db, "alice", NOW);
    expect(await xpOf("alice", "mission")).toBe(XP_MISSION);
    expect(await kinds("alice")).toEqual(expect.arrayContaining(["mission_complete"]));
    expect((await listNotifications(db, "alice")).filter((n) => n.kind === "mission_complete")).toHaveLength(1);
    expect(await listActiveMissions(db, "alice")).toHaveLength(2);
    // the empty slot fills at the next New York day
    await refreshMissions(db, "alice", NOW);
    expect(await listActiveMissions(db, "alice")).toHaveLength(2);
    await refreshMissions(db, "alice", day(1));
    expect(await listActiveMissions(db, "alice")).toHaveLength(3);
    expect(await getMissionViews(db, "alice")).toHaveLength(3);
  });

  it("does not count activity from before the mission was dealt", async () => {
    const evs = await upcoming();
    for (let i = 0; i < 3; i++) await placeBetForUser(db, "alice", { stake: 10, legs: [legOf(evs[i]!)] }, NOW);
    await refreshProgress(db, "alice", day(1), { force: true });
    await setHand("alice", ["bets_three", "parlays_three", "settle_five"]);
    await refreshMissions(db, "alice", day(1));
    expect(await xpOf("alice", "mission")).toBe(0);
  });

  it("allows one reroll per slot per New York day, never repeating a held mission, and deterministic draws", async () => {
    await refreshProgress(db, "alice", NOW, { force: true });
    const [a, b] = await listActiveMissions(db, "alice");
    const r1 = await rerollMission(db, "alice", a!.id, NOW, null);
    expect(r1.ok).toBe(true);
    if (r1.ok) {
      expect(r1.mission.slot).toBe(a!.slot);
      expect(r1.mission.templateId).not.toBe(a!.templateId);
    }
    // a different slot can be rerolled the same day
    const r2 = await rerollMission(db, "alice", b!.id, NOW, null);
    expect(r2.ok).toBe(true);
    // the same slot twice the same day is refused (the replacement is the one now held)
    if (!r1.ok || !r2.ok) throw new Error("unreachable");
    expect(await rerollMission(db, "alice", r1.mission.id, NOW, null)).toEqual({ ok: false, reason: "used" });
    expect(await rerollMission(db, "alice", r2.mission.id, NOW, null)).toEqual({ ok: false, reason: "used" });
    expect(await listActiveMissions(db, "alice")).toHaveLength(3);
    expect((await listActiveMissions(db, "alice")).some((m) => m.id === a!.id)).toBe(false);
    // the old one is history, not deleted, and the slot can be rerolled again tomorrow
    expect((await db.select().from(schema.userMissions).where(and(eq(schema.userMissions.id, a!.id)))).at(0)!.status).toBe("rerolled");
    expect((await rerollMission(db, "alice", r1.mission.id, day(1), null)).ok).toBe(true);
    // somebody else's mission cannot be rerolled
    await refreshProgress(db, "bob", NOW, { force: true });
    const [bobs] = await listActiveMissions(db, "bob");
    expect(await rerollMission(db, "alice", bobs!.id, day(2), null)).toEqual({ ok: false, reason: "not_found" });
  });

  it("deals the same hand for the same seed (user and deal counter)", async () => {
    await refreshProgress(db, "alice", NOW, { force: true });
    const db2 = await createTestDb();
    await db2.insert(schema.user).values({ id: "alice", name: "alice", email: "a2@example.com", displayName: "alice2", ageAttestedAt: NOW });
    await refreshMissions(db2, "alice", NOW);
    const key = (rows: { slot: number; templateId: string; league: string | null }[]) => rows.map((m) => `${m.slot}:${m.templateId}:${m.league}`);
    expect(key(await listActiveMissions(db2, "alice"))).toEqual(key(await listActiveMissions(db, "alice")));
  });
});

describe("main sport", () => {
  it("allows a free first pick, then one switch per season", async () => {
    expect(await getMainSport(db, "alice", NOW)).toBeNull();
    expect(await setMainSport(db, "alice", "NBA", NOW)).toMatchObject({ ok: true, firstPick: true });
    expect(await setMainSport(db, "alice", "NBA", NOW)).toEqual({ ok: false, reason: "same" });
    expect(await setMainSport(db, "alice", "NFL", day(1))).toMatchObject({ ok: true });
    expect(await setMainSport(db, "alice", "NBA", day(2))).toEqual({ ok: false, reason: "switch_used" });
    expect(await getMainSport(db, "alice", day(2))).toBe("NFL");
    // January is a new season
    expect(await setMainSport(db, "alice", "NBA", new Date("2027-01-05T15:00:00Z"))).toMatchObject({ ok: true });
  });

  it("doubles the first-action and settled-bet XP when every leg is in the main sport", async () => {
    const evs = await upcoming();
    const ev = evs[0]!;
    const other = evs.find((e) => e.league !== ev.league)!;
    await setMainSport(db, "alice", ev.league, NOW);
    await placeBetForUser(db, "alice", { stake: 10, legs: [legOf(ev)] }, NOW);
    await refreshProgress(db, "alice", NOW, { force: true });
    expect(await xpOf("alice", "daily_first")).toBe(XP_FIRST_ACTION_DAILY * 2);
    // a parlay mixing leagues is not doubled
    const info = (id: string, legs: Ev[], status: "won" | "lost"): SettledBetInfo =>
      ({ bet: { id, userId: "alice", contestId: null, kind: "single", legs: legs.map((e) => ({ eventId: e.id })), stake: 10 }, status, payout: 20 }) as unknown as SettledBetInfo;
    await awardSettledBets(db, [info("s1", [ev], "won"), info("s2", [ev], "lost"), info("s3", [ev, other], "won"), info("s4", [other], "won")], NOW);
    const rows = (await db.select().from(schema.xpEntries)).filter((r) => r.reason === "settled_bet");
    const by = new Map(rows.map((r) => [r.ref, r.amount]));
    expect(by.get("s1")).toBe(20); // (5 + 5 for the win) x 2
    expect(by.get("s2")).toBe(10); // 5 x 2
    expect(by.get("s3")).toBe(10); // mixed legs: no multiplier
    expect(by.get("s4")).toBe(10); // other league
    expect(await getXpTotal(db, "alice")).toBeGreaterThan(0);
    expect(dayIdFor(NOW)).toBe("2026-12-16");
  });
});
