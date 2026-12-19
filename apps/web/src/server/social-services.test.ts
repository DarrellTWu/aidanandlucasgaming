import { createTestDb } from "@alg/db/testing";
import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  acceptDuel,
  createDuel,
  createGroup,
  followUser,
  getFeedPage,
  getTailCounts,
  getWalletForDay,
  joinGroupByCode,
  listUpcomingEvents,
  listUserAchievements,
  schema,
  setShareOpenPicks,
  type Db,
} from "@alg/db";
import { SimulatedOddsProvider } from "@alg/odds";
import { dayIdFor, seasonIdFor, type SportEvent } from "@alg/core";
import { placeBetForUser, recordShareReferral, registerSignup, settleOpenBets, syncOdds, tick } from "./services";
import { grantAchievementsFor, joinGroupForUser, prepareTail, recordContestOutcomes, verifyTailOrigin } from "./social-services";

const NOW = new Date("2026-12-16T12:00:00Z");
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const provider = new SimulatedOddsProvider({ seed: "test" });
const LATER = new Date(NOW.getTime() + 8 * DAY);

let db: Db;
type Ev = Awaited<ReturnType<typeof upcoming>>[number];

async function addUser(id: string) {
  await db.insert(schema.user).values({ id, name: id, email: `${id}@example.com`, displayName: id, ageAttestedAt: NOW });
}
async function upcoming() {
  return listUpcomingEvents(db, { now: NOW, limit: 100 });
}
function pickLeg(ev: Ev, market: "moneyline" | "spread" | "total", side: "home" | "away" | "over" | "under") {
  const sel = ev.markets.find((m) => m.type === market)!.selections.find((s) => s.side === side)!;
  return { selectionId: sel.id, eventId: ev.id, americanOdds: sel.americanOdds, line: sel.line };
}
const ml = (ev: Ev, side: "home" | "away") => pickLeg(ev, "moneyline", side);
const activityKeys = async () => (await db.select().from(schema.activity)).map((a) => a.key).sort();
const earned = async (u: string) => (await listUserAchievements(db, u)).map((a) => a.achievementId).sort();

async function finals(ids: string[]): Promise<Map<string, SportEvent>> {
  return new Map((await provider.getEvents(ids, LATER)).map((e) => [e.id, e]));
}
/** Events that finish with a winner, with the winning / losing moneyline side. */
async function decidedEvents(n: number) {
  const evs = await upcoming();
  const fin = await finals(evs.map((e) => e.id));
  const out: { ev: Ev; win: "home" | "away"; lose: "home" | "away" }[] = [];
  for (const ev of evs) {
    const f = fin.get(ev.id)!;
    if (f.status !== "final" || f.homeScore === f.awayScore) continue;
    const win = f.homeScore! > f.awayScore! ? "home" : "away";
    out.push({ ev, win, lose: win === "home" ? "away" : "home" });
    if (out.length === n) break;
  }
  expect(out.length).toBe(n);
  return out;
}

beforeEach(async () => {
  db = await createTestDb();
  for (const u of ["alice", "bob", "carol"]) await addUser(u);
  await syncOdds(db, provider, NOW);
  // alice and bob share a group; carol is a stranger
  const g = await createGroup(db, { name: "Crew", ownerId: "alice" });
  await joinGroupByCode(db, "bob", g.inviteCode);
});

