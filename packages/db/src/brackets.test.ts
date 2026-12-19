import { createTestDb } from "./testing";
import type { Market, SportEvent } from "@alg/core";
import { beforeEach, describe, expect, it } from "vitest";
import {
  createBracket,
  createGroup,
  getBracketDetail,
  getBracketLinkForContest,
  getContest,
  getDuelRating,
  joinBracket,
  joinGroupByCode,
  listBracketsForUser,
  listContestBets,
  listGroupBrackets,
  placeBet,
  schema,
  settleBet,
  startBracket,
  tickBrackets,
  tickContests,
  upsertEventsWithMarkets,
  type Db,
} from "./index";

const NOW = new Date("2026-12-16T15:00:00Z"); // Wednesday
const FIRST = new Date("2026-12-17T05:00:00Z"); // midnight New York, Thursday
const H = 3_600_000;
const DAY = 24 * H;
let db: Db;
let groupId: string;
let code: string;

const names = ["a", "b", "c", "d", "e", "f", "g", "h", "i"];

beforeEach(async () => {
  db = await createTestDb();
  for (const id of names) await db.insert(schema.user).values({ id, name: id, email: `${id}@x.test`, displayName: `P_${id}` });
  const g = await createGroup(db, { name: "Crew", ownerId: "a" });
  groupId = g.id;
  code = g.inviteCode;
  for (const id of names.slice(1)) await joinGroupByCode(db, id, code);
  const mk = (id: string): { event: SportEvent; markets: Market[] } => ({
    event: { id, league: "NBA", homeTeam: "H", awayTeam: "A", startsAt: new Date(FIRST.getTime() + H), status: "scheduled", homeScore: null, awayScore: null },
    markets: [
      {
        id: `m-${id}`,
        eventId: id,
        type: "moneyline",
        status: "open",
        selections: [
          { id: `s-${id}-h`, marketId: `m-${id}`, side: "home", americanOdds: -150, line: null },
          { id: `s-${id}-a`, marketId: `m-${id}`, side: "away", americanOdds: 130, line: null },
        ],
      },
    ],
  });
  await upsertEventsWithMarkets(db, [mk("e1")]);
});

const create = (over: Partial<Parameters<typeof createBracket>[1]> = {}) =>
  createBracket(db, { name: "Cup", createdBy: "a", groupId, league: "NBA", size: 8, firstRoundStartsAt: FIRST, now: NOW, ...over });

async function enterAll(id: string, users: string[]) {
  for (const u of users) await joinBracket(db, id, u, NOW);
}

/** Both players bet 100; the winner pushes (1000), the loser loses (900). winner null = nobody bets (draw). */
async function playOut(contestId: string, winner: string | null, loser?: string) {
  if (!winner) return;
  const bets = async () => listContestBets(db, contestId);
  for (const u of [winner, loser!]) {
    await placeBet(db, {
      userId: u,
      seasonId: "2026-12",
      dayId: "2026-12-17",
      contestId,
      stake: 100,
      potentialPayout: 200,
      legs: [{ selectionId: "s-e1-h", eventId: "e1", marketType: "moneyline", side: "home", americanOdds: -150, line: null, impliedProbNoVig: 0.57 }],
    });
  }
  for (const b of await bets()) {
    const won = b.userId === winner;
    await settleBet(db, {
      betId: b.id,
      legResults: [{ legId: b.legs[0]!.id, result: won ? "push" : "lost" }],
      status: won ? "push" : "lost",
      payout: won ? 100 : 0,
    });
  }
}

const matchesOf = async (id: string) => (await getBracketDetail(db, id))!.matches;

