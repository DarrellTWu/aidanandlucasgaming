import { createTestDb } from "./testing";
import { ELO_START } from "@alg/core";
import type { Market, SportEvent } from "@alg/core";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  ContestError,
  acceptDuel,
  checkLedgerIntegrity,
  createContest,
  createDuel,
  createGroup,
  declineDuel,
  finalizeContest,
  getBetRecord,
  getContest,
  getContestEntry,
  getContestStandings,
  getDuelRating,
  getLeaderboardRows,
  getPeriodLeaderboardRows,
  getWalletForDay,
  getWalletWithOpenStakes,
  joinContest,
  listBetsForUser,
  listBettableContests,
  listContestBets,
  listContestsForUser,
  listIncomingChallenges,
  listLobbyTournaments,
  listOpenChallenges,
  listSettledBetsForUser,
  listTournamentFinishes,
  placeBet,
  schema,
  settleBet,
  tickContests,
  upsertEventsWithMarkets,
  type Db,
} from "./index";

const NOW = new Date("2026-12-16T15:00:00Z");
const H = 3_600_000;
const SEASON = "2026-12";
const DAY = "2026-12-16";
const EV_START = new Date(NOW.getTime() + 5 * H);
let db: Db;

async function addUser(id: string) {
  await db.insert(schema.user).values({ id, name: id, email: `${id}@x.test`, displayName: `P_${id}` });
}