describe("tail / fade", () => {
  async function aliceBet(sharing: boolean, build?: (evs: Ev[]) => ReturnType<typeof ml>[]) {
    const evs = await upcoming();
    const legs = build ? build(evs) : [ml(evs[0]!, "home")];
    const res = await placeBetForUser(db, "alice", { stake: 100, legs }, NOW);
    if (!res.ok) throw new Error(res.message);
    if (sharing) await setShareOpenPicks(db, "alice", true);
    return { betId: res.betId, evs };
  }

  it("is only possible on picks the owner chose to share with a group co-member", async () => {
    const { betId } = await aliceBet(false);
    const notShared = await prepareTail(db, "bob", betId, "tail", NOW);
    expect(notShared).toMatchObject({ ok: false, message: expect.stringContaining("isn't shared") });
    await setShareOpenPicks(db, "alice", true);
    expect((await prepareTail(db, "bob", betId, "tail", NOW)).ok).toBe(true);
    expect((await prepareTail(db, "carol", betId, "tail", NOW)).ok).toBe(false); // not a co-member
    expect(await prepareTail(db, "alice", betId, "tail", NOW)).toMatchObject({ ok: false }); // own bet
    expect((await prepareTail(db, "bob", "nope", "tail", NOW)).ok).toBe(false);
  });

  it("tails at CURRENT prices, not the original bettor's", async () => {
    const { betId, evs } = await aliceBet(true);
    const orig = ml(evs[0]!, "home");
    // the market moves after alice bet
    await db.update(schema.selections).set({ americanOdds: orig.americanOdds + 40 }).where(eq(schema.selections.id, orig.selectionId));
    const prep = await prepareTail(db, "bob", betId, "tail", NOW);
    if (!prep.ok) throw new Error(prep.message);
    expect(prep.legs).toHaveLength(1);
    expect(prep.legs[0]).toMatchObject({ selectionId: orig.selectionId, americanOdds: orig.americanOdds + 40, line: null });
    expect(prep.legs[0]!.americanOdds).not.toBe(orig.americanOdds);

    // placing at the stale (original) price is refused; at the prepared price it works and is attributed
    const stale = await placeBetForUser(db, "bob", { stake: 50, legs: [orig] }, NOW, null, { betId, mode: "tail" });
    expect(!stale.ok && stale.errors.some((e) => e.code === "odds_changed")).toBe(true);
    const fresh = prep.legs[0]!;
    const ok = await placeBetForUser(
      db,
      "bob",
      { stake: 50, legs: [{ selectionId: fresh.selectionId, eventId: fresh.eventId, americanOdds: fresh.americanOdds, line: fresh.line }] },
      NOW,
      null,
      { betId, mode: "tail" },
    );
    expect(ok.ok).toBe(true);
    const [row] = await db.select().from(schema.bets).where(eq(schema.bets.userId, "bob"));
    expect(row).toMatchObject({ tailedFromBetId: betId, tailMode: "tail", stake: 50 });
    expect((await getTailCounts(db, [betId])).get(betId)).toEqual({ tailed: 1, faded: 0 });
  });

  it("fades with the opposite side at current prices: moneyline, spread (line sign flipped), total, prop", async () => {
    const { betId, evs } = await aliceBet(true, (e) => [
      pickLeg(e[0]!, "spread", "home"),
      pickLeg(e[1]!, "total", "over"),
      ml(e[2]!, "away"),
    ]);
    const prep = await prepareTail(db, "bob", betId, "fade", NOW);
    if (!prep.ok) throw new Error(prep.message);
    const spreadHome = pickLeg(evs[0]!, "spread", "home");
    const spreadAway = pickLeg(evs[0]!, "spread", "away");
    const byEvent = new Map(prep.legs.map((l) => [l.eventId, l]));
    expect(byEvent.get(evs[0]!.id)).toMatchObject({ selectionId: spreadAway.selectionId, line: spreadAway.line });
    expect(spreadAway.line).toBe(-(spreadHome.line as number) === 0 ? 0 : -(spreadHome.line as number));
    expect(byEvent.get(evs[1]!.id)).toMatchObject({ selectionId: pickLeg(evs[1]!, "total", "under").selectionId });
    expect(byEvent.get(evs[2]!.id)).toMatchObject({ selectionId: ml(evs[2]!, "home").selectionId });

    const slip = prep.legs.map((l) => ({ selectionId: l.selectionId, eventId: l.eventId, americanOdds: l.americanOdds, line: l.line }));
    const res = await placeBetForUser(db, "bob", { stake: 100, legs: slip }, NOW, null, { betId, mode: "fade" });
    expect(res.ok).toBe(true);
    expect((await getTailCounts(db, [betId])).get(betId)).toEqual({ tailed: 0, faded: 1 });
  });

  it("fades a player prop", async () => {
    const evs = await upcoming();
    const ev = evs.find((e) => e.markets.some((m) => m.type === "player_prop"))!;
    const prop = ev.markets.find((m) => m.type === "player_prop")!;
    const over = prop.selections.find((s) => s.side === "over")!;
    const res = await placeBetForUser(db, "alice", { stake: 100, legs: [{ selectionId: over.id, eventId: ev.id, americanOdds: over.americanOdds, line: over.line }] }, NOW);
    if (!res.ok) throw new Error(res.message);
    await setShareOpenPicks(db, "alice", true);
    const prep = await prepareTail(db, "bob", res.betId, "fade", NOW);
    if (!prep.ok) throw new Error(prep.message);
    const under = prop.selections.find((s) => s.side === "under")!;
    expect(prep.legs[0]).toMatchObject({ selectionId: under.id, line: under.line });
    expect(prep.legs[0]!.pickLabel).toContain("Under");
  });

  it("refuses once any leg's game has started, and when a market is closed", async () => {
    const { betId, evs } = await aliceBet(true, (e) => [ml(e[0]!, "home"), ml(e[1]!, "home")]);
    const afterFirst = new Date(evs[0]!.startsAt.getTime() + 60_000);
    expect(await prepareTail(db, "bob", betId, "tail", afterFirst)).toMatchObject({ ok: false, message: expect.stringContaining("already started") });
    expect(await verifyTailOrigin(db, "bob", { betId, mode: "tail" }, [ml(evs[0]!, "home").selectionId, ml(evs[1]!, "home").selectionId], afterFirst)).toMatchObject({ ok: false });

    const mkt = evs[1]!.markets.find((m) => m.type === "moneyline")!;
    await db.update(schema.markets).set({ status: "suspended" }).where(eq(schema.markets.id, mkt.id));
    expect(await prepareTail(db, "bob", betId, "tail", NOW)).toMatchObject({ ok: false, message: expect.stringContaining("closed") });
  });

  it("will not credit attribution to a slip that does not match the original", async () => {
    const { betId, evs } = await aliceBet(true);
    const other = ml(evs[3]!, "home");
    const unrelated = await placeBetForUser(db, "bob", { stake: 50, legs: [other] }, NOW, null, { betId, mode: "tail" });
    expect(unrelated).toMatchObject({ ok: false, code: "tail_invalid" });
    // a plain tail slip claiming to be a fade
    const claimsFade = await placeBetForUser(db, "bob", { stake: 50, legs: [ml(evs[0]!, "home")] }, NOW, null, { betId, mode: "fade" });
    expect(claimsFade).toMatchObject({ ok: false, code: "tail_invalid" });
    // extra leg
    const extra = await placeBetForUser(db, "bob", { stake: 50, legs: [ml(evs[0]!, "home"), other] }, NOW, null, { betId, mode: "tail" });
    expect(extra).toMatchObject({ ok: false, code: "tail_invalid" });
    // a stranger cannot tail even with a perfect slip
    const stranger = await placeBetForUser(db, "carol", { stake: 50, legs: [ml(evs[0]!, "home")] }, NOW, null, { betId, mode: "tail" });
    expect(stranger).toMatchObject({ ok: false, code: "tail_invalid" });
    expect((await db.select().from(schema.bets).where(eq(schema.bets.userId, "bob"))).length).toBe(0);
    expect((await getTailCounts(db, [betId])).size).toBe(0);
  });
});

