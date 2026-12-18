// XP awards (ADR 0011). Every function is safe to call repeatedly (ledger dedupe keys) and never throws:
// an XP award must not fail or undo the action behind it.
import {
  QUESTS,
  XP_DUEL_WIN,
  XP_FINISH_MIN_ENTRANTS,
  XP_FINISH_TOP,
  XP_FINISH_TOP_FRACTION,
  XP_FINISH_WINNER,
  XP_FIRST_ACTION_DAILY,
  STREAK_FREEZE_EVERY,
  XP_MISSION,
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
  countQuestAwards,
  countXpEntries,
  dealMissions,
  firstBetLeagues,
  getContestOutcome,
  getEventLeagues,
  getMainSport,
  getMissionFacts,
  getQuestFacts,
  latestPlayAt,
  listActiveMissions,
  markMissionDone,
  notify,
  touchStreak,
  type Db,
  type MissionRow,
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
 * Brings a player's XP up to date from what they have done: Rookie quests (once each), the first bet, pick
 * or competition entry of a New York day (doubled for a main-sport bet), the play streak (a signed-in visit
 * is a streak day) and daily missions (dealt lazily, completed from existing data). Cheap when there is
 * nothing new. Returns true when the Rookie quest line is complete (the caller may grant the Rookie achievement).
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
