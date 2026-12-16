import { LEADERBOARD_MIN_SETTLED_BETS } from "./types";

export function seasonProfit(s: { balance: number; openStakes: number; granted: number }): number {
  return s.balance + s.openStakes - s.granted;
}

export interface StandingInput {
  userId: string;
  displayName: string;
  balance: number;
  openStakes: number;
  /** Total coins granted this season: initial grant plus all daily top-ups. */
  granted: number;
  settledBets: number;
}

export interface Standing extends StandingInput {
  profit: number;
  eligible: boolean;
  /** Competition ranking (1,2,2,4) among eligible rows; null if ineligible. */
  rank: number | null;
}

export function rankStandings(rows: StandingInput[]): Standing[] {
  const scored = rows
    .map((r) => ({
      ...r,
      profit: seasonProfit(r),
      eligible: r.settledBets >= LEADERBOARD_MIN_SETTLED_BETS,
    }))
    .sort(
      (a, b) =>
        Number(b.eligible) - Number(a.eligible) ||
        b.profit - a.profit ||
        b.settledBets - a.settledBets ||
        (a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0),
    );
  let rank = 0;
  return scored.map((r, i) => {
    if (!r.eligible) return { ...r, rank: null };
    if (i === 0 || scored[i - 1]!.profit !== r.profit) rank = i + 1;
    return { ...r, rank };
  });
}

/** A row of a period (weekly / per-league) board: realized profit on settled bets only. */
export interface PeriodScoreInput {
  userId: string;
  displayName: string;
  /** sum(payout - stake) over the settled bets in scope */
  profit: number;
  settledBets: number;
}

export interface PeriodStanding extends PeriodScoreInput {
  eligible: boolean;
  rank: number | null;
}

/** Same ordering and competition ranking as rankStandings, with a caller-chosen eligibility minimum. */
export function rankPeriodScores(rows: PeriodScoreInput[], minSettledBets: number): PeriodStanding[] {
  const scored = rows
    .map((r) => ({ ...r, eligible: r.settledBets >= minSettledBets }))
    .sort(
      (a, b) =>
        Number(b.eligible) - Number(a.eligible) ||
        b.profit - a.profit ||
        b.settledBets - a.settledBets ||
        (a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0),
    );
  let rank = 0;
  return scored.map((r, i) => {
    if (!r.eligible) return { ...r, rank: null };
    if (i === 0 || scored[i - 1]!.profit !== r.profit) rank = i + 1;
    return { ...r, rank };
  });
}
