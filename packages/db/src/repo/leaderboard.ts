import type { League } from "@alg/core";
import { sql } from "drizzle-orm";
import type { Db } from "../client";

export interface LeaderboardRow {
  userId: string;
  displayName: string;
  balance: number;
  openStakes: number;
  granted: number;
  settledBets: number;
}

/** One aggregate query. settledBets counts won/lost/push (void bets don't count toward eligibility). */
export async function getLeaderboardRows(
  db: Db,
  seasonId: string,
  opts: { groupId?: string } = {},
): Promise<LeaderboardRow[]> {
  // Optional filter: only members of one group (same row shape, same aggregate).
  const groupFilter = opts.groupId
    ? sql`and w.user_id in (select gm.user_id from group_members gm where gm.group_id = ${opts.groupId})`
    : sql``;
  const res = await db.execute(sql`
    select
      u.id as "userId",
      u.display_name as "displayName",
      w.balance::float8 as "balance",
      coalesce(sum(b.stake) filter (where b.status = 'open'), 0)::float8 as "openStakes",
      w.granted::float8 as "granted",
      (count(b.id) filter (where b.status in ('won','lost','push')))::int as "settledBets"
    from wallets w
    join "user" u on u.id = w.user_id
    left join bets b on b.wallet_id = w.id
    where w.season_id = ${seasonId} and w.contest_id is null
    ${groupFilter}
    group by u.id, u.display_name, w.id, w.balance, w.granted
    order by u.display_name
  `);
  // postgres-js returns the rows array directly; PGlite returns { rows }.
  const rows = (Array.isArray(res) ? res : (res as { rows: LeaderboardRow[] }).rows) as LeaderboardRow[];
  return rows;
}

export interface PeriodLeaderboardRow {
  userId: string;
  displayName: string;
  /** sum(payout - stake) over the settled bets in scope (realized only; open stakes are ignored) */
  profit: number;
  settledBets: number;
}

/**
 * Realized-profit rows for the weekly and per-league boards (ADR 0002, addendum).
 * Scope: bets of `seasonId` that settled as won/lost/push; optionally only those whose
 * `settled_at` is in [settledFrom, settledTo), and/or whose legs are ALL in `league`.
 * One row per player with a wallet this season (zero rows for players with nothing in scope).
 */
export async function getPeriodLeaderboardRows(
  db: Db,
  seasonId: string,
  opts: { settledFrom?: Date; settledTo?: Date; league?: League; groupId?: string } = {},
): Promise<PeriodLeaderboardRow[]> {
  const from = opts.settledFrom ? sql`and b.settled_at >= ${opts.settledFrom.toISOString()}::timestamptz` : sql``;
  const to = opts.settledTo ? sql`and b.settled_at < ${opts.settledTo.toISOString()}::timestamptz` : sql``;
  const league = opts.league
    ? sql`and not exists (
        select 1 from bet_legs bl join events e on e.id = bl.event_id
        where bl.bet_id = b.id and e.league <> ${opts.league}::league
      )`
    : sql``;
  const groupFilter = opts.groupId
    ? sql`and w.user_id in (select gm.user_id from group_members gm where gm.group_id = ${opts.groupId})`
    : sql``;
  const res = await db.execute(sql`
    select
      u.id as "userId",
      u.display_name as "displayName",
      coalesce(sum(coalesce(b.payout, 0) - b.stake), 0)::float8 as "profit",
      (count(b.id))::int as "settledBets"
    from wallets w
    join "user" u on u.id = w.user_id
    left join bets b
      on b.wallet_id = w.id
      and b.status in ('won','lost','push')
      ${from} ${to} ${league}
    where w.season_id = ${seasonId} and w.contest_id is null
    ${groupFilter}
    group by u.id, u.display_name
    order by u.display_name
  `);
  return (Array.isArray(res) ? res : (res as { rows: PeriodLeaderboardRow[] }).rows) as PeriodLeaderboardRow[];
}
