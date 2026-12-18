import { deriveChecklist, emptyFacts, type AchievementFacts, type BetFact, type DuelFact, type League, type TournamentFact } from "@alg/core";
import { and, desc, eq, gte, lt, sql } from "drizzle-orm";
import type { Db } from "../client";
import { betLegs, bets, contestEntries, contests, events, userAchievements } from "../schema";
import { countReferrals } from "./groups";
import { getStarterFacts } from "./onboarding";

const rowsOf = <T>(res: unknown): T[] => (Array.isArray(res) ? res : (res as { rows: T[] }).rows) as T[];

export interface SeasonBetLegs {
  id: string;
  status: "won" | "lost" | "push" | "void";
  stake: number;
  payout: number | null;
  settledAt: Date | null;
  tailMode: "tail" | "fade" | null;
  seasonId: string;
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
  facts.starterComplete = deriveChecklist(await getStarterFacts(db, userId)).complete;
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