describe("bracket creation and entry", () => {
  it("creates an open group bracket with the creator entered", async () => {
    const b = await create();
    expect(b).toMatchObject({ status: "open", visibility: "group", cadence: "daily", maxEntrants: 8 });
    expect((await getBracketDetail(db, b.id))!.entrants.map((e) => e.userId)).toEqual(["a"]);
  });

  it("validates size, start date, group membership and the per-user limit", async () => {
    await expect(create({ size: 6 })).rejects.toMatchObject({ code: "invalid" });
    await expect(create({ firstRoundStartsAt: new Date("2026-12-17T10:00:00Z") })).rejects.toMatchObject({ code: "invalid" });
    await db.insert(schema.user).values({ id: "x", name: "x", email: "x@x.test", displayName: "P_x" });
    await expect(create({ createdBy: "x" })).rejects.toMatchObject({ code: "forbidden" });
    await create();
    await create();
    await create();
    await expect(create()).rejects.toMatchObject({ code: "limit" });
  });

  it("group brackets admit only members; invite brackets need the code; full brackets refuse", async () => {
    const g = await create();
    await db.insert(schema.user).values({ id: "x", name: "x", email: "x@x.test", displayName: "P_x" });
    await expect(joinBracket(db, g.id, "x", NOW)).rejects.toMatchObject({ code: "forbidden" });
    await joinBracket(db, g.id, "b", NOW);
    await joinBracket(db, g.id, "b", NOW); // idempotent
    expect((await getBracketDetail(db, g.id))!.entrants).toHaveLength(2);

    const inv = await create({ groupId: null, size: 4 });
    expect(inv.visibility).toBe("invite");
    await expect(joinBracket(db, inv.id, "x", NOW)).rejects.toMatchObject({ code: "forbidden" });
    await expect(joinBracket(db, inv.id, "x", NOW, "wrong")).rejects.toMatchObject({ code: "forbidden" });
    await joinBracket(db, inv.id, "x", NOW, inv.inviteCode);
    await joinBracket(db, inv.id, "b", NOW, inv.inviteCode);
    await joinBracket(db, inv.id, "c", NOW, inv.inviteCode);
    await expect(joinBracket(db, inv.id, "d", NOW, inv.inviteCode)).rejects.toMatchObject({ code: "full" });
  });

  it("only the creator can start, with at least 3 entrants; joins close at start", async () => {
    const b = await create();
    await joinBracket(db, b.id, "b", NOW);
    await expect(startBracket(db, b.id, "a", NOW)).rejects.toMatchObject({ code: "invalid" });
    await joinBracket(db, b.id, "c", NOW);
    await expect(startBracket(db, b.id, "b", NOW)).rejects.toMatchObject({ code: "forbidden" });
    await startBracket(db, b.id, "a", NOW);
    await expect(startBracket(db, b.id, "a", NOW)).rejects.toMatchObject({ code: "closed" });
    await expect(joinBracket(db, b.id, "d", NOW)).rejects.toMatchObject({ code: "closed" });
    expect((await listGroupBrackets(db, groupId, "a"))[0]).toMatchObject({ entrants: 3, entered: true, groupName: "Crew" });
    expect((await listBracketsForUser(db, "b")).map((x) => x.bracket.id)).toEqual([b.id]);
  });

  it("the tick auto-starts at the first round, or cancels with too few entrants", async () => {
    const ok = await create();
    await enterAll(ok.id, ["b", "c"]);
    const tooFew = await create();
    expect((await tickBrackets(db, new Date(FIRST.getTime() - 1))).started).toBe(0);
    const r = await tickBrackets(db, FIRST);
    expect(r).toMatchObject({ started: 1, cancelled: 1 });
    expect((await getBracketDetail(db, ok.id))!.bracket.status).toBe("live");
    expect((await getBracketDetail(db, tooFew.id))!.bracket.status).toBe("cancelled");
  });
});

