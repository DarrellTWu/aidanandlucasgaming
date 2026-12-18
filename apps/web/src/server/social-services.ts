// Social-loop services: tail / fade verification and pricing, activity writes, achievement grants.
// Every write is idempotent (unique activity keys, unique(userId, achievementId)).
import {
  FEED_MIN_TOURNEY_ENTRANTS,
  FEED_TOURNAMENT_TOP,
  achievementById,
  activityKindForBet,
  allEventsUpcoming,
  evaluateAchievements,
  matchesTailOrigin,
  oppositeSelection,
  type TailMode,
} from "@alg/core";
import {
  canViewBet,
  getAchievementFacts,
  getBetWithLegs,
  getBracketDetail,
  getContestOutcome,
  getLeagueDetail,
  getEventsByIds,
  getSelectionsWithContext,
  awardAchievementXp,
  grantAchievements,
  joinGroupByCode,
  recordActivity,
  schema,
  type BetWithLegs,
  type Db,
} from "@alg/db";
import { eq } from "drizzle-orm";
import { marketLabelFor, pickLabelFor } from "../lib/labels";
import { awardContestOutcomes, awardSettledBets } from "./progression-services";
import { notifyAchievements, notifyContestFinished, notifyGroupJoin, notifySettledBets } from "./notification-services";

export interface TailOrigin {
  betId: string;
  mode: TailMode;
}

// ---------------------------------------------------------------------------
// Achievements
// ---------------------------------------------------------------------------

/**
 * Evaluates a player's achievements and grants any newly earned, each with a feed item.
 * Safe to call any number of times. Returns the ids granted by this call.
 */
export async function grantAchievementsFor(db: Db, userId: string, now: Date): Promise<string[]> {
  const all: string[] = [];
  // Unlock XP can lift the level past a milestone achievement, so re-check until nothing new appears.
  for (let pass = 0; pass < 3; pass++) {
    const earned = evaluateAchievements(await getAchievementFacts(db, userId));
    const granted = earned.length === 0 ? [] : await grantAchievements(db, userId, earned, now);
    // Pays tier XP once per achievement; also covers badges earned before XP existed (dedupe by achievement id).
    try {
      await awardAchievementXp(db, userId, earned, now);
    } catch (e) {
      console.error("[xp] achievement award failed", e);
    }
    if (granted.length > 0) await notifyAchievements(db, userId, granted, now);
    for (const achievementId of granted) {
      await recordActivity(db, {
        actorId: userId,
        kind: "achievement",
        key: `ach:${userId}:${achievementId}`,
        payload: { achievementId, name: achievementById(achievementId)?.name ?? achievementId },
        occurredAt: now,
      });
    }
    all.push(...granted);
    if (granted.length === 0) break;
  }
  return all;
}

// ---------------------------------------------------------------------------
// Settlement / contest finalize / group join hooks
// ---------------------------------------------------------------------------

export interface SettledBetInfo {
  bet: BetWithLegs;
  /** `closed` (Close bet) is never news: it is not a win or a loss (ADR 0008), so it never reaches the feed. */
  status: "won" | "lost" | "push" | "void";
  payout: number;
  /** Futures bets have no legs; their price, so the long-shot rule applies */
  futureOdds?: number;
}

/** Feed items + achievement grants for bets that just settled. Contest bets are not part of the season game. */
export async function recordSettlements(db: Db, settled: SettledBetInfo[], now: Date): Promise<void> {
  await notifySettledBets(db, settled, now);
  await awardSettledBets(db, settled, now);
  const users = new Set<string>();
  for (const s of settled) {
    if (s.bet.contestId) continue;
    users.add(s.bet.userId);
    // Same notable rules for every kind: a futures bet counts as a single at its price; SGPs, teasers and
    // round robin parlays count their legs.
    const isFuture = s.bet.kind === "future";
    const legCount = isFuture ? 1 : s.bet.legs.length;
    const kind = activityKindForBet({
      status: s.status,
      stake: s.bet.stake,
      payout: s.payout,
      legCount,
      singleOdds: isFuture ? (s.futureOdds ?? null) : s.bet.legs.length === 1 ? s.bet.legs[0]!.americanOdds : null,
    });
    if (!kind) continue;
    await recordActivity(db, {
      actorId: s.bet.userId,
      kind,
      key: `bet:${s.bet.id}`,
      payload: {
        betId: s.bet.id,
        status: s.status,
        stake: s.bet.stake,
        payout: s.payout,
        legCount,
        betKind: s.bet.kind,
        roundRobin: s.bet.groupId !== null,
        tailMode: s.bet.tailMode ?? null,
      },
      occurredAt: now,
    });
  }
  for (const userId of users) await grantAchievementsFor(db, userId, now);
}

/**
 * Feed items for a finalized contest (duel results for both players, top-3 tournament finishes) and
 * achievement checks for every entrant. Idempotent; a contest that is not final yet is ignored.
 */