describe("achievements and feed from settlement", () => {
  it("grants First Win once with one feed item, however often settlement and grants re-run", async () => {
    const { ev, win } = (await decidedEvents(1))[0]!;
    // a 3-leg parlay is feed-worthy even at small stakes; use a big single instead: stake chosen for a notable profit
    const res = await placeBetForUser(db, "bob", { stake: 5_000, legs: [ml(ev, win)] }, NOW);
    expect(res.ok).toBe(true);
    expect(await settleOpenBets(db, provider, LATER)).toBe(1);
    expect(await earned("bob")).toContain("first_win");
    const firstKeys = await activityKeys();
    expect(firstKeys.filter((k) => k.startsWith("ach:bob:first_win"))).toHaveLength(1);
    expect(firstKeys.filter((k) => k.startsWith("bet:"))).toHaveLength(1);

    expect(await settleOpenBets(db, provider, LATER)).toBe(0);
    expect(await grantAchievementsFor(db, "bob", LATER)).toEqual([]);
    expect(await grantAchievementsFor(db, "bob", LATER)).toEqual([]);
    expect(await activityKeys()).toEqual(firstKeys);
    const rows = await db.select().from(schema.userAchievements).where(and(eq(schema.userAchievements.userId, "bob"), eq(schema.userAchievements.achievementId, "first_win")));
    expect(rows).toHaveLength(1);
  });

  it("settled wins appear in a follower's feed but small ordinary wins do not", async () => {
    const [d1, d2] = await decidedEvents(2);
    await placeBetForUser(db, "bob", { stake: 5_000, legs: [ml(d1!.ev, d1!.win)] }, NOW); // notable
    await placeBetForUser(db, "bob", { stake: 10, legs: [ml(d2!.ev, d2!.win)] }, NOW); // ordinary
    await settleOpenBets(db, provider, LATER);
    await followUser(db, "carol", "bob");
    const feed = await getFeedPage(db, "carol");
    expect(feed.items.filter((i) => i.kind === "bet_win")).toHaveLength(1);
    expect(feed.items.some((i) => i.kind === "achievement" && i.payload.achievementId === "first_win")).toBe(true);
    // alice is in a group with bob, so she sees the same without following
    expect((await getFeedPage(db, "alice")).items.length).toBe(feed.items.length);
  });

  it("Contrarian: winning a fade earns the badge; the original bettor loses and is faded by one", async () => {
    const { ev, win, lose } = (await decidedEvents(1))[0]!;
    const orig = await placeBetForUser(db, "alice", { stake: 100, legs: [ml(ev, lose)] }, NOW);
    if (!orig.ok) throw new Error(orig.message);
    await setShareOpenPicks(db, "alice", true);
    const prep = await prepareTail(db, "bob", orig.betId, "fade", NOW);
    if (!prep.ok) throw new Error(prep.message);
    expect(prep.legs[0]!.selectionId).toBe(ml(ev, win).selectionId);
    const l = prep.legs[0]!;
    const faded = await placeBetForUser(db, "bob", { stake: 100, legs: [{ selectionId: l.selectionId, eventId: l.eventId, americanOdds: l.americanOdds, line: l.line }] }, NOW, null, { betId: orig.betId, mode: "fade" });
    expect(faded.ok).toBe(true);
    await settleOpenBets(db, provider, LATER);
    expect(await earned("bob")).toEqual(expect.arrayContaining(["first_win", "contrarian"]));
    expect(await earned("alice")).not.toContain("contrarian");
  });

  it("Tastemaker: five different people tailing one bet earns it, once", async () => {
    const evs = await upcoming();
    const leg0 = ml(evs[0]!, "home");
    const orig = await placeBetForUser(db, "alice", { stake: 100, legs: [leg0] }, NOW);
    if (!orig.ok) throw new Error(orig.message);
    await setShareOpenPicks(db, "alice", true);
    for (const id of ["t1", "t2", "t3", "t4", "t5"]) {
      await addUser(id);
      await joinGroupForUser(db, id, (await db.select().from(schema.groups))[0]!.inviteCode, NOW);
    }
    for (const [i, id] of ["t1", "t2", "t3", "t4"].entries()) {
      expect((await placeBetForUser(db, id, { stake: 50, legs: [leg0] }, NOW, null, { betId: orig.betId, mode: "tail" })).ok).toBe(true);
      expect(await earned("alice"), `after ${i + 1}`).not.toContain("tastemaker");
    }
    // a fade by a fifth person does not count; a tail does
    const prep = await prepareTail(db, "t5", orig.betId, "fade", NOW);
    if (!prep.ok) throw new Error(prep.message);
    await placeBetForUser(db, "t5", { stake: 50, legs: prep.legs.map((l) => ({ selectionId: l.selectionId, eventId: l.eventId, americanOdds: l.americanOdds, line: l.line })) }, NOW, null, { betId: orig.betId, mode: "fade" });
    expect(await earned("alice")).not.toContain("tastemaker");
    expect((await placeBetForUser(db, "t5", { stake: 50, legs: [leg0] }, NOW, null, { betId: orig.betId, mode: "tail" })).ok).toBe(true);
    expect(await earned("alice")).toContain("tastemaker");
    expect((await activityKeys()).filter((k) => k === "ach:alice:tastemaker")).toHaveLength(1);
  });
});

