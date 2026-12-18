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
  XP_SETTLED_BET,
  XP_SETTLED_BET_DAILY_CAP,
  dayIdFor,
  deriveQuests,
  finishXp,
} from "@alg/core";
import { awardXpSafe, countQuestAwards, countXpEntries, getContestOutcome, getQuestFacts, latestPlayAt, type Db, type PoolTickDetail } from "@alg/db";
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