const mkEvent = (id: string, league: "NBA" | "NFL", startsAt: Date): { event: SportEvent; markets: Market[] } => ({
  event: { id, league, homeTeam: "H", awayTeam: "A", startsAt, status: "scheduled", homeScore: null, awayScore: null },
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

const leg = (ev = "e1") => ({
  selectionId: `s-${ev}-h`,
  eventId: ev,
  marketType: "moneyline" as const,
  side: "home" as const,
  americanOdds: -150,
  line: null,
  impliedProbNoVig: 0.57,
});

const betIn = (userId: string, contestId: string | null, stake: number, ev = "e1") =>
  placeBet(db, { userId, seasonId: SEASON, dayId: DAY, contestId, stake, potentialPayout: stake * 2, legs: [leg(ev)] });

async function duel(opts: { opponent?: string | null; startsIn?: number; leagues?: ("NBA" | "NFL")[] } = {}) {
  return createDuel(db, {
    challengerId: "a",
    opponentId: opts.opponent === undefined ? "b" : opts.opponent,
    name: "A vs B",
    startsAt: new Date(NOW.getTime() + (opts.startsIn ?? 1) * H),
    endsAt: new Date(NOW.getTime() + 24 * H),
    leagues: opts.leagues,
    now: NOW,
  });
}

beforeEach(async () => {
  db = await createTestDb();
  for (const id of ["a", "b", "c", "d"]) await addUser(id);
  await upsertEventsWithMarkets(db, [mkEvent("e1", "NBA", EV_START), mkEvent("e2", "NFL", new Date(EV_START.getTime() + H))]);
});

describe("duels", () => {
  it("creates a pending invite duel with the challenger's contest wallet", async () => {
    const c = await duel();
    expect(c).toMatchObject({ kind: "duel", status: "pending", visibility: "invite", invitedUserId: "b", maxEntrants: 2, bankroll: 1000 });
    const entry = await getContestEntry(db, c.id, "a");
    expect(entry).not.toBeNull();
    const [w] = await db.select().from(schema.wallets).where(eq(schema.wallets.id, entry!.walletId));
    expect(w).toMatchObject({ contestId: c.id, balance: 1000, granted: 1000 });
    expect(await checkLedgerIntegrity(db, w!.id)).toBe(true);
    const ledger = await db.select().from(schema.ledgerEntries).where(eq(schema.ledgerEntries.walletId, w!.id));
    expect(ledger.map((l) => l.kind)).toEqual(["contest_grant"]);
    // challenging yourself / unknown opponent / past start are rejected
    await expect(createDuel(db, { challengerId: "a", opponentId: "a", name: "x", startsAt: EV_START, endsAt: new Date(EV_START.getTime() + H), now: NOW })).rejects.toBeInstanceOf(ContestError);
    await expect(createDuel(db, { challengerId: "a", opponentId: "ghost", name: "x", startsAt: EV_START, endsAt: new Date(EV_START.getTime() + H), now: NOW })).rejects.toMatchObject({ code: "not_found" });
    await expect(createDuel(db, { challengerId: "a", opponentId: "b", name: "x", startsAt: NOW, endsAt: new Date(NOW.getTime() + H), now: NOW })).rejects.toMatchObject({ code: "invalid" });
  });

  it("only the invited player can accept; accepting opens the duel and enters them", async () => {
    const c = await duel();
    expect((await listIncomingChallenges(db, "b", NOW)).map((r) => r.contest.id)).toEqual([c.id]);
    expect(await listIncomingChallenges(db, "c", NOW)).toEqual([]);
    await expect(acceptDuel(db, c.id, "c", NOW)).rejects.toMatchObject({ code: "forbidden" });
    await expect(acceptDuel(db, c.id, "a", NOW)).rejects.toMatchObject({ code: "forbidden" });
    const opened = await acceptDuel(db, c.id, "b", NOW);
    expect(opened.status).toBe("open");
    expect(await getContestEntry(db, c.id, "b")).not.toBeNull();
    await expect(acceptDuel(db, c.id, "b", NOW)).rejects.toMatchObject({ code: "closed" });
    expect(await listIncomingChallenges(db, "b", NOW)).toEqual([]);
  });

  it("cannot be accepted after it starts; unaccepted duels expire at startsAt", async () => {
    const c = await duel();
    const late = new Date(NOW.getTime() + H);
    await expect(acceptDuel(db, c.id, "b", late)).rejects.toMatchObject({ code: "closed" });
    expect((await tickContests(db, new Date(NOW.getTime() + H - 1))).expired).toBe(0);
    expect((await tickContests(db, late)).expired).toBe(1);
    expect((await getContest(db, c.id))?.status).toBe("cancelled");
    expect((await tickContests(db, late)).expired).toBe(0);
  });

  it("decline cancels (invitee or challenger only)", async () => {
    const c = await duel();
    await expect(declineDuel(db, c.id, "c")).rejects.toMatchObject({ code: "forbidden" });
    expect(await declineDuel(db, c.id, "b")).toBe(true);
    expect((await getContest(db, c.id))?.status).toBe("cancelled");
    expect((await getContest(db, c.id))?.finalizedAt).toBeInstanceOf(Date); // same as expiry
    expect(await declineDuel(db, c.id, "b")).toBe(false);
    const c2 = await duel({ opponent: null });
    expect(await declineDuel(db, c2.id, "a")).toBe(true);
  });

  it("open challenges: anyone but the challenger can accept; list sorted by rating proximity", async () => {
    await db.insert(schema.duelRatings).values([
      { userId: "a", rating: 1500 },
      { userId: "b", rating: 1210 },
      { userId: "c", rating: 1000 },
    ]);
    const ca = await duel({ opponent: null }); // challenger a (1500)
    const cb = await createDuel(db, { challengerId: "b", opponentId: null, name: "b open", startsAt: new Date(NOW.getTime() + H), endsAt: new Date(NOW.getTime() + 24 * H), now: NOW });
    const cc = await createDuel(db, { challengerId: "c", opponentId: null, name: "c open", startsAt: new Date(NOW.getTime() + H), endsAt: new Date(NOW.getTime() + 24 * H), now: NOW });
    // viewer d is unrated (1200): b (10) < c (200) < a (300)
    expect((await listOpenChallenges(db, "d", NOW)).map((r) => r.contest.id)).toEqual([cb.id, cc.id, ca.id]);
    // own challenges are excluded
    expect((await listOpenChallenges(db, "a", NOW)).map((r) => r.contest.id)).not.toContain(ca.id);
    await acceptDuel(db, ca.id, "d", NOW);
    expect((await listOpenChallenges(db, "d", NOW)).map((r) => r.contest.id)).toEqual([cb.id, cc.id]);
  });

  it("caps unanswered challenges per player", async () => {
    for (let i = 0; i < 10; i++) await duel({ opponent: null });
    await expect(duel({ opponent: null })).rejects.toMatchObject({ code: "limit" });
  });

  it("finalizes with a winner, updates Elo in one transaction, and is idempotent", async () => {
    const c = await acceptedDuel();
    await betIn("a", c.id, 100); // a stakes 100 on e1
    await betIn("b", c.id, 200);
    const [betA] = await listContestBets(db, c.id).then((l) => l.filter((b) => b.userId === "a"));
    const [betB] = await listContestBets(db, c.id).then((l) => l.filter((b) => b.userId === "b"));
    // not final while bets are open or window is open
    expect(await finalizeContest(db, c.id, new Date(c.endsAt.getTime() + 1))).toBe(false);
    await settleBet(db, { betId: betA!.id, legResults: [{ legId: betA!.legs[0]!.id, result: "won" }], status: "won", payout: 150 });
    await settleBet(db, { betId: betB!.id, legResults: [{ legId: betB!.legs[0]!.id, result: "lost" }], status: "lost", payout: 0 });
    expect(await finalizeContest(db, c.id, new Date(c.endsAt.getTime() - 1))).toBe(false);
    const end = new Date(c.endsAt.getTime() + 1);
    expect(await finalizeContest(db, c.id, end)).toBe(true);
    expect(await finalizeContest(db, c.id, end)).toBe(false);
    const done = (await getContest(db, c.id))!;
    expect(done).toMatchObject({ status: "final", winnerUserId: "a" });
    expect(await getDuelRating(db, "a")).toMatchObject({ rating: 1216, wins: 1, losses: 0, draws: 0 });
    expect(await getDuelRating(db, "b")).toMatchObject({ rating: 1184, wins: 0, losses: 1, draws: 0 });
    const entry = await getContestEntry(db, c.id, "a");
    expect(entry).toMatchObject({ finalRank: 1, finalScore: 1050, played: true, ratingBefore: ELO_START, ratingAfter: 1216 });
    expect(await getContestEntry(db, c.id, "b")).toMatchObject({ finalRank: 2, finalScore: 800 });
    // a repeat finalize did not double count
    expect((await getDuelRating(db, "a")).wins).toBe(1);
  });

  it("draws when neither player bets or balances are equal", async () => {
    const c = await acceptedDuel();
    const t = new Date(c.endsAt.getTime() + 1);
    expect((await tickContests(db, t)).finalized).toBe(1);
    expect((await getContest(db, c.id))?.winnerUserId).toBeNull();
    expect(await getDuelRating(db, "a")).toMatchObject({ rating: 1200, draws: 1 });
    expect(await getDuelRating(db, "b")).toMatchObject({ rating: 1200, draws: 1 });
    expect(await getContestEntry(db, c.id, "a")).toMatchObject({ finalRank: null, played: false });
  });

  async function acceptedDuel() {
    const c = await duel();
    return acceptDuel(db, c.id, "b", NOW);
  }
});

describe("tournaments", () => {
  const tournament = (over: Partial<Parameters<typeof createContest>[1]> = {}) =>
    createContest(db, {
      kind: "tournament",
      name: "NBA Night",
      createdBy: null,
      visibility: "public",
      leagues: ["NBA"],
      startsAt: new Date(NOW.getTime() + 2 * H),
      endsAt: new Date(NOW.getTime() + 12 * H),
      now: NOW,
      ...over,
    });

  it("system tournaments are idempotent by key", async () => {
    const a = await tournament({ systemKey: "nba-night:2026-12-16" });
    const b = await tournament({ systemKey: "nba-night:2026-12-16", name: "other" });
    expect(b.id).toBe(a.id);
    expect(a.status).toBe("open");
    expect(await db.select().from(schema.contests)).toHaveLength(1);
  });

  it("join is idempotent, free, and gives a 1,000 contest bankroll without touching the season wallet", async () => {
    const t = await tournament();
    const season = await getWalletForDay(db, "a", SEASON, DAY);
    const e1 = await joinContest(db, t.id, "a", NOW);
    const e2 = await joinContest(db, t.id, "a", NOW);
    expect(e2.walletId).toBe(e1.walletId);
    expect((await getWalletForDay(db, "a", SEASON, DAY)).balance).toBe(season.balance);
    expect(await db.select().from(schema.wallets).where(eq(schema.wallets.contestId, t.id))).toHaveLength(1);
    expect((await listBettableContests(db, "a", NOW)).map((r) => [r.contest.id, r.balance])).toEqual([[t.id, 1000]]);
    expect((await listLobbyTournaments(db, "a")).map((r) => r.contest.id)).toEqual([t.id]);
    expect((await listContestsForUser(db, "a")).map((r) => r.contest.id)).toEqual([t.id]);
  });

  it("duels cannot be joined directly; closed and full contests refuse entry", async () => {
    const d = await duel({ opponent: null });
    await expect(joinContest(db, d.id, "c", NOW)).rejects.toMatchObject({ code: "forbidden" });
    const t = await tournament({ maxEntrants: 1 });
    await joinContest(db, t.id, "a", NOW);
    await expect(joinContest(db, t.id, "b", NOW)).rejects.toMatchObject({ code: "full" });
    const over = new Date(NOW.getTime() + 13 * H);
    await expect(joinContest(db, (await tournament({ name: "t2" })).id, "b", over)).rejects.toMatchObject({ code: "closed" });
  });

  it("late entry is allowed until the first eligible game starts", async () => {
    // window opened at 14:00Z; e1 (NBA) starts 20:00Z
    const t = await tournament({ startsAt: new Date(NOW.getTime() - H), now: new Date(NOW.getTime() - 2 * H) });
    expect(t.status).toBe("open");
    await tickContests(db, NOW);
    expect((await getContest(db, t.id))?.status).toBe("live");
    await expect(joinContest(db, t.id, "a", NOW)).resolves.toBeTruthy();
    // after e1 tips off, entry closes
    await expect(joinContest(db, t.id, "b", new Date(EV_START.getTime() + 1))).rejects.toMatchObject({ code: "closed" });
  });

  it("group tournaments require membership", async () => {
    const g = await createGroup(db, { name: "G", ownerId: "a" });
    await expect(tournament({ createdBy: "b", groupId: g.id, visibility: "group" })).rejects.toMatchObject({ code: "forbidden" });
    const t = await tournament({ createdBy: "a", groupId: g.id, visibility: "group" });
    await expect(joinContest(db, t.id, "b", NOW)).rejects.toMatchObject({ code: "forbidden" });
    await db.insert(schema.groupMembers).values({ groupId: g.id, userId: "b" });
    await expect(joinContest(db, t.id, "b", NOW)).resolves.toBeTruthy();
    expect((await listLobbyTournaments(db, "c")).map((r) => r.contest.id)).not.toContain(t.id);
    expect((await listLobbyTournaments(db, "b")).map((r) => r.contest.id)).toContain(t.id);
  });

  it("standings rank balance + open stakes; non-bettors last; ties share rank; finishes recorded", async () => {
    const t = await tournament({ startsAt: new Date(NOW.getTime() + H), endsAt: new Date(NOW.getTime() + 24 * H) });
    for (const u of ["a", "b", "c", "d"]) await joinContest(db, t.id, u, NOW);
    await betIn("a", t.id, 100); // open stake counted at cost
    await betIn("b", t.id, 100);
    await betIn("c", t.id, 300);
    const bets = await listContestBets(db, t.id);
    const of = (u: string) => bets.find((b) => b.userId === u)!;
    // a and b settle as pushes (stake back), c loses
    for (const u of ["a", "b"]) await settleBet(db, { betId: of(u).id, legResults: [{ legId: of(u).legs[0]!.id, result: "push" }], status: "push", payout: 100 });
    await settleBet(db, { betId: of("c").id, legResults: [{ legId: of("c").legs[0]!.id, result: "lost" }], status: "lost", payout: 0 });
    const s = await getContestStandings(db, t.id);
    expect(s.map((r) => [r.userId, r.rank, r.score])).toEqual([["a", 1, 1000], ["b", 1, 1000], ["c", 3, 700], ["d", null, 1000]]);
    expect((await tickContests(db, new Date(NOW.getTime() + 25 * H))).finalized).toBe(1);
    const finishes = await listTournamentFinishes(db, "c");
    expect(finishes).toMatchObject([{ name: "NBA Night", finalRank: 3, entrants: 4 }]);
    expect((await listTournamentFinishes(db, "d"))[0]!.finalRank).toBeNull();
    // tournaments never touch duel ratings
    expect(await getDuelRating(db, "a")).toMatchObject({ rating: 1200, wins: 0 });
  });
});

describe("contest bets stay out of the season game", () => {
  it("a contest bet does not change the season wallet, leaderboards, bet lists, record or open stakes", async () => {
    const season0 = await getWalletForDay(db, "a", SEASON, DAY);
    await getWalletForDay(db, "b", SEASON, DAY);
    const t = await createContest(db, {
      kind: "tournament", name: "T", createdBy: null, visibility: "public", startsAt: new Date(NOW.getTime() + H), endsAt: new Date(NOW.getTime() + 24 * H), now: NOW,
    });
    await joinContest(db, t.id, "a", NOW);

    const before = {
      lb: await getLeaderboardRows(db, SEASON),
      wk: await getPeriodLeaderboardRows(db, SEASON),
      lg: await getPeriodLeaderboardRows(db, SEASON, { league: "NBA" }),
    };
    const bet = await betIn("a", t.id, 400);
    expect(bet.contestId).toBe(t.id);
    await settleBet(db, { betId: bet.id, legResults: [{ legId: bet.legs[0]!.id, result: "won" }], status: "won", payout: 800 });

    // season wallet untouched, and still exactly one season wallet per season
    const season1 = await getWalletForDay(db, "a", SEASON, DAY);
    expect(season1.id).toBe(season0.id);
    expect(season1.balance).toBe(season0.balance);
    expect(season1.contestId).toBeNull();
    expect((await getWalletWithOpenStakes(db, "a", SEASON))!.id).toBe(season0.id);
    // leaderboards (season, weekly/period, league, group filter) are byte-for-byte unchanged
    expect(await getLeaderboardRows(db, SEASON)).toEqual(before.lb);
    expect(await getPeriodLeaderboardRows(db, SEASON)).toEqual(before.wk);
    expect(await getPeriodLeaderboardRows(db, SEASON, { league: "NBA" })).toEqual(before.lg);
    const g = await createGroup(db, { name: "G", ownerId: "a" });
    expect((await getLeaderboardRows(db, SEASON, { groupId: g.id }))[0]).toMatchObject({ settledBets: 0, balance: season0.balance });
    // season bet lists and all-time record exclude it
    expect(await listBetsForUser(db, "a", SEASON)).toEqual([]);
    expect(await listSettledBetsForUser(db, "a", 10)).toEqual([]);
    expect(await getBetRecord(db, "a")).toEqual({ won: 0, lost: 0, push: 0 });
    // contest wallet moved: 1000 - 400 + 800
    expect((await getContestStandings(db, t.id))[0]).toMatchObject({ balance: 1400, score: 1400 });
    const entry = (await getContestEntry(db, t.id, "a"))!;
    expect(await checkLedgerIntegrity(db, entry.walletId)).toBe(true);

    // and a season bet still works alongside, without affecting the contest wallet
    await betIn("a", null, 100);
    expect((await listBetsForUser(db, "a", SEASON)).map((b) => b.stake)).toEqual([100]);
    expect((await getContestStandings(db, t.id))[0]!.balance).toBe(1400);
  });

  it("contest stakes are limited to the contest bankroll", async () => {
    const t = await createContest(db, {
      kind: "tournament", name: "T", createdBy: null, visibility: "public", startsAt: new Date(NOW.getTime() + H), endsAt: new Date(NOW.getTime() + 24 * H), now: NOW,
    });
    await joinContest(db, t.id, "a", NOW);
    await expect(betIn("a", t.id, 1001)).rejects.toThrow(/Insufficient/);
    // no contest wallet -> not found, even though the season wallet could cover it
    await expect(betIn("b", t.id, 10)).rejects.toThrow(/not found/);
  });

  it("two wallets per user per season are allowed only when one is a contest wallet", async () => {
    await getWalletForDay(db, "a", SEASON, DAY);
    await expect(
      db.insert(schema.wallets).values({ userId: "a", seasonId: SEASON, balance: 1, granted: 1 }),
    ).rejects.toThrow();
  });
});
