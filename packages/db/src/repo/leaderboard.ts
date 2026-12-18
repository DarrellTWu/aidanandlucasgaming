import { SKILL_P_MAX, SKILL_P_MIN, type League, type SkillScoreInput } from "@alg/core";
import { sql, type SQL } from "drizzle-orm";
import type { Db } from "../client";

const rowsOf = <T>(res: unknown): T[] => (Array.isArray(res) ? res : (res as { rows: T[] }).rows) as T[];

/**
 * Who is on a board (ADR 0007). League scope is not a player filter; it narrows which bets/legs
 * count, so it is passed separately as `league`. `following` = the viewer plus everyone they follow.
 */
export type BoardPlayers =
  | { kind: "all" }
  | { kind: "following"; viewerId: string }
  | { kind: "group"; groupId: string };

/** SQL predicate restricting `userCol` to the board's players. */
export function playersFilter(players: BoardPlayers | undefined, userCol: SQL): SQL {
  if (!players || players.kind === "all") return sql``;
  if (players.kind === "group") {
    return sql`and ${userCol} in (select gm.user_id from group_members gm where gm.group_id = ${players.groupId})`;
  }
  return sql`and (${userCol} = ${players.viewerId} or ${userCol} in (select f.followee_id from follows f where f.follower_id = ${players.viewerId}))`;
}

/** Legacy `groupId` option kept for existing callers. */
const playersOf = (opts: { groupId?: string; players?: BoardPlayers }): BoardPlayers | undefined =>
  opts.players ?? (opts.groupId ? { kind: "group", groupId: opts.groupId } : undefined);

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
  opts: { groupId?: string; players?: BoardPlayers } = {},
): Promise<LeaderboardRow[]> {
  // Optional filter: only members of one group / the viewer's follows (same row shape, same aggregate).
  const groupFilter = playersFilter(playersOf(opts), sql`w.user_id`);
  const res = await db.execute(sql`
    select
      u.id as "userId",
      u.display_name as "displayName",
      w.balance::float8 as "balance",
      coalesce(sum(b.stake) filter (where b.status = 'open'), 0)::float8 as "openStakes",
      w.granted::float8 as "granted",
      (count(b.id) filter (where b.status in ('won','lost','push','closed')))::int as "settledBets"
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
  opts: { settledFrom?: Date; settledTo?: Date; league?: League; groupId?: string; players?: BoardPlayers } = {},
): Promise<PeriodLeaderboardRow[]> {
  const from = opts.settledFrom ? sql`and b.settled_at >= ${opts.settledFrom.toISOString()}::timestamptz` : sql``;
  const to = opts.settledTo ? sql`and b.settled_at < ${opts.settledTo.toISOString()}::timestamptz` : sql``;
  const league = opts.league
    ? sql`and exists (select 1 from bet_legs bl0 where bl0.bet_id = b.id) and not exists (
        select 1 from bet_legs bl join events e on e.id = bl.event_id
        where bl.bet_id = b.id and e.league <> ${opts.league}::league
      )`
    : sql``;
  const groupFilter = playersFilter(playersOf(opts), sql`w.user_id`);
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
      and b.status in ('won','lost','push','closed')
      ${from} ${to} ${league}
    where w.season_id = ${seasonId} and w.contest_id is null
    ${groupFilter}
    group by u.id, u.display_name
    order by u.display_name
  `);
  return (Array.isArray(res) ? res : (res as { rows: PeriodLeaderboardRow[] }).rows) as PeriodLeaderboardRow[];
}


/**
 * Annual profit rows (ADR 0007), season wallets only (contest wallets never count).
 *
 * - No `league`: for each player, the sum over the year's months of that month's season-wallet
 *   profit (balance + open stakes - granted), live for the current month. Months without a wallet
 *   contribute 0. `settledBets` counts won/lost/push season bets in the year's wallets.
 * - With `league`: realized profit (payout - stake) of season bets settled in [settledFrom, settledTo)
 *   whose legs are ALL in that league (the same definition as the weekly / league boards).
 */
