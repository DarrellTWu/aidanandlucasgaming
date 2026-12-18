// XP awards (ADR 0011). Every function is safe to call repeatedly (ledger dedupe keys) and never throws:
// an XP award must not fail or undo the action behind it.
import {
  PROGRESS_REFRESH_THROTTLE_MS,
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
  STREAK_FREEZE_EVERY,
  XP_MISSION,
  XP_REFERRAL,
  XP_SETTLED_BET,
  XP_SETTLED_BET_DAILY_CAP,
  XP_SETTLED_BET_WON_BONUS,
  dayBounds,
  dayIdFor,
  deriveQuests,
  finishXp,
  mainSportMultiplier,
  missionView,
  type League,
  type MissionView,
} from "@alg/core";
import {
  awardXpSafe,
  backfillAchievementXp,
  countQuestAwards,
  countXpEntries,
  dealMissions,
  equipCosmetic,
  firstBetLeagues,
  getContestOutcome,
  getEventLeagues,
  getLeaderboardRows,
  getMainSport,
  getMissionFacts,
  getPeriodLeaderboardRows,
  getQuestFacts,
  getXpBoardRows,
  grantCosmetic,
  latestPlayAt,
  listActiveMissions,
  markMissionDone,
  notify,
  touchStreak,
  schema,
  type Db,
  type MissionRow,
  type PoolTickDetail,
  claimProgressRefresh,
} from "@alg/db";
import { eq } from "drizzle-orm";
import type { SettledBetInfo } from "./social-services";

async function safely(label: string, fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
  } catch (e) {
    console.error(`[xp] ${label} failed`, e);
  }
}

/**
 * Brings a player's XP up to date from what they have done: Rookie quests (once each), the first bet, pick
 * or competition entry of a New York day (doubled for a main-sport bet), the play streak (a signed-in visit
 * is a streak day) and daily missions (dealt lazily, completed from existing data). Cheap when there is
 * nothing new. Returns true when the Rookie quest line is complete (the caller may grant the Rookie achievement).
 */
export async function refreshProgress(db: Db, userId: string, now: Date, opts: { force?: boolean } = {}): Promise<{ questsComplete: boolean }> {
  let questsComplete = false;
  // Throttle: renders skip the full refresh if one ran within the window (DB-backed, so it holds across instances). Actions pass force.
  if (!opts.force && !(await claimProgressRefresh(db, userId, now, PROGRESS_REFRESH_THROTTLE_MS).catch(() => true))) return { questsComplete };
  if (opts.force) await claimProgressRefresh(db, userId, now, 0).catch(() => false);
  await safely("refresh", async () => {
    if ((await countQuestAwards(db, userId)) < QUESTS.length) {
      const line = deriveQuests(await getQuestFacts(db, userId));
      for (const q of line.quests) {
        if (q.done) await awardXpSafe(db, { userId, amount: q.xp, reason: "quest", ref: q.id, dedupeKey: `quest:${q.id}`, now });
      }
      questsComplete = line.complete;
      if (questsComplete) await awardReferrerXp(db, userId, now);
    }
    await backfillAchievementXp(db, userId, now);
    const last = await latestPlayAt(db, userId);
    if (last) {
      const day = dayIdFor(last);
      const bounds = dayBounds(day);
      const main = await getMainSport(db, userId, now);
      const mult = mainSportMultiplier((await firstBetLeagues(db, userId, bounds.start, bounds.end)) ?? [], main);
      await awardXpSafe(db, { userId, amount: XP_FIRST_ACTION_DAILY * mult, reason: "daily_first", ref: day, day, dedupeKey: `daily:${day}`, now });
    }
  });
  await recordVisit(db, userId, now);
  await refreshMissions(db, userId, now);
  return { questsComplete };
}

/** A signed-in visit is a play-streak day: updates the streak and pays that day's streak XP (once per day). */
export function recordVisit(db: Db, userId: string, now: Date): Promise<void> {
  return safely("streak", async () => {
    const t = await touchStreak(db, userId, now);
    if (!t || !t.newDay) return;
    const day = dayIdFor(now);
    if (t.xp > 0) await awardXpSafe(db, { userId, amount: t.xp, reason: "streak", ref: String(t.state.current), day, dedupeKey: `streak:${day}`, now });
    if (t.state.current % STREAK_FREEZE_EVERY === 0) {
      await notify(db, { userId, kind: "streak_milestone", payload: { days: t.state.current, freezeEarned: t.freezeEarned }, href: "/me#today", dedupeKey: `streak:${day}`, createdAt: now });
    }
  });
}

