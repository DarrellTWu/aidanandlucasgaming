// XP awards (ADR 0011). Every function is safe to call repeatedly (ledger dedupe keys) and never throws:
// an XP award must not fail or undo the action behind it.
import {
  QUESTS,
  XP_DUEL_WIN,
  XP_FINISH_MIN_ENTRANTS,
  XP_FINISH_TOP,
  XP_FINISH_TOP_FRACTION,
  XP_BOARD_MONTH_FRAME_TOP,
  XP_BOARD_FRAME_ID,
  XP_BOARD_TITLE_ID,
  XP_BOARD_WEEK_TITLE_TOP,
  XP_FINISH_WINNER,
  XP_FIRST_ACTION_DAILY,
  WEEKLY_MIN_SETTLED_BETS,
  boardFinishXp,
  rankPeriodScores,
  rankStandings,
  rankXp,
  seasonBounds,
  seasonIdFor,
  weekBounds,
  XP_SETTLED_BET,
  XP_SETTLED_BET_DAILY_CAP,
  dayIdFor,
  deriveQuests,
  finishXp,
} from "@alg/core";
import {
  awardXpSafe,
  backfillAchievementXp,
  countQuestAwards,
  countXpEntries,
  getContestOutcome,
  getLeaderboardRows,
  getPeriodLeaderboardRows,
  getQuestFacts,
  getXpBoardRows,
  grantCosmetic,
  equipCosmetic,
  latestPlayAt,
  type Db,
  type PoolTickDetail,
} from "@alg/db";
import type { SettledBetInfo } from "./social-services";

async function safely(label: string, fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
  } catch (e) {
    console.error(`[xp] ${label} failed`, e);
  }
}

/**
 * Brings a player's XP up to date from what they have done: Rookie quests (once each) and the first
 * bet, pick or competition entry of a New York day. Cheap when there is nothing new (two small queries).
 * Returns true when the Rookie quest line is complete (the caller may grant the Rookie achievement).
 */
export async function refreshProgress(db: Db, userId: string, now: Date): Promise<{ questsComplete: boolean }> {
  let questsComplete = false;
  await safely("refresh", async () => {
    if ((await countQuestAwards(db, userId)) < QUESTS.length) {
      const line = deriveQuests(await getQuestFacts(db, userId));
      for (const q of line.quests) {
        if (q.done) await awardXpSafe(db, { userId, amount: q.xp, reason: "quest", ref: q.id, dedupeKey: `quest:${q.id}`, now });
      }
      questsComplete = line.complete;
    }
    await backfillAchievementXp(db, userId, now);
    const last = await latestPlayAt(db, userId);
    if (last) {
      const day = dayIdFor(last);
      await awardXpSafe(db, { userId, amount: XP_FIRST_ACTION_DAILY, reason: "daily_first", ref: day, day, dedupeKey: `daily:${day}`, now });
    }
  });
  return { questsComplete };
}

/** 5 XP per settled bet (won, lost or push), the first N of each New York day. Contest bets and voids do not count. */
export function awardSettledBets(db: Db, settled: SettledBetInfo[], now: Date): Promise<void> {
  return safely("settled bets", async () => {
    const day = dayIdFor(now);
    for (const s of settled) {
      if (s.bet.contestId || s.status === "void") continue;
      if ((await countXpEntries(db, s.bet.userId, "settled_bet", day)) >= XP_SETTLED_BET_DAILY_CAP) continue;
      await awardXpSafe(db, { userId: s.bet.userId, amount: XP_SETTLED_BET, reason: "settled_bet", ref: s.bet.id, day, dedupeKey: `settled:${s.bet.id}`, now });
    }
  });
}

/** Duel wins and tournament finishes (top 10% and winner, in fields of 4 or more). Bracket matches and league duels are skipped. */
export function awardContestOutcomes(db: Db, contestId: string, now: Date): Promise<void> {
  return safely("contest", async () => {
    const c = await getContestOutcome(db, contestId);
    if (!c) return;
    if (c.kind === "duel") {
      if (c.winnerUserId && c.entries.length === 2 && c.entries.every((e) => e.played !== false)) {
        await awardXpSafe(db, { userId: c.winnerUserId, amount: XP_DUEL_WIN, reason: "duel_win", ref: contestId, dedupeKey: `duel:${contestId}`, now });
      }
      return;
    }
    const played = c.entries.filter((e) => e.played && e.finalRank !== null);
    for (const e of played) {
      const xp = finishXp(e.finalRank!, played.length, XP_FINISH_WINNER, XP_FINISH_TOP, XP_FINISH_TOP_FRACTION, XP_FINISH_MIN_ENTRANTS);
      if (xp > 0) await awardXpSafe(db, { userId: e.userId, amount: xp, reason: "tournament_finish", ref: contestId, dedupeKey: `tourney:${contestId}`, now });
    }
  });
}

