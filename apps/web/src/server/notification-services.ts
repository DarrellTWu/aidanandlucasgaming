// Notification emission (docs/ARCHITECTURE.md "Notifications"). Every function here is fire-and-forget:
// it logs and swallows errors, because a notification must never fail or undo the action behind it.
// Each emit carries a dedupe key, so calling any of these twice (a re-run tick, a retried request) is safe.
import {
  NOTIFICATION_RETENTION_DAYS,
  achievementById,
  seasonBounds,
  seasonIdFor,
  type NotificationKind,
} from "@alg/core";
import {
  getContestOutcome,
  getLeaderboardRows,
  notify,
  pruneNotifications,
  schema,
  type BracketTickResult,
  type Db,
  type PoolTickDetail,
} from "@alg/db";
import { and, eq, inArray, sql } from "drizzle-orm";
import type { SettledBetInfo } from "./social-services";

const DAY_MS = 24 * 60 * 60 * 1000;
const profileHref = (name: string) => `/u/${encodeURIComponent(name)}`;

async function safely(label: string, fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
  } catch (e) {
    console.error(`[notifications] ${label} failed`, e);
  }
}

export async function displayNameOf(db: Db, userId: string): Promise<string | null> {
  const [r] = await db.select({ n: schema.user.displayName }).from(schema.user).where(eq(schema.user.id, userId));
  return r?.n ?? null;
}

// --- bets --------------------------------------------------------------------------------------

/**
 * One notification per settled bet; one per round-robin group (once its last parlay settles, with
 * the group's total stake and payout). Contest bets are covered by the contest result instead.
 */
export function notifySettledBets(db: Db, settled: SettledBetInfo[], now: Date): Promise<void> {
  return safely("settled bets", async () => {
    const doneGroups = new Set<string>();
    for (const s of settled) {
      const bet = s.bet;
      if (bet.contestId) continue;
      if (bet.groupId) {
        if (doneGroups.has(bet.groupId)) continue;
        doneGroups.add(bet.groupId);
        const [g] = await db
          .select({
            open: sql<number>`count(*) filter (where ${schema.bets.status} = 'open')::int`,
            n: sql<number>`count(*)::int`,
            stake: sql<number>`coalesce(sum(${schema.bets.stake}), 0)::float8`,
            payout: sql<number>`coalesce(sum(${schema.bets.payout}), 0)::float8`,
          })
          .from(schema.bets)
          .where(eq(schema.bets.groupId, bet.groupId));
        if (!g || g.open > 0) continue; // the last parlay to settle sends it
        const status = g.payout > g.stake ? "won" : g.payout === g.stake ? "push" : g.payout === 0 ? "lost" : "settled";
        await notify(db, {
          userId: bet.userId,
          kind: "bet_settled",
          payload: { status, stake: g.stake, payout: g.payout, count: g.n, roundRobin: true },
          href: "/bets",
          dedupeKey: `bet:${bet.groupId}`,
          createdAt: now,
        });
        continue;
      }
      await notify(db, {
        userId: bet.userId,
        kind: "bet_settled",
        payload: { status: s.status, stake: bet.stake, payout: s.payout, count: 1, betKind: bet.kind },
        href: `/bet/${bet.id}`,
        dedupeKey: `bet:${bet.id}`,
        createdAt: now,
      });
    }
  });
}

// --- duels -------------------------------------------------------------------------------------

/** A named challenger-to-opponent invite. Open challenges (no opponent) notify nobody. */
export function notifyDuelChallenge(
  db: Db,
  input: { contestId: string; name: string; challengerId: string; opponentId: string | null; now: Date },
): Promise<void> {
  return safely("duel challenge", async () => {
    if (!input.opponentId || input.opponentId === input.challengerId) return;
    await notify(db, {
      userId: input.opponentId,
      kind: "duel_challenge",
      payload: { contestId: input.contestId, name: input.name, fromName: (await displayNameOf(db, input.challengerId)) ?? "Someone" },
      href: `/contests/${input.contestId}`,
      dedupeKey: `duel-challenge:${input.contestId}`,
      createdAt: input.now,
    });
  });
}

