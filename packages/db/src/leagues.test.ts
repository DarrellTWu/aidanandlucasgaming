import { createTestDb } from "./testing";
import type { Market, SportEvent } from "@alg/core";
import { beforeEach, describe, expect, it } from "vitest";
import {
  createGroup,
  createLeague,
  getContest,
  getLeagueDetail,
  getLeagueLinkForContest,
  joinGroupByCode,
  joinLeague,
  leaveLeague,
  listContestBets,
  listGroupLeagues,
  listLeaguesForUser,
  placeBet,
  schema,
  settleBet,
  tickContests,
  tickLeagues,
  upsertEventsWithMarkets,
  type Db,
} from "./index";

const NOW = new Date("2026-12-16T15:00:00Z"); // Wednesday; Mondays left in Dec: 21, 28
const W1 = new Date("2026-12-21T05:00:00Z");
const W2 = new Date("2026-12-28T05:00:00Z");
const JAN4 = new Date("2027-01-04T05:00:00Z");
const H = 3_600_000;
let db: Db;
let groupId: string;

const users = ["a", "b", "c", "d", "e"];

beforeEach(async () => {
  db = await createTestDb();
  for (const id of users) await db.insert(schema.user).values({ id, name: id, email: `${id}@x.test`, displayName: `P_${id}` });
  const g = await createGroup(db, { name: "Crew", ownerId: "a" });
  groupId = g.id;
  for (const id of users.slice(1)) await joinGroupByCode(db, id, g.inviteCode);
  const mk = (id: string): { event: SportEvent; markets: Market[] } => ({
    event: { id, league: "NBA", homeTeam: "H", awayTeam: "A", startsAt: new Date(W1.getTime() + H), status: "scheduled", homeScore: null, awayScore: null },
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

const create = (over: Partial<Parameters<typeof createLeague>[1]> = {}) =>
  createLeague(db, { name: "December League", groupId, createdBy: "a", leagueFilter: null, monthId: "2026-12", now: NOW, ...over });

async function playOut(contestId: string, winner: string | null, loser?: string) {
  if (!winner) return;
  for (const u of [winner, loser!]) {
    await placeBet(db, {
      userId: u,
      seasonId: "2026-12",
      dayId: "2026-12-21",
      contestId,
      stake: 100,
      potentialPayout: 200,
      legs: [{ selectionId: "s-e1-h", eventId: "e1", marketType: "moneyline", side: "home", americanOdds: -150, line: null, impliedProbNoVig: 0.57 }],
    });
  }
  for (const b of await listContestBets(db, contestId)) {
    const won = b.userId === winner;
    await settleBet(db, { betId: b.id, legResults: [{ legId: b.legs[0]!.id, result: won ? "push" : "lost" }], status: won ? "push" : "lost", payout: won ? 100 : 0 });
  }
}

/** Plays every started, unresolved duel of a stage: the lower user id wins. */
async function playStage(leagueId: string, stage: string) {
  const d = (await getLeagueDetail(db, leagueId))!;
  for (const m of d.matches.filter((x) => x.stage === stage && x.contestId && !x.resolved)) {
    const [w, l] = [m.userA!.id, m.userB!.id].sort();
    await playOut(m.contestId!, w!, l!);
  }
}

describe("league creation", () => {
  it("creates an open league with the creator joined and the month's remaining Mondays", async () => {
    const l = await create();
    expect(l).toMatchObject({ status: "open", weeks: 2, monthId: "2026-12", startsAt: W1 });
    expect((await getLeagueDetail(db, l.id))!.members.map((m) => m.userId)).toEqual(["a"]);
  });

  it("validates: members only, one active league per group, enough weeks", async () => {
    await db.insert(schema.user).values({ id: "x", name: "x", email: "x@x.test", displayName: "P_x" });
    await expect(create({ createdBy: "x" })).rejects.toMatchObject({ code: "forbidden" });
    await expect(create({ now: new Date("2026-12-23T12:00:00Z") })).rejects.toMatchObject({ code: "invalid" });
    await expect(create({ name: "" })).rejects.toMatchObject({ code: "invalid" });
    await create();
    await expect(create({ name: "Another" })).rejects.toMatchObject({ code: "limit" });
  });

  it("group members opt in and out before the roster locks; outsiders cannot join", async () => {
    const l = await create();
    await db.insert(schema.user).values({ id: "x", name: "x", email: "x@x.test", displayName: "P_x" });
    await expect(joinLeague(db, l.id, "x", NOW)).rejects.toMatchObject({ code: "forbidden" });
    await joinLeague(db, l.id, "b", NOW);
    await joinLeague(db, l.id, "b", NOW);
    expect((await getLeagueDetail(db, l.id))!.members).toHaveLength(2);
    await leaveLeague(db, l.id, "b", NOW);
    expect((await getLeagueDetail(db, l.id))!.members).toHaveLength(1);
    await expect(joinLeague(db, l.id, "c", W1)).rejects.toMatchObject({ code: "closed" });
    expect((await listGroupLeagues(db, groupId, "a"))[0]).toMatchObject({ members: 1, joined: true, groupName: "Crew" });
    expect((await listLeaguesForUser(db, "c")).map((x) => x.league.id)).toEqual([l.id]);
  });

  it("cancels at lock time with fewer than two members", async () => {
    const l = await create();
    expect((await tickLeagues(db, new Date(W1.getTime() - 1))).locked).toBe(0);
    expect(await tickLeagues(db, W1)).toMatchObject({ cancelled: 1, locked: 0 });
    expect((await getLeagueDetail(db, l.id))!.league.status).toBe("cancelled");
  });
});

describe("a four-player league with playoffs", () => {
  async function startFour() {
    const l = await create();
    for (const u of ["b", "c", "d"]) await joinLeague(db, l.id, u, NOW);
    return l;
  }

  it("schedules a round robin, plays the regular week, then semis and a final", async () => {
    const l = await startFour();
    expect(await tickLeagues(db, W1)).toMatchObject({ locked: 1, matchesCreated: 2 });
    let d = (await getLeagueDetail(db, l.id))!;
    expect(d.league).toMatchObject({ status: "live", playoffs: true });
    expect(d.matches.map((m) => [m.stage, m.week])).toEqual([["regular", 0], ["regular", 0]]);
    expect(d.matches.flatMap((m) => [m.userA!.id, m.userB!.id]).sort()).toEqual(["a", "b", "c", "d"]);
    const duel = (await getContest(db, d.matches[0]!.contestId!))!;
    expect(duel).toMatchObject({ kind: "duel", leagueId: l.id, groupId, visibility: "group", startsAt: W1, endsAt: W2 });
    expect(await getLeagueLinkForContest(db, duel.id)).toMatchObject({ leagueId: l.id, label: "Week 1" });
    expect((await tickLeagues(db, W1)).matchesCreated).toBe(0);

    await playStage(l.id, "regular");
    const t1 = new Date(W2.getTime() + 2 * H);
    await tickContests(db, t1);
    expect(await tickLeagues(db, t1)).toMatchObject({ matchesResolved: 2, matchesCreated: 2 });
    d = (await getLeagueDetail(db, l.id))!;
    expect(d.standings.map((s) => [s.wins, s.losses])).toEqual([[1, 0], [1, 0], [0, 1], [0, 1]]);
    const semis = d.matches.filter((m) => m.stage === "semi");
    expect(semis.map((m) => [m.userA!.seed, m.userB!.seed])).toEqual([[1, 4], [2, 3]]);
    expect(semis.map((m) => m.userA!.id)).toEqual([d.standings[0]!.userId, d.standings[1]!.userId]);
    expect(semis[0]!.windowStartsAt).toEqual(W2);
    expect(semis[0]!.windowEndsAt).toEqual(new Date("2026-12-31T05:00:00Z"));
    expect(semis.every((m) => m.contestId)).toBe(true);

    await playStage(l.id, "semi");
    const t2 = new Date("2026-12-31T06:00:00Z");
    await tickContests(db, t2);
    expect(await tickLeagues(db, t2)).toMatchObject({ matchesResolved: 2, matchesCreated: 1 });
    d = (await getLeagueDetail(db, l.id))!;
    const final = d.matches.find((m) => m.stage === "final")!;
    expect(final.windowStartsAt).toEqual(new Date("2026-12-31T05:00:00Z"));
    expect(final.windowEndsAt).toEqual(JAN4);
    const finalists = [final.userA!.id, final.userB!.id];
    await playStage(l.id, "final");
    const t3 = new Date(JAN4.getTime() + 2 * H);
    await tickContests(db, t3);
    const done = await tickLeagues(db, t3);
    const champ = [...finalists].sort()[0]!;
    expect(done.finalized).toEqual([{ leagueId: l.id, championUserId: champ }]);
    d = (await getLeagueDetail(db, l.id))!;
    expect(d.league).toMatchObject({ status: "final", championUserId: champ });
    expect(d.championName).toBe(`P_${champ}`);
    expect((await tickLeagues(db, t3)).finalized).toEqual([]);
  });

  it("playoff draws go to the higher seed", async () => {
    const l = await startFour();
    await tickLeagues(db, W1);
    await playStage(l.id, "regular");
    const t1 = new Date(W2.getTime() + 2 * H);
    await tickContests(db, t1);
    await tickLeagues(db, t1);
    const standings = (await getLeagueDetail(db, l.id))!.standings;
    // Nobody bets in the playoffs: every duel is a draw.
    const t2 = new Date("2026-12-31T06:00:00Z");
    await tickContests(db, t2);
    await tickLeagues(db, t2);
    const d = (await getLeagueDetail(db, l.id))!;
    expect(d.matches.filter((m) => m.stage === "semi").map((m) => m.winnerUserId)).toEqual([standings[0]!.userId, standings[1]!.userId]);
    const t3 = new Date(JAN4.getTime() + 2 * H);
    await tickContests(db, t3);
    expect((await tickLeagues(db, t3)).finalized).toEqual([{ leagueId: l.id, championUserId: standings[0]!.userId }]);
  });
});

describe("a three-player league without playoffs", () => {
  it("rotates byes, needs no playoffs and crowns the standings leader", async () => {
    const l = await create();
    for (const u of ["b", "c"]) await joinLeague(db, l.id, u, NOW);
    await tickLeagues(db, W1);
    let d = (await getLeagueDetail(db, l.id))!;
    expect(d.league.playoffs).toBe(false);
    // Two regular weeks: each has one real match and one bye, to different players.
    const byes = d.matches.filter((m) => m.bye);
    expect(byes).toHaveLength(2);
    expect(new Set(byes.map((m) => m.userA!.id)).size).toBe(2);
    expect(byes.every((m) => m.resolved)).toBe(true);
    expect(d.matches.filter((m) => !m.bye && m.week === 0)).toHaveLength(1);

    await playStage(l.id, "regular");
    const t1 = new Date(W2.getTime() + 2 * H);
    await tickContests(db, t1);
    expect((await tickLeagues(db, t1)).matchesResolved).toBe(1);
    await playStage(l.id, "regular");
    const t2 = new Date(JAN4.getTime() + 2 * H);
    await tickContests(db, t2);
    const r = await tickLeagues(db, t2);
    d = (await getLeagueDetail(db, l.id))!;
    expect(d.league.status).toBe("final");
    expect(r.finalized).toEqual([{ leagueId: l.id, championUserId: d.standings[0]!.userId }]);
    expect(d.standings.map((s) => s.byes)).toEqual(expect.arrayContaining([1]));
    expect(d.standings.reduce((n, s) => n + s.wins, 0)).toBe(2);
  });
});