/** Pool finishes: winner or top 10% of the entrants. */
export function awardPoolFinals(db: Db, detail: PoolTickDetail, now: Date): Promise<void> {
  return safely("pools", async () => {
    for (const f of detail.finals) {
      for (const r of f.results) {
        const rank = r.won ? 1 : r.rank;
        const xp = finishXp(rank, f.results.length, XP_FINISH_WINNER, XP_FINISH_TOP, XP_FINISH_TOP_FRACTION, XP_FINISH_MIN_ENTRANTS);
        if (xp > 0) await awardXpSafe(db, { userId: r.userId, amount: xp, reason: "pool_finish", ref: f.poolId, dedupeKey: `pool:${f.poolId}`, now });
      }
    }
  });
}

// --- Board finishes (coin boards) and XP board rewards ------------------------------------------------

const settledPeriods = new WeakMap<object, Set<string>>();
const DAY_MS = 24 * 60 * 60 * 1000;

/** How many closed weeks / seasons back the tick looks, so a missed tick or a fresh deploy still catches up. */
const LOOKBACK_WEEKS = 2;
const LOOKBACK_SEASONS = 2;

/**
 * Pays the finish XP of every coin board that has closed (weekly top 10, season top 100 / 10 / champion),
 * then the XP board rewards (Grinder title, Marathon frame). Idempotent per (board, period, player): safe to
 * call on every tick. Returns the players who received something (the caller re-checks their achievements).
 */
export async function awardBoardFinishes(db: Db, now: Date, opts: { force?: boolean } = {}): Promise<string[]> {
  const touched = new Set<string>();
  const done = settledPeriods.get(db) ?? new Set<string>();
  settledPeriods.set(db, done);
  await safely("board finishes", async () => {
    // Weekly coin boards (realized profit, weeks straddling a month use the season of the week's last day, like the hub).
    let cursor = weekBounds(now).start;
    for (let i = 0; i < LOOKBACK_WEEKS; i++) {
      const week = weekBounds(new Date(cursor.getTime() - 1));
      cursor = week.start;
      const key = `week:${week.id}`;
      if (done.has(key) && !opts.force) continue;
      const seasonId = seasonIdFor(new Date(week.end.getTime() - 1));
      const rows = await getPeriodLeaderboardRows(db, seasonId, { settledFrom: week.start, settledTo: week.end });
      for (const r of rankPeriodScores(rows, WEEKLY_MIN_SETTLED_BETS)) {
        const xp = boardFinishXp("week", r.rank);
        if (xp <= 0) continue;
        const res = await awardXpSafe(db, { userId: r.userId, amount: xp, reason: "board_week", ref: `${week.id}:${r.rank}`, dedupeKey: `board:week:${week.id}`, now });
        if (res?.awarded) touched.add(r.userId);
      }
      await awardXpWeekRewards(db, week, now);
      done.add(key);
    }
    // Season coin boards.
    let season = seasonIdFor(now);
    for (let i = 0; i < LOOKBACK_SEASONS; i++) {
      season = seasonIdFor(new Date(seasonBounds(season).start.getTime() - 1));
      const key = `season:${season}`;
      if (done.has(key) && !opts.force) continue;
      const rows = await getLeaderboardRows(db, season);
      for (const r of rankStandings(rows)) {
        const xp = boardFinishXp("season", r.rank);
        if (xp <= 0) continue;
        const res = await awardXpSafe(db, { userId: r.userId, amount: xp, reason: "board_season", ref: `${season}:${r.rank}`, dedupeKey: `board:season:${season}`, now });
        if (res?.awarded) touched.add(r.userId);
      }
      await awardXpMonthRewards(db, season, now);
      done.add(key);
    }
  });
  return [...touched];
}

/** Weekly XP board: the top 10 earn the "Grinder of the Week" title for the following week (expires with it). */
async function awardXpWeekRewards(db: Db, week: { id: string; start: Date; end: Date }, now: Date): Promise<void> {
  const expiresAt = new Date(week.end.getTime() + 7 * DAY_MS);
  if (expiresAt.getTime() <= now.getTime()) return;
  const board = rankXp(await getXpBoardRows(db, { from: week.start, to: week.end }));
  for (const r of board.filter((x) => x.rank <= XP_BOARD_WEEK_TITLE_TOP)) {
    const created = await grantCosmetic(db, { userId: r.userId, kind: "title", cosmeticId: XP_BOARD_TITLE_ID, source: `xp_week:${week.id}`, expiresAt, now });
    if (created) await equipCosmetic(db, r.userId, "title", XP_BOARD_TITLE_ID);
  }
}

/** Monthly XP board (a season is a calendar month): the top 3 earn the permanent Marathon frame. */
async function awardXpMonthRewards(db: Db, seasonId: string, now: Date): Promise<void> {
  const { start, end } = seasonBounds(seasonId);
  const board = rankXp(await getXpBoardRows(db, { from: start, to: end }));
  for (const r of board.filter((x) => x.rank <= XP_BOARD_MONTH_FRAME_TOP)) {
    await grantCosmetic(db, { userId: r.userId, kind: "frame", cosmeticId: XP_BOARD_FRAME_ID, source: `xp_month:${seasonId}`, expiresAt: null, now });
  }
}
