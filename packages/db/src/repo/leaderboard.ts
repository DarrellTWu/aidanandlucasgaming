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
export async function getLeaderboardRows(db: Db, seasonId: string): Promise<LeaderboardRow[]> {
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
    where w.season_id = ${seasonId}
    group by u.id, u.display_name, w.id, w.balance, w.granted
    order by u.display_name
  `);
  // postgres-js returns the rows array directly; PGlite returns { rows }.
  const rows = (Array.isArray(res) ? res : (res as { rows: LeaderboardRow[] }).rows) as LeaderboardRow[];
  return rows;
}