export async function recordContestOutcomes(db: Db, contestId: string, now: Date): Promise<void> {
  const c = await getContestOutcome(db, contestId);
  if (!c) return;
  await notifyContestFinished(db, contestId, now);
  await awardContestOutcomes(db, contestId, now);
  if (c.kind === "duel" && c.entries.length === 2) {
    for (const e of c.entries) {
      const opp = c.entries.find((x) => x.userId !== e.userId)!;
      await recordActivity(db, {
        actorId: e.userId,
        kind: "duel_result",
        key: `duel:${c.id}:${e.userId}`,
        groupId: c.groupId,
        payload: {
          contestId: c.id,
          name: c.name,
          result: c.winnerUserId === null ? "draw" : c.winnerUserId === e.userId ? "won" : "lost",
          opponentName: opp.displayName,
        },
        occurredAt: c.finalizedAt,
      });
    }
  }
  if (c.kind === "tournament" && c.entries.length >= FEED_MIN_TOURNEY_ENTRANTS) {
    for (const e of c.entries) {
      if (!e.played || e.finalRank === null || e.finalRank > FEED_TOURNAMENT_TOP) continue;
      await recordActivity(db, {
        actorId: e.userId,
        kind: "tournament_finish",
        key: `tourney:${c.id}:${e.userId}`,
        groupId: c.groupId,
        payload: { contestId: c.id, name: c.name, rank: e.finalRank, entrants: c.entries.length },
        occurredAt: c.finalizedAt,
      });
    }
  }
  for (const e of c.entries) await grantAchievementsFor(db, e.userId, now);
}

/** Feed item for a knockout bracket's champion. Idempotent per bracket. */
export async function recordBracketChampion(db: Db, bracketId: string, championUserId: string, now: Date): Promise<void> {
  const d = await getBracketDetail(db, bracketId);
  if (!d) return;
  await recordActivity(db, {
    actorId: championUserId,
    kind: "bracket_champion",
    key: `bracket:${bracketId}`,
    groupId: d.bracket.groupId,
    payload: { bracketId, name: d.bracket.name, entrants: d.entrants.length },
    occurredAt: d.bracket.finalizedAt ?? now,
  });
  await grantAchievementsFor(db, championUserId, now);
}

/** Feed item for a group league's champion. Idempotent per league. */
export async function recordLeagueChampion(db: Db, leagueId: string, championUserId: string, now: Date): Promise<void> {
  const d = await getLeagueDetail(db, leagueId);
  if (!d) return;
  await recordActivity(db, {
    actorId: championUserId,
    kind: "league_champion",
    key: `league:${leagueId}`,
    groupId: d.league.groupId,
    payload: { leagueId, name: d.league.name, members: d.members.length },
    occurredAt: d.league.finalizedAt ?? now,
  });
  await grantAchievementsFor(db, championUserId, now);
}

/** Feed item for a (new) group member. Idempotent per (group, user). */
export async function recordGroupJoin(db: Db, userId: string, groupId: string, groupName: string, now: Date): Promise<void> {
  await notifyGroupJoin(db, userId, groupId, groupName, now);
  await recordActivity(db, {
    actorId: userId,
    kind: "group_join",
    key: `join:${groupId}:${userId}`,
    groupId,
    payload: { groupId, groupName },
    occurredAt: now,
  });
}

/** Joins by invite code and records the "joined" feed item when the membership is new. */
export async function joinGroupForUser(db: Db, userId: string, code: string, now: Date = new Date()) {
  const res = await joinGroupByCode(db, userId, code);
  if (res.joined) await recordGroupJoin(db, userId, res.group.id, res.group.name, now);
  return res;
}

// ---------------------------------------------------------------------------
// Tail / fade
// ---------------------------------------------------------------------------

const NOT_SHARED = "That pick isn't shared with you.";

type OriginCheck = { ok: true; bet: BetWithLegs } | { ok: false; message: string };

/** The original bet must exist, be visible to the viewer, belong to someone else and have no game started. */
async function loadTailableBet(db: Db, viewerId: string, betId: string, now: Date): Promise<OriginCheck> {
  const bet = await getBetWithLegs(db, betId);
  if (!bet) return { ok: false, message: "That bet no longer exists." };
  if (bet.userId === viewerId) return { ok: false, message: "You can't tail or fade your own bet." };
  if (bet.contestId) return { ok: false, message: "Contest picks can't be tailed or faded." };
  if (bet.kind !== "standard" || bet.isLive) return { ok: false, message: "Only regular singles and parlays can be tailed or faded." };
  if (!(await canViewBet(db, viewerId, bet))) return { ok: false, message: NOT_SHARED };
  const events = await getEventsByIds(db, [...new Set(bet.legs.map((l) => l.eventId))]);
  if (bet.status !== "open" || !allEventsUpcoming(events, now)) {
    return { ok: false, message: "That bet's games have already started, so it can't be tailed or faded." };
  }
  return { ok: true, bet };
}