describe("group join and recruiter", () => {
  it("joining records one feed item per member; an invite sign-up earns the owner Recruiter", async () => {
    await addUser("dave");
    const g = (await db.select().from(schema.groups))[0]!;
    const a = await joinGroupForUser(db, "carol", g.inviteCode, NOW);
    expect(a.joined).toBe(true);
    expect((await joinGroupForUser(db, "carol", g.inviteCode, NOW)).joined).toBe(false);
    expect((await activityKeys()).filter((k) => k.startsWith("join:"))).toEqual([`join:${g.id}:carol`]);
    expect((await getFeedPage(db, "bob")).items.map((i) => i.kind)).toEqual(["group_join"]);

    expect(await registerSignup(db, "dave", g.inviteCode)).toBe(g.id);
    expect(await earned("alice")).toEqual(["founder", "recruiter"]);
    await registerSignup(db, "dave", g.inviteCode);
    expect(await earned("alice")).toEqual(["founder", "recruiter"]);
    // non-members of the group do not see its join items
    await addUser("erin");
    await followUser(db, "erin", "dave");
    expect((await getFeedPage(db, "erin")).items.filter((i) => i.kind === "group_join")).toHaveLength(0);
  });
});

describe("share-link referrals", () => {
  const referredBy = async (id: string) => (await db.select({ r: schema.user.referredByUserId }).from(schema.user).where(eq(schema.user.id, id)))[0]!.r;
  it("credits the named player once, ignores bad names and self, and defers to a group invite", async () => {
    expect(await recordShareReferral(db, "bob", "alice")).toBe(true);
    expect(await referredBy("bob")).toBe("alice");
    expect(await recordShareReferral(db, "bob", "carol")).toBe(false); // first referral wins
    expect(await referredBy("bob")).toBe("alice");
    expect(await recordShareReferral(db, "carol", "carol")).toBe(false); // no self-referral
    expect(await recordShareReferral(db, "carol", "nobody_here")).toBe(false);
    expect(await recordShareReferral(db, "carol", "<script>")).toBe(false);
    expect(await referredBy("carol")).toBeNull();
    // a sign-up that came through a group invite keeps the invite's referrer
    const g = await createGroup(db, { name: "Crew", ownerId: "alice" });
    await addUser("dave");
    await registerSignup(db, "dave", g.inviteCode);
    expect(await recordShareReferral(db, "dave", "carol")).toBe(false);
    expect(await referredBy("dave")).toBe("alice");
  });
});