/** Deals today's missions into empty slots (lazily) and completes any whose goal is met: 100 XP once each. */
export function refreshMissions(db: Db, userId: string, now: Date): Promise<void> {
  return safely("missions", async () => {
    const main = await getMainSport(db, userId, now);
    await dealMissions(db, userId, now, main);
    for (const m of await listActiveMissions(db, userId)) {
      const view = missionView({ templateId: m.templateId, league: m.league }, await getMissionFacts(db, userId, m.dealtAt));
      if (!view?.done) continue;
      await awardXpSafe(db, { userId, amount: XP_MISSION, reason: "mission", ref: m.templateId, day: dayIdFor(now), dedupeKey: `mission:${m.id}`, now });
      if (await markMissionDone(db, m.id, now)) {
        await notify(db, { userId, kind: "mission_complete", payload: { title: view.title, xp: XP_MISSION }, href: "/me#today", dedupeKey: `mission:${m.id}`, createdAt: now });
      }
    }
  });
}

/** Active missions with their progress now, for display. */
export async function getMissionViews(db: Db, userId: string): Promise<(MissionView & { id: string; slot: number })[]> {
  const rows: MissionRow[] = await listActiveMissions(db, userId);
  const out: (MissionView & { id: string; slot: number })[] = [];
  for (const m of rows) {
    const v = missionView({ templateId: m.templateId, league: m.league }, await getMissionFacts(db, userId, m.dealtAt));
    if (v) out.push({ ...v, id: m.id, slot: m.slot });
  }
  return out;
}

/** 5 XP per settled bet (+5 if it won, doubled when every leg is in the main sport), the first N of each New York day. Contest bets and voids do not count. */
export function awardSettledBets(db: Db, settled: SettledBetInfo[], now: Date): Promise<void> {
  return safely("settled bets", async () => {
    const day = dayIdFor(now);
    for (const s of settled) {
      if (s.bet.contestId || s.status === "void") continue;
      if ((await countXpEntries(db, s.bet.userId, "settled_bet", day)) >= XP_SETTLED_BET_DAILY_CAP) continue;
      const leagues = await getEventLeagues(db, s.bet.legs.map((l) => l.eventId));
      const legLeagues = s.bet.legs.map((l) => leagues.get(l.eventId)).filter((l): l is League => l !== undefined);
      const mult = legLeagues.length === s.bet.legs.length ? mainSportMultiplier(legLeagues, await getMainSport(db, s.bet.userId, now)) : 1;
      const base = XP_SETTLED_BET + (s.status === "won" ? XP_SETTLED_BET_WON_BONUS : 0);
      await awardXpSafe(db, { userId: s.bet.userId, amount: base * mult, reason: "settled_bet", ref: s.bet.id, day, dedupeKey: `settled:${s.bet.id}`, now });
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

/** The referrer (share link or group invite) gets XP once when the player they brought in completes the Rookie quests. XP only, never coins. */
async function awardReferrerXp(db: Db, newUserId: string, now: Date): Promise<void> {
  const [row] = await db.select({ ref: schema.user.referredByUserId }).from(schema.user).where(eq(schema.user.id, newUserId)).limit(1);
  if (!row?.ref || row.ref === newUserId) return;
  await awardXpSafe(db, { userId: row.ref, amount: XP_REFERRAL, reason: "referral", ref: newUserId, dedupeKey: `referral:${newUserId}`, now });
  const [who] = await db.select({ name: schema.user.displayName }).from(schema.user).where(eq(schema.user.id, newUserId)).limit(1);
  await notify(db, { userId: row.ref, kind: "referral_rookie", payload: { name: who?.name ?? "A player you referred", xp: XP_REFERRAL }, href: "/me", dedupeKey: `referral:${newUserId}`, createdAt: now }).catch(() => undefined);
}