export interface PreparedLeg {
  selectionId: string;
  eventId: string;
  matchLabel: string;
  marketLabel: string;
  pickLabel: string;
  americanOdds: number;
  line: number | null;
  league: "NFL" | "NBA";
  startsAtMs: number;
}

export type PrepareTailResult =
  | { ok: true; mode: TailMode; bettorName: string; legs: PreparedLeg[] }
  | { ok: false; message: string };

/**
 * The legs a viewer would put on their slip to tail (same picks) or fade (opposite sides) a visible,
 * not-yet-started bet, at the markets' CURRENT prices (never the original bettor's).
 */
export async function prepareTail(db: Db, viewerId: string, betId: string, mode: TailMode, now: Date): Promise<PrepareTailResult> {
  const loaded = await loadTailableBet(db, viewerId, betId, now);
  if (!loaded.ok) return loaded;
  const { bet } = loaded;

  const origCtx = await getSelectionsWithContext(db, bet.legs.map((l) => l.selectionId));
  const origBySelection = new Map(origCtx.map((c) => [c.selection.id, c]));
  const targetIds: string[] = [];
  for (const leg of bet.legs) {
    const ctx = origBySelection.get(leg.selectionId);
    if (!ctx) return { ok: false, message: "One of those picks is no longer on the board." };
    if (mode === "tail") {
      targetIds.push(leg.selectionId);
      continue;
    }
    const want = oppositeSelection({ marketType: leg.marketType, side: leg.side, line: leg.line });
    // The opposite side lives in the same market; take whatever it is priced at right now.
    const sibling = await getMarketSelections(db, ctx.market.id);
    const opposite = sibling.find((s) => s.side === want.side);
    if (!opposite) return { ok: false, message: "The other side of one of those picks isn't available." };
    targetIds.push(opposite.id);
  }

  const targets = await getSelectionsWithContext(db, targetIds);
  const byId = new Map(targets.map((c) => [c.selection.id, c]));
  const legs: PreparedLeg[] = [];
  for (const id of targetIds) {
    const c = byId.get(id);
    if (!c) return { ok: false, message: "One of those picks is no longer on the board." };
    if (c.market.status !== "open") return { ok: false, message: "A market for one of those picks is closed." };
    legs.push({
      selectionId: c.selection.id,
      eventId: c.event.id,
      matchLabel: `${c.event.awayTeam} @ ${c.event.homeTeam}`,
      marketLabel: marketLabelFor({ marketType: c.market.type, propType: c.market.propType }),
      pickLabel: pickLabelFor(
        { marketType: c.market.type, side: c.selection.side, line: c.selection.line, propType: c.market.propType, playerName: c.market.playerName },
        c.event,
      ),
      americanOdds: c.selection.americanOdds,
      line: c.selection.line,
      league: c.event.league,
      startsAtMs: c.event.startsAt.getTime(),
    });
  }
  const [owner] = await db.select({ n: schema.user.displayName }).from(schema.user).where(eq(schema.user.id, bet.userId));
  return { ok: true, mode, bettorName: owner?.n ?? "A player", legs };
}

async function getMarketSelections(db: Db, marketId: string) {
  return db.select().from(schema.selections).where(eq(schema.selections.marketId, marketId));
}

/**
 * Server-side proof that a slip really tails / fades `origin`: the original is visible and
 * unstarted and the slip's picks are exactly the same (tail) or exactly flipped (fade) markets.
 * Nobody can claim attribution (and Tastemaker credit) for an unrelated slip.
 */
export async function verifyTailOrigin(
  db: Db,
  viewerId: string,
  origin: TailOrigin,
  slipSelectionIds: string[],
  now: Date,
): Promise<{ ok: true; originalOwnerId: string } | { ok: false; message: string }> {
  const loaded = await loadTailableBet(db, viewerId, origin.betId, now);
  if (!loaded.ok) return loaded;
  const { bet } = loaded;
  const [origCtx, slipCtx] = await Promise.all([
    getSelectionsWithContext(db, bet.legs.map((l) => l.selectionId)),
    getSelectionsWithContext(db, slipSelectionIds),
  ]);
  const marketOf = new Map(origCtx.map((c) => [c.selection.id, c.market.id]));
  const original = bet.legs.map((l) => ({ eventId: l.eventId, marketId: marketOf.get(l.selectionId) ?? "", side: l.side }));
  const next = slipCtx.map((c) => ({ eventId: c.event.id, marketId: c.market.id, side: c.selection.side }));
  if (original.some((l) => !l.marketId) || next.length !== slipSelectionIds.length || !matchesTailOrigin(original, next, origin.mode)) {
    return { ok: false, message: "This slip no longer matches the bet you're tailing or fading." };
  }
  return { ok: true, originalOwnerId: bet.userId };
}

/** Viewer-visible check used by pages: may this user tail/fade the bet right now? */
export async function canTailBet(db: Db, viewerId: string | null, bet: BetWithLegs, now: Date): Promise<boolean> {
  if (!viewerId) return false;
  const res = await loadTailableBet(db, viewerId, bet.id, now);
  return res.ok;
}