describe("contest outcomes", () => {
  it("duel results reach both players' feeds and Duelist is granted once to the winner", async () => {
    const T0 = new Date(NOW.getTime() + HOUR);
    const T1 = new Date(NOW.getTime() + 3 * DAY);
    const evs = (await listUpcomingEvents(db, { now: T0, limit: 200 })).filter((e) => e.startsAt >= T0 && e.startsAt < T1);
    const duel = await createDuel(db, { challengerId: "alice", opponentId: "bob", name: "d", startsAt: T0, endsAt: T1, now: NOW });
    await acceptDuel(db, duel.id, "bob", NOW);
    await placeBetForUser(db, "alice", { stake: 500, legs: [ml(evs[0]!, "home")] }, NOW, duel.id);
    await placeBetForUser(db, "bob", { stake: 500, legs: [ml(evs[0]!, "away")] }, NOW, duel.id);
    await tick(db, provider, LATER);

    const keys = await activityKeys();
    expect(keys).toEqual(expect.arrayContaining([`duel:${duel.id}:alice`, `duel:${duel.id}:bob`]));
    const results = (await db.select().from(schema.activity)).filter((a) => a.kind === "duel_result");
    expect(results.map((r) => r.payload.result).sort()).toEqual(
      (results.some((r) => r.payload.result === "draw") ? ["draw", "draw"] : ["lost", "won"]),
    );
    const winnerId = (await db.select().from(schema.contests).where(eq(schema.contests.id, duel.id)))[0]!.winnerUserId;
    if (winnerId) expect(await earned(winnerId)).toContain("duelist");

    // idempotent re-run
    await recordContestOutcomes(db, duel.id, LATER);
    await recordContestOutcomes(db, duel.id, LATER);
    expect(await activityKeys()).toEqual(keys);
    if (winnerId) expect((await db.select().from(schema.userAchievements).where(eq(schema.userAchievements.achievementId, "duelist"))).length).toBe(1);
  });
});

describe("season isolation", () => {
  it("tailing never touches anyone else's wallet", async () => {
    const evs = await upcoming();
    const res = await placeBetForUser(db, "alice", { stake: 100, legs: [ml(evs[0]!, "home")] }, NOW);
    if (!res.ok) throw new Error(res.message);
    await setShareOpenPicks(db, "alice", true);
    const before = (await getWalletForDay(db, "alice", seasonIdFor(NOW), dayIdFor(NOW))).balance;
    await placeBetForUser(db, "bob", { stake: 100, legs: [ml(evs[0]!, "home")] }, NOW, null, { betId: res.betId, mode: "tail" });
    expect((await getWalletForDay(db, "alice", seasonIdFor(NOW), dayIdFor(NOW))).balance).toBe(before);
  });
});