describe("running a bracket", () => {
  it("seeds by duel rating and gives the top seeds byes (5 entrants)", async () => {
    // Ratings: e > d > c > b > a so seeds follow.
    const rating = { e: 1500, d: 1400, c: 1300, b: 1250, a: 1100 } as const;
    for (const [userId, r] of Object.entries(rating)) await db.insert(schema.duelRatings).values({ userId, rating: r });
    const b = await create();
    await enterAll(b.id, ["b", "c", "d", "e"]);
    await startBracket(db, b.id, "a", NOW);
    const d = (await getBracketDetail(db, b.id))!;
    expect(d.entrants.map((e) => [e.userId, e.seed])).toEqual([["e", 1], ["d", 2], ["c", 3], ["b", 4], ["a", 5]]);
    expect(d.bracket.rounds).toBe(3);
    const r0 = d.matches.filter((m) => m.round === 0);
    expect(r0.filter((m) => m.bye).map((m) => (m.userA ?? m.userB)!.id).sort()).toEqual(["c", "d", "e"]);
    const real = r0.find((m) => !m.bye)!;
    expect([real.userA?.id, real.userB?.id]).toEqual(["b", "a"]); // 4 v 5
    // byes already advanced into round 1
    const r1 = d.matches.filter((m) => m.round === 1);
    expect(r1.map((m) => [m.userA?.id ?? null, m.userB?.id ?? null])).toEqual([["e", null], ["d", "c"]]);
  });

  it("plays a full 8-bracket to a champion, creating duels as rounds start", async () => {
    const rating = { a: 1600, b: 1500, c: 1400, d: 1300, e: 1250, f: 1200, g: 1150, h: 1100 } as const;
    for (const [userId, r] of Object.entries(rating)) await db.insert(schema.duelRatings).values({ userId, rating: r });
    const b = await create();
    await enterAll(b.id, ["b", "c", "d", "e", "f", "g", "h"]);
    await startBracket(db, b.id, "a", NOW);

    // Before the window: nothing created.
    expect((await tickBrackets(db, NOW)).matchesCreated).toBe(0);

    // Round 0 (Thursday): four duels.
    let t = new Date(FIRST.getTime() + 2 * H);
    expect((await tickBrackets(db, t)).matchesCreated).toBe(4);
    expect((await tickBrackets(db, t)).matchesCreated).toBe(0); // idempotent
    let ms = await matchesOf(b.id);
    const r0 = ms.filter((m) => m.round === 0);
    expect(r0.every((m) => m.contestId && m.contestStatus === "live")).toBe(true);
    const duel = (await getContest(db, r0[0]!.contestId!))!;
    expect(duel).toMatchObject({ kind: "duel", bracketId: b.id, groupId, visibility: "group", maxEntrants: 2 });
    expect(duel.startsAt).toEqual(FIRST);
    expect(duel.endsAt).toEqual(new Date(FIRST.getTime() + DAY));
    expect(await getBracketLinkForContest(db, duel.id)).toMatchObject({ bracketId: b.id, roundLabel: "Quarterfinals" });

    // Upset in 1v8? No: 1 beats 8, 5 beats 4 (upset), 2 beats 7, 6 beats 3 (upset). Seeds: a1 b2 c3 d4 e5 f6 g7 h8.
    const winners = new Map([["a", "h"], ["e", "d"], ["b", "g"], ["f", "c"]]);
    for (const m of r0) {
      const w = [m.userA!.id, m.userB!.id].find((u) => winners.has(u))!;
      await playOut(m.contestId!, w, winners.get(w)!);
    }
    t = new Date(FIRST.getTime() + DAY + 6 * H);
    expect((await tickContests(db, t)).finalized).toBe(4);
    // Round 0 resolves; round 1 duels start in the next day's window.
    const r = await tickBrackets(db, t);
    expect(r).toMatchObject({ matchesResolved: 4, matchesCreated: 2 });
    ms = await matchesOf(b.id);
    const sf = ms.filter((m) => m.round === 1);
    expect(sf.map((m) => [m.userA!.id, m.userB!.id])).toEqual([["a", "e"], ["b", "f"]]);
    expect(ms.find((m) => m.round === 0 && m.slot === 1)).toMatchObject({ winnerUserId: "e", decidedBy: "score" });
    expect((await getContest(db, sf[0]!.contestId!))!.startsAt).toEqual(new Date(FIRST.getTime() + DAY));

    // Semis: a beats e; draw between b and f (nobody bets) -> higher seed b advances.
    await playOut(sf[0]!.contestId!, "a", "e");
    t = new Date(FIRST.getTime() + 2 * DAY + 6 * H);
    expect((await tickContests(db, t)).finalized).toBe(2);
    expect(await tickBrackets(db, t)).toMatchObject({ matchesResolved: 2, matchesCreated: 1 });
    ms = await matchesOf(b.id);
    expect(ms.find((m) => m.round === 1 && m.slot === 1)).toMatchObject({ winnerUserId: "b", decidedBy: "seed" });
    const final = ms.find((m) => m.round === 2)!;
    expect([final.userA!.id, final.userB!.id]).toEqual(["a", "b"]);
    expect((await getContest(db, final.contestId!))!.startsAt).toEqual(new Date(FIRST.getTime() + 2 * DAY));

    // Final: b beats a. Champion b.
    await playOut(final.contestId!, "b", "a");
    t = new Date(FIRST.getTime() + 3 * DAY + 6 * H);
    await tickContests(db, t);
    const done = await tickBrackets(db, t);
    expect(done.finalized).toEqual([{ bracketId: b.id, championUserId: "b" }]);
    const detail = (await getBracketDetail(db, b.id))!;
    expect(detail.bracket).toMatchObject({ status: "final", championUserId: "b" });
    expect(detail.championName).toBe("P_b");
    expect(detail.matches.find((m) => m.round === 2)).toMatchObject({ scoreA: 900, scoreB: 1000 });
    expect((await tickBrackets(db, t)).finalized).toEqual([]);
    // Bracket duels feed Elo like any duel.
    expect((await getDuelRating(db, "b")).wins).toBe(2); // beat g and a, drew f
  });

  it("pushes later rounds forward when an earlier round settles late", async () => {
    const b = await create({ size: 4 });
    await enterAll(b.id, ["b", "c", "d"]);
    await startBracket(db, b.id, "a", NOW);
    let t = new Date(FIRST.getTime() + H);
    await tickBrackets(db, t);
    const [m1, m2] = (await matchesOf(b.id)).filter((m) => m.round === 0);
    await playOut(m1!.contestId!, m1!.userA!.id, m1!.userB!.id);
    await playOut(m2!.contestId!, m2!.userA!.id, m2!.userB!.id);
    // Not settled until two days later: the Friday window is over, so the final moves to Saturday.
    t = new Date(FIRST.getTime() + 2 * DAY + 3 * H);
    await tickContests(db, t);
    await tickBrackets(db, t);
    const final = (await matchesOf(b.id)).find((m) => m.round === 1)!;
    expect(final.windowStartsAt).toEqual(new Date(FIRST.getTime() + 2 * DAY));
    expect((await getContest(db, final.contestId!))!.startsAt).toEqual(new Date(FIRST.getTime() + 2 * DAY));
  });

  it("a 3-entrant bracket: seed 1 waits in the final while 2 v 3 plays", async () => {
    const b = await create({ size: 4 });
    await enterAll(b.id, ["b", "c"]);
    await startBracket(db, b.id, "a", NOW);
    await tickBrackets(db, new Date(FIRST.getTime() + H));
    const ms = await matchesOf(b.id);
    expect(ms.filter((m) => m.round === 0 && m.contestId)).toHaveLength(1);
    expect(ms.find((m) => m.round === 1)).toMatchObject({ contestId: null });
    expect(ms.find((m) => m.round === 1)!.userA).not.toBeNull();
  });
});