export async function getYearProfitRows(
  db: Db,
  year: number,
  opts: { settledFrom: Date; settledTo: Date; league?: League; players?: BoardPlayers },
): Promise<PeriodLeaderboardRow[]> {
  const seasonLike = `${String(year).padStart(4, "0")}-%`;
  const filter = playersFilter(opts.players, sql`w.user_id`);
  if (opts.league) {
    const res = await db.execute(sql`
      select
        u.id as "userId",
        u.display_name as "displayName",
        coalesce(sum(coalesce(b.payout, 0) - b.stake), 0)::float8 as "profit",
        (count(b.id))::int as "settledBets"
      from "user" u
      left join bets b
        on b.user_id = u.id and b.contest_id is null
        and b.status in ('won','lost','push','closed')
        and b.settled_at >= ${opts.settledFrom.toISOString()}::timestamptz
        and b.settled_at < ${opts.settledTo.toISOString()}::timestamptz
        and exists (select 1 from bet_legs bl0 where bl0.bet_id = b.id)
        and not exists (
          select 1 from bet_legs bl join events e on e.id = bl.event_id
          where bl.bet_id = b.id and e.league <> ${opts.league}::league
        )
      where exists (select 1 from wallets w where w.user_id = u.id and w.contest_id is null and w.season_id like ${seasonLike})
      ${playersFilter(opts.players, sql`u.id`)}
      group by u.id, u.display_name
      order by u.display_name
    `);
    return rowsOf<PeriodLeaderboardRow>(res);
  }
  const res = await db.execute(sql`
    select
      u.id as "userId",
      u.display_name as "displayName",
      sum(w.balance + coalesce(x.open_stakes, 0) - w.granted)::float8 as "profit",
      coalesce(sum(x.settled), 0)::int as "settledBets"
    from wallets w
    join "user" u on u.id = w.user_id
    left join lateral (
      select
        sum(b.stake) filter (where b.status = 'open') as open_stakes,
        count(*) filter (where b.status in ('won','lost','push','closed')) as settled
      from bets b where b.wallet_id = w.id
    ) x on true
    where w.season_id like ${seasonLike} and w.contest_id is null
    ${filter}
    group by u.id, u.display_name
    order by u.display_name
  `);
  return rowsOf<PeriodLeaderboardRow>(res);
}

/**
 * Skill (Sharpness) inputs per player (ADR 0007), as the sufficient statistics core's
 * `sharpnessFromSums` / `rankSkill` need.
 *
 * Legs: graded won/lost legs of settled bets (season AND contest bets), one per (player, selection) -
 * the earliest placement - whose bet settled in [from, to). Dedupe happens before the period filter,
 * so re-betting a pick in a later period cannot count it again. `league` keeps only legs on that
 * league's events. p is clamped in SQL to [SKILL_P_MIN, SKILL_P_MAX].
 *
 * Players: `all` / league scope list only players with at least one leg in scope; `following` and
 * `group` list every player in the set (zero legs = unranked).
 */
export async function getSkillRows(
  db: Db,
  opts: { from: Date; to: Date; league?: League; players?: BoardPlayers },
): Promise<SkillScoreInput[]> {
  const leagueJoin = opts.league ? sql`join events e on e.id = bl.event_id and e.league = ${opts.league}::league` : sql``;
  const padded = opts.players && opts.players.kind !== "all";
  const res = await db.execute(sql`
    with first_legs as (
      select distinct on (b.user_id, bl.selection_id)
        b.user_id,
        b.settled_at,
        least(greatest(bl.implied_prob_no_vig::float8, ${SKILL_P_MIN}::float8), ${SKILL_P_MAX}::float8) as p,
        (bl.result = 'won') as won
      from bet_legs bl
      join bets b on b.id = bl.bet_id
      ${leagueJoin}
      where bl.result in ('won','lost') and b.status in ('won','lost','push') and b.kind <> 'teaser' and b.settled_at is not null
      order by b.user_id, bl.selection_id, b.placed_at, b.id, bl.id
    ),
    legs as (
      select * from first_legs
      where settled_at >= ${opts.from.toISOString()}::timestamptz and settled_at < ${opts.to.toISOString()}::timestamptz
    )
    select
      u.id as "userId",
      u.display_name as "displayName",
      (count(l.user_id))::int as "n",
      (count(l.user_id) filter (where l.won))::int as "wins",
      coalesce(sum(l.p), 0)::float8 as "sumP",
      coalesce(sum(l.p * (1 - l.p)), 0)::float8 as "sumVar"
    from "user" u
    ${padded ? sql`left join` : sql`join`} legs l on l.user_id = u.id
    where true ${playersFilter(opts.players, sql`u.id`)}
    group by u.id, u.display_name
    order by u.display_name
  `);
  return rowsOf<SkillScoreInput>(res);
}
