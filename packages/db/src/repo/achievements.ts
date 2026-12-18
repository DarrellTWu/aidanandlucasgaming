import {
  RARITY_ACTIVE_MIN_BETS,
  SHOWCASE_MAX,
  XP_FINISH_MIN_ENTRANTS,
  achievementById,
  achievementXp,
  deriveQuests,
  emptyFacts,
  levelForXp,
  type AchievementFacts,
  type BetFact,
  type DuelFact,
  type League,
  type TournamentFact,
} from "@alg/core";
import { and, desc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import type { Db } from "../client";
import { betLegs, bets, brackets, contestEntries, contests, events, leagues, userAchievements, userShowcase, userStreaks, xpEntries } from "../schema";
import { countReferrals } from "./groups";
import { awardXp, getQuestFacts, getXpTotal } from "./progression";

const rowsOf = <T>(res: unknown): T[] => (Array.isArray(res) ? res : (res as { rows: T[] }).rows) as T[];

export interface SeasonBetLegs {
  id: string;
  status: "won" | "lost" | "push" | "void";
  stake: number;
  payout: number | null;
  settledAt: Date | null;
  tailMode: "tail" | "fade" | null;
  seasonId: string;
  kind: NonNullable<BetFact["kind"]>;
  isLive: boolean;
  inRoundRobin: boolean;
  legs: BetFact["legs"];
}

/** Settled season bets (no contest bets) with each leg's league. Optionally one season only. */
export async function listSettledSeasonBetsWithLegs(db: Db, userId: string, seasonId?: string): Promise<SeasonBetLegs[]> {
  const rows = await db
    .select({
      id: bets.id,
      status: bets.status,
      stake: bets.stake,
      payout: bets.payout,
      settledAt: bets.settledAt,
      tailMode: bets.tailMode,
      seasonId: bets.seasonId,
      kind: bets.kind,
      isLive: bets.isLive,
      groupId: bets.groupId,
      legId: betLegs.id,
      league: events.league,
      marketType: betLegs.marketType,
      americanOdds: betLegs.americanOdds,
      result: betLegs.result,
      impliedProbNoVig: betLegs.impliedProbNoVig,
    })
    .from(bets)
    .innerJoin(betLegs, eq(betLegs.betId, bets.id))
    .innerJoin(events, eq(events.id, betLegs.eventId))
    .where(
      and(
        eq(bets.userId, userId),
        sql`${bets.contestId} is null`,
        sql`${bets.status} not in ('open', 'closed')`,
        seasonId ? eq(bets.seasonId, seasonId) : undefined,
      ),
    )
    .orderBy(bets.placedAt, bets.id, betLegs.id);
  const byId = new Map<string, SeasonBetLegs>();
  for (const r of rows) {
    let b = byId.get(r.id);
    if (!b) {
      b = {
        id: r.id,
        status: r.status as SeasonBetLegs["status"],
        stake: r.stake,
        payout: r.payout,
        settledAt: r.settledAt,
        tailMode: r.tailMode,
        seasonId: r.seasonId,
        kind: r.kind,
        isLive: r.isLive,
        inRoundRobin: r.groupId !== null,
        legs: [],
      };
      byId.set(r.id, b);
    }
    b.legs.push({
      league: r.league as League,
      marketType: r.marketType,
      americanOdds: r.americanOdds,
      result: r.result,
      impliedProbNoVig: r.impliedProbNoVig,
    });
  }
  return [...byId.values()];
}

/** Everything the pure achievement evaluators read, gathered for one player. */
export async function getAchievementFacts(db: Db, userId: string): Promise<AchievementFacts> {
  const facts = emptyFacts();
  facts.bets = (await listSettledSeasonBetsWithLegs(db, userId)).map((b) => ({
    status: b.status,
    settledAt: b.settledAt,
    tailMode: b.tailMode,
    legs: b.legs,
    kind: b.kind,
    isLive: b.isLive,
    roundRobin: b.inRoundRobin,
    profit: b.status === "won" ? (b.payout ?? 0) - b.stake : null,
  }));

  const duels = rowsOf<{ winner: string | null; own: number | null; opp: number | null }>(
    await db.execute(sql`
      select c.winner_user_id as "winner", me.rating_before as "own", opp.rating_before as "opp"
      from contest_entries me
      join contests c on c.id = me.contest_id
      join contest_entries opp on opp.contest_id = c.id and opp.user_id <> me.user_id
      where me.user_id = ${userId} and c.kind = 'duel' and c.status = 'final'
    `),
  );
  facts.duels = duels.map(
    (d): DuelFact => ({
      outcome: d.winner === null ? "draw" : d.winner === userId ? "won" : "lost",
      ownRatingBefore: d.own,
      opponentRatingBefore: d.opp,
    }),
  );

  const tourneys = await db
    .select({
      finalRank: contestEntries.finalRank,
      played: contestEntries.played,
      entrants: sql<number>`(select count(*)::int from contest_entries ce where ce.contest_id = ${contests.id})`,
    })
    .from(contestEntries)
    .innerJoin(contests, eq(contests.id, contestEntries.contestId))
    .where(and(eq(contestEntries.userId, userId), eq(contests.kind, "tournament"), eq(contests.status, "final")));
  facts.tournaments = tourneys.map((t): TournamentFact => ({ finalRank: t.played ? t.finalRank : null, entrants: t.entrants }));

  const [tail] = rowsOf<{ n: number | null }>(
    await db.execute(sql`
      select max(n)::int as n from (
        select count(distinct t.user_id) as n from bets t
        join bets o on o.id = t.tailed_from_bet_id
        where o.user_id = ${userId} and t.tail_mode = 'tail' and t.user_id <> ${userId}
        group by t.tailed_from_bet_id
      ) x
    `),
  );
  facts.maxTailers = tail?.n ?? 0;
  facts.referrals = await countReferrals(db, userId);
  facts.starterComplete = deriveQuests(await getQuestFacts(db, userId)).complete;

  const [fut] = rowsOf<{ settled: number; won: number }>(
    await db.execute(sql`
      select count(*)::int as settled, (count(*) filter (where status = 'won'))::int as won
      from bets where user_id = ${userId} and kind = 'future' and status in ('won','lost')
    `),
  );
  facts.futuresSettled = fut?.settled ?? 0;
  facts.futuresWon = fut?.won ?? 0;
  const [c] = rowsOf<{ founded: number; followers: number; reactions: number; brackets: number; leagues: number; survivor: number; weekly: number; best: number | null }>(
    await db.execute(sql`
      select
        (select count(*)::int from groups where owner_id = ${userId}) as founded,
        (select count(*)::int from follows where followee_id = ${userId}) as followers,
        (select count(*)::int from reactions where user_id = ${userId}) as reactions,
        (select count(*)::int from brackets where champion_user_id = ${userId}) as brackets,
        (select count(*)::int from leagues where champion_user_id = ${userId}) as leagues,
        (select count(*)::int from pool_entries pe join pools p on p.id = pe.pool_id
           where pe.user_id = ${userId} and pe.won = true and p.kind = 'survivor') as survivor,
        (select count(*)::int from xp_entries where user_id = ${userId} and reason = 'board_week') as weekly,
        (select min(split_part(ref, ':', 2)::int) from xp_entries where user_id = ${userId} and reason = 'board_season') as best
    `),
  );
  facts.groupsFounded = c?.founded ?? 0;
  facts.followers = c?.followers ?? 0;
  facts.reactionsGiven = c?.reactions ?? 0;
  facts.bracketTitles = c?.brackets ?? 0;
  facts.leagueTitles = c?.leagues ?? 0;
  facts.survivorWins = c?.survivor ?? 0;
  facts.weeklyTop10 = c?.weekly ?? 0;
  facts.bestSeasonRank = c?.best ?? null;
  facts.level = levelForXp(await getXpTotal(db, userId));
  const [st] = await db.select({ longest: userStreaks.longest, current: userStreaks.current }).from(userStreaks).where(eq(userStreaks.userId, userId));
  facts.bestStreak = Math.max(st?.longest ?? 0, st?.current ?? 0);
  return facts;
}

/** Idempotent: records the achievements not yet held and returns only the newly granted ids. */
export async function grantAchievements(db: Db, userId: string, ids: string[], now: Date): Promise<string[]> {
  const granted: string[] = [];
  for (const achievementId of ids) {
    const rows = await db
      .insert(userAchievements)
      .values({ userId, achievementId, earnedAt: now })
      .onConflictDoNothing({ target: [userAchievements.userId, userAchievements.achievementId] })
      .returning({ id: userAchievements.id });
    if (rows.length > 0) granted.push(achievementId);
  }
  return granted;
}

/** Pays the tier XP for each achievement id (once each, deduped by achievement id). Returns how many were newly paid. */
export async function awardAchievementXp(db: Db, userId: string, ids: string[], now: Date): Promise<number> {
  let paid = 0;
  for (const id of ids) {
    const def = achievementById(id);
    if (!def) continue;
    const r = await awardXp(db, { userId, amount: achievementXp(def.tier), reason: "achievement", ref: id, dedupeKey: `ach:${id}`, now });
    if (r.awarded) paid++;
  }
  return paid;
}

/** XP backfill: every held achievement that has not paid XP yet pays now. Cheap when there is nothing to do. */
export async function backfillAchievementXp(db: Db, userId: string, now: Date): Promise<number> {
  const rows = rowsOf<{ id: string }>(
    await db.execute(sql`
      select ua.achievement_id as id from user_achievements ua
      where ua.user_id = ${userId}
        and not exists (select 1 from xp_entries x where x.user_id = ua.user_id and x.dedupe_key = 'ach:' || ua.achievement_id)
    `),
  );
  return awardAchievementXp(db, userId, rows.map((r) => r.id), now);
}

export interface EarnedAchievement {
  achievementId: string;
  earnedAt: Date;
}

export async function listUserAchievements(
  db: Db,
  userId: string,
  window?: { start: Date; end: Date },
): Promise<EarnedAchievement[]> {
  return db
    .select({ achievementId: userAchievements.achievementId, earnedAt: userAchievements.earnedAt })
    .from(userAchievements)
    .where(
      and(
        eq(userAchievements.userId, userId),
        window ? gte(userAchievements.earnedAt, window.start) : undefined,
        window ? lt(userAchievements.earnedAt, window.end) : undefined,
      ),
    )
    .orderBy(desc(userAchievements.earnedAt), userAchievements.achievementId);
}

export interface SeasonRecapData {
  record: { won: number; lost: number; push: number };
  biggestHit: { betId: string; profit: number } | null;
  /** Net coins by league over bets whose legs are all in that league, best first */
  sports: { league: League; profit: number; bets: number }[];
  duels: { won: number; lost: number; draw: number };
}

/** Season-scoped numbers for the recap page (profit and rank come from the leaderboard rows). */
export async function getSeasonRecapData(
  db: Db,
  userId: string,
  seasonId: string,
  window: { start: Date; end: Date },
): Promise<SeasonRecapData> {
  const seasonBets = await listSettledSeasonBetsWithLegs(db, userId, seasonId);
  const record = { won: 0, lost: 0, push: 0 };
  let biggest: SeasonRecapData["biggestHit"] = null;
  const byLeague = new Map<League, { profit: number; bets: number }>();
  for (const b of seasonBets) {
    if (b.status === "won") record.won++;
    else if (b.status === "lost") record.lost++;
    else if (b.status === "push") record.push++;
    if (b.status === "won") {
      const profit = (b.payout ?? 0) - b.stake;
      if (!biggest || profit > biggest.profit) biggest = { betId: b.id, profit };
    }
    const leagues = new Set(b.legs.map((l) => l.league));
    if (leagues.size === 1 && (b.status === "won" || b.status === "lost" || b.status === "push")) {
      const league = [...leagues][0]!;
      const cur = byLeague.get(league) ?? { profit: 0, bets: 0 };
      cur.profit += b.status === "won" ? (b.payout ?? 0) - b.stake : b.status === "lost" ? -b.stake : 0;
      cur.bets++;
      byLeague.set(league, cur);
    }
  }
  const sports = [...byLeague.entries()].map(([league, v]) => ({ league, ...v })).sort((a, b) => b.profit - a.profit || a.league.localeCompare(b.league));

  const duelRows = rowsOf<{ winner: string | null }>(
    await db.execute(sql`
      select c.winner_user_id as "winner" from contest_entries me
      join contests c on c.id = me.contest_id
      where me.user_id = ${userId} and c.kind = 'duel' and c.status = 'final'
        and c.finalized_at >= ${window.start.toISOString()}::timestamptz and c.finalized_at < ${window.end.toISOString()}::timestamptz
    `),
  );
  const duels = { won: 0, lost: 0, draw: 0 };
  for (const d of duelRows) {
    if (d.winner === null) duels.draw++;
    else if (d.winner === userId) duels.won++;
    else duels.lost++;
  }
  return { record, biggestHit: biggest, sports, duels };
}

/** Season ids (newest first) for which the user has a season wallet. */
export async function listSeasonsForUser(db: Db, userId: string): Promise<string[]> {
  const rows = rowsOf<{ s: string }>(
    await db.execute(sql`select season_id as s from wallets where user_id = ${userId} and contest_id is null order by season_id desc`),
  );
  return rows.map((r) => r.s);
}

// --- Showcase ------------------------------------------------------------------------------------

/** A player's pinned achievement ids, in slot order. */
export async function getShowcase(db: Db, userId: string): Promise<string[]> {
  const rows = await db.select({ id: userShowcase.achievementId }).from(userShowcase).where(eq(userShowcase.userId, userId)).orderBy(userShowcase.slot);
  return rows.map((r) => r.id);
}

export type PinResult = "pinned" | "already" | "limit" | "not_earned";

/** Pins an earned achievement into the first free slot. Fails at SHOWCASE_MAX pins or when the badge is not earned. */
export async function pinAchievement(db: Db, userId: string, achievementId: string): Promise<PinResult> {
  return db.transaction(async (tx) => {
    const [earned] = await tx
      .select({ id: userAchievements.id })
      .from(userAchievements)
      .where(and(eq(userAchievements.userId, userId), eq(userAchievements.achievementId, achievementId)));
    if (!earned) return "not_earned";
    const pins = await tx.select({ id: userShowcase.achievementId, slot: userShowcase.slot }).from(userShowcase).where(eq(userShowcase.userId, userId));
    if (pins.some((p) => p.id === achievementId)) return "already";
    if (pins.length >= SHOWCASE_MAX) return "limit";
    const used = new Set(pins.map((p) => p.slot));
    let slot = 0;
    while (used.has(slot)) slot++;
    await tx.insert(userShowcase).values({ userId, achievementId, slot }).onConflictDoNothing();
    return "pinned";
  });
}

export async function unpinAchievement(db: Db, userId: string, achievementId: string): Promise<void> {
  await db.delete(userShowcase).where(and(eq(userShowcase.userId, userId), eq(userShowcase.achievementId, achievementId)));
}

// --- Rarity ------------------------------------------------------------------------------------------

export interface AchievementRarity {
  /** Active players: at least RARITY_ACTIVE_MIN_BETS bets placed in the season (contest bets excluded) */
  active: number;
  /** Active players holding each achievement id (ids nobody holds are absent) */
  holders: Map<string, number>;
}

/** Rarity numbers for one season. Holders are counted among active players only, so the share is never above 100%. */
export async function getAchievementRarity(db: Db, seasonId: string): Promise<AchievementRarity> {
  const [a] = rowsOf<{ n: number }>(
    await db.execute(sql`
      select count(*)::int as n from (
        select user_id from bets where season_id = ${seasonId} and contest_id is null
        group by user_id having count(*) >= ${RARITY_ACTIVE_MIN_BETS}
      ) x
    `),
  );
  const rows = rowsOf<{ id: string; n: number }>(
    await db.execute(sql`
      select ua.achievement_id as id, count(*)::int as n
      from user_achievements ua
      where ua.user_id in (
        select user_id from bets where season_id = ${seasonId} and contest_id is null
        group by user_id having count(*) >= ${RARITY_ACTIVE_MIN_BETS}
      )
      group by ua.achievement_id
    `),
  );
  return { active: a?.n ?? 0, holders: new Map(rows.map((r) => [r.id, r.n])) };
}

// --- Trophy case ---------------------------------------------------------------------------------------

export interface TrophyData {
  /** Board finishes paid as XP: top 10 of a closed week, top 100 of a closed season (rank from the ledger ref `<period id>:<rank>`) */
  boards: { period: "week" | "season"; id: string; rank: number; at: Date }[];
  tournaments: { contestId: string; name: string; entrants: number; at: Date | null }[];
  brackets: { id: string; name: string; at: Date | null }[];
  leagues: { id: string; name: string; at: Date | null }[];
}

/** Everything the profile's trophy case shows, from existing data (the XP ledger for board finishes). Newest first within each list. */
export async function listTrophies(db: Db, userId: string): Promise<TrophyData> {
  const ledger = await db
    .select({ reason: xpEntries.reason, ref: xpEntries.ref, at: xpEntries.createdAt })
    .from(xpEntries)
    .where(and(eq(xpEntries.userId, userId), inArray(xpEntries.reason, ["board_week", "board_season"])))
    .orderBy(desc(xpEntries.createdAt));
  const boards = ledger.flatMap((r) => {
    const i = (r.ref ?? "").lastIndexOf(":");
    const rank = i > 0 ? Number((r.ref ?? "").slice(i + 1)) : NaN;
    return Number.isFinite(rank) ? [{ period: r.reason === "board_week" ? ("week" as const) : ("season" as const), id: (r.ref ?? "").slice(0, i), rank, at: r.at }] : [];
  });
  const tournaments = await db
    .select({
      contestId: contests.id,
      name: contests.name,
      entrants: sql<number>`(select count(*)::int from contest_entries ce where ce.contest_id = ${contests.id})`,
      at: contests.endsAt,
    })
    .from(contestEntries)
    .innerJoin(contests, eq(contests.id, contestEntries.contestId))
    .where(and(eq(contestEntries.userId, userId), eq(contestEntries.finalRank, 1), eq(contestEntries.played, true), eq(contests.kind, "tournament"), eq(contests.status, "final")))
    .orderBy(desc(contests.endsAt));
  const brks = await db.select({ id: brackets.id, name: brackets.name, at: brackets.finalizedAt }).from(brackets).where(eq(brackets.championUserId, userId)).orderBy(desc(brackets.finalizedAt));
  const lgs = await db.select({ id: leagues.id, name: leagues.name, at: leagues.finalizedAt }).from(leagues).where(eq(leagues.championUserId, userId)).orderBy(desc(leagues.finalizedAt));
  return { boards, tournaments: tournaments.filter((t) => t.entrants >= XP_FINISH_MIN_ENTRANTS), brackets: brks, leagues: lgs };
}