/** Tells the challenger their duel was accepted. */
export function notifyDuelAccepted(db: Db, contestId: string, accepterId: string, now: Date): Promise<void> {
  return safely("duel accepted", async () => {
    const [c] = await db.select({ name: schema.contests.name, createdBy: schema.contests.createdBy }).from(schema.contests).where(eq(schema.contests.id, contestId));
    if (!c?.createdBy || c.createdBy === accepterId) return;
    await notify(db, {
      userId: c.createdBy,
      kind: "duel_accepted",
      payload: { contestId, name: c.name, opponentName: (await displayNameOf(db, accepterId)) ?? "Your opponent" },
      href: `/contests/${contestId}`,
      dedupeKey: `duel-accepted:${contestId}`,
      createdAt: now,
    });
  });
}

// --- contests ----------------------------------------------------------------------------------

/** Final result for every entrant of a finished duel or tournament (bracket matches report via the bracket). */
export function notifyContestFinished(db: Db, contestId: string, now: Date): Promise<void> {
  return safely("contest finished", async () => {
    const c = await getContestOutcome(db, contestId);
    if (!c) return;
    const [row] = await db.select({ bracketId: schema.contests.bracketId }).from(schema.contests).where(eq(schema.contests.id, contestId));
    if (row?.bracketId) return;
    for (const e of c.entries) {
      if (!e.played && c.kind === "tournament") continue; // never bet: nothing to report
      const base = { contestId, name: c.name, entrants: c.entries.length, rank: e.finalRank ?? 0 };
      let payload: Record<string, unknown> = base;
      if (c.kind === "duel") {
        const opp = c.entries.find((x) => x.userId !== e.userId);
        payload = {
          ...base,
          opponentName: opp?.displayName ?? "your opponent",
          duelResult: c.winnerUserId === null ? "draw" : c.winnerUserId === e.userId ? "won" : "lost",
        };
      }
      await notify(db, { userId: e.userId, kind: "contest_finished", payload, href: `/contests/${contestId}`, dedupeKey: `contest:${contestId}`, createdAt: c.finalizedAt ?? now });
    }
  });
}

// --- pools and brackets ------------------------------------------------------------------------

export function notifyPoolTick(db: Db, d: PoolTickDetail, now: Date): Promise<void> {
  return safely("pools", async () => {
    for (const s of d.survivals) {
      await notify(db, {
        userId: s.userId,
        kind: "pool_round",
        payload: { poolId: s.poolId, name: s.poolName, roundLabel: `round ${s.roundNo}`, survived: true },
        href: `/pools/${s.poolId}`,
        dedupeKey: `pool-round:${s.poolId}:${s.roundKey}`,
        createdAt: now,
      });
    }
    for (const e of d.eliminations) {
      await notify(db, {
        userId: e.userId,
        kind: "pool_eliminated",
        payload: { poolId: e.poolId, name: e.poolName, roundLabel: `round ${e.roundNo}` },
        href: `/pools/${e.poolId}`,
        dedupeKey: `pool-out:${e.poolId}`,
        createdAt: now,
      });
    }
    for (const f of d.finals) {
      for (const r of f.results) {
        await notify(db, {
          userId: r.userId,
          kind: "pool_finished",
          payload: { poolId: f.poolId, name: f.poolName, rank: r.rank, won: r.won },
          href: `/pools/${f.poolId}`,
          dedupeKey: `pool-final:${f.poolId}`,
          createdAt: now,
        });
      }
    }
  });
}

export function notifyBracketTick(db: Db, r: BracketTickResult, now: Date): Promise<void> {
  return safely("brackets", async () => {
    for (const m of r.resolvedMatches) {
      for (const [userId, other, advanced] of [
        [m.winnerUserId, m.loserUserId, true],
        [m.loserUserId, m.winnerUserId, false],
      ] as const) {
        await notify(db, {
          userId,
          kind: "bracket_result",
          payload: {
            bracketId: m.bracketId,
            bracketName: m.bracketName,
            roundLabel: m.roundLabel,
            advanced,
            champion: advanced && m.champion,
            opponentName: (await displayNameOf(db, other)) ?? "your opponent",
          },
          href: `/brackets/${m.bracketId}`,
          dedupeKey: `bracket:${m.bracketId}:${m.roundLabel}`,
          createdAt: now,
        });
      }
    }
  });
}

// --- social ------------------------------------------------------------------------------------

/** Someone followed `followeeId`. Call only when the follow is new (unfollow and refollow does not re-notify, by dedupe). */
export function notifyFollowed(db: Db, followerId: string, followeeId: string, now: Date): Promise<void> {
  return safely("followed", async () => {
    const name = await displayNameOf(db, followerId);
    if (!name || followerId === followeeId) return;
    await notify(db, { userId: followeeId, kind: "followed", payload: { name }, href: profileHref(name), dedupeKey: `follow:${followerId}`, createdAt: now });
  });
}

export function notifyGroupJoin(db: Db, joinerId: string, groupId: string, groupName: string, now: Date): Promise<void> {
  return safely("group join", async () => {
    const [g] = await db.select({ ownerId: schema.groups.ownerId }).from(schema.groups).where(eq(schema.groups.id, groupId));
    const name = await displayNameOf(db, joinerId);
    if (!g || !name || g.ownerId === joinerId) return;
    await notify(db, {
      userId: g.ownerId,
      kind: "group_join",
      payload: { name, groupName, groupId },
      href: `/groups/${groupId}`,
      dedupeKey: `join:${groupId}:${joinerId}`,
      createdAt: now,
    });
  });
}

/** `tailerId` copied (or faded) `originalOwnerId`'s shared bet. */
export function notifyTailed(
  db: Db,
  input: { tailerId: string; originalOwnerId: string; originalBetId: string; newBetId: string; mode: "tail" | "fade"; now: Date },
): Promise<void> {
  return safely("tailed", async () => {
    const name = await displayNameOf(db, input.tailerId);
    if (!name) return;
    await notify(db, {
      userId: input.originalOwnerId,
      kind: "tailed",
      payload: { name, mode: input.mode, betId: input.originalBetId },
      href: `/bet/${input.originalBetId}`,
      dedupeKey: `tail:${input.newBetId}`,
      createdAt: input.now,
    });
  });
}

// --- achievements and recaps -------------------------------------------------------------------

export function notifyAchievements(db: Db, userId: string, achievementIds: string[], now: Date): Promise<void> {
  return safely("achievements", async () => {
    for (const id of achievementIds) {
      await notify(db, {
        userId,
        kind: "achievement",
        payload: { achievementId: id, name: achievementById(id)?.name ?? id },
        href: "/me#badges",
        dedupeKey: `ach:${id}`,
        createdAt: now,
      });
    }
  });
}

const monthFmt = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "America/New_York" });

/** Last season's recap is ready for everyone who played it. Only users not yet notified are written. */
export function notifyRecapsReady(db: Db, now: Date): Promise<void> {
  return safely("recaps", async () => {
    const prev = seasonIdFor(new Date(seasonBounds(seasonIdFor(now)).start.getTime() - 1));
    const key = `recap:${prev}`;
    const rows = await getLeaderboardRows(db, prev);
    if (rows.length === 0) return;
    const ids = rows.map((r) => r.userId);
    const done = new Set(
      (
        await db
          .select({ u: schema.notifications.userId })
          .from(schema.notifications)
          .where(and(eq(schema.notifications.dedupeKey, key), inArray(schema.notifications.userId, ids)))
      ).map((r) => r.u),
    );
    const label = monthFmt.format(seasonBounds(prev).start);
    for (const r of rows) {
      if (done.has(r.userId)) continue;
      await notify(db, {
        userId: r.userId,
        kind: "recap_ready",
        payload: { seasonId: prev, label },
        href: `${profileHref(r.displayName)}/recap/${prev}`,
        dedupeKey: key,
        createdAt: now,
      });
    }
  });
}

// --- retention ---------------------------------------------------------------------------------

export function pruneOldNotifications(db: Db, now: Date): Promise<void> {
  return safely("prune", async () => {
    await pruneNotifications(db, new Date(now.getTime() - NOTIFICATION_RETENTION_DAYS * DAY_MS));
  });
}

export type { NotificationKind };
