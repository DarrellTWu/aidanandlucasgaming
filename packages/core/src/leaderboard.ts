import { SKILL_MIN_LEGS, SKILL_MIN_LEGS_WEEK, SKILL_P_MAX, SKILL_P_MIN, YEAR_MIN_SETTLED_BETS } from "./tuning";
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

/** Annual profit board: same ordering as rankPeriodScores, with the yearly eligibility minimum. */
export function rankYearProfit(rows: PeriodScoreInput[]): PeriodStanding[] {
  return rankPeriodScores(rows, YEAR_MIN_SETTLED_BETS);
}

// --- Skill ("Sharpness"), ADR 0007 ------------------------------------------------------------

export interface SkillLeg {
  /** No-vig implied probability at placement. */
  p: number;
  won: boolean;
}

export interface Sharpness {
  /** Z-score of beating the market: sum(o - p) / sqrt(sum p(1 - p)). 0 when there are no legs. */
  z: number;
  /** Fraction of legs won (0-1). */
  hitRate: number;
  /** Mean clamped no-vig probability of the legs (0-1): the hit rate the market predicted. */
  marketRate: number;
  n: number;
}

export const clampSkillP = (p: number): number => Math.min(SKILL_P_MAX, Math.max(SKILL_P_MIN, p));

/** The sufficient statistics for Sharpness; the DB aggregates these in SQL (with p already clamped). */
export interface SharpnessSums {
  n: number;
  wins: number;
  /** sum of clamped p */
  sumP: number;
  /** sum of clamped p * (1 - p) */
  sumVar: number;
}

export function sharpnessFromSums({ n, wins, sumP, sumVar }: SharpnessSums): Sharpness {
  if (n <= 0 || sumVar <= 0) return { z: 0, hitRate: n > 0 ? wins / n : 0, marketRate: n > 0 ? sumP / n : 0, n: Math.max(0, n) };
  return { z: (wins - sumP) / Math.sqrt(sumVar), hitRate: wins / n, marketRate: sumP / n, n };
}

/**
 * Sharpness of a set of graded legs (won/lost only; the caller excludes push/void and dedupes
 * repeated bets on the same selection). `p` is clamped to [SKILL_P_MIN, SKILL_P_MAX].
 */
export function sharpness(legs: SkillLeg[]): Sharpness {
  const sums: SharpnessSums = { n: legs.length, wins: 0, sumP: 0, sumVar: 0 };
  for (const l of legs) {
    const p = clampSkillP(l.p);
    if (l.won) sums.wins += 1;
    sums.sumP += p;
    sums.sumVar += p * (1 - p);
  }
  return sharpnessFromSums(sums);
}

export type SkillPeriod = "week" | "month" | "year";

/** Graded legs needed to be ranked on the skill board for a period. */
export const skillMinLegs = (period: SkillPeriod): number => (period === "week" ? SKILL_MIN_LEGS_WEEK : SKILL_MIN_LEGS);

export interface SkillScoreInput extends SharpnessSums {
  userId: string;
  displayName: string;
}

export interface SkillStanding extends Sharpness {
  userId: string;
  displayName: string;
  eligible: boolean;
  rank: number | null;
}

/**
 * Rank by z (desc); ties broken by more legs, then userId. Competition ranking (1,2,2,4) among
 * eligible rows (>= minLegs graded legs); ineligible rows follow, unranked. z is compared at the
 * displayed precision (one decimal) so players showing the same Sharpness share a rank.
 */
export function rankSkill(rows: SkillScoreInput[], minLegs: number): SkillStanding[] {
  const scored = rows
    .map((r) => ({ userId: r.userId, displayName: r.displayName, ...sharpnessFromSums(r), eligible: r.n >= minLegs }))
    .sort(
      (a, b) =>
        Number(b.eligible) - Number(a.eligible) ||
        roundZ(b.z) - roundZ(a.z) ||
        b.n - a.n ||
        (a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0),
    );
  let rank = 0;
  return scored.map((r, i) => {
    if (!r.eligible) return { ...r, rank: null };
    if (i === 0 || roundZ(scored[i - 1]!.z) !== roundZ(r.z)) rank = i + 1;
    return { ...r, rank };
  });
}

/** z at the displayed precision (one decimal). */
export const roundZ = (z: number): number => Math.round(z * 10) / 10 + 0;

// --- XP board (progression.md section 11) ----------------------------------------------------------

export interface XpScoreInput {
  userId: string;
  displayName: string;
  /** XP earned in the period (all time: the ledger total) */
  xp: number;
}

export interface XpStanding extends XpScoreInput {
  /** Competition ranking (1,2,2,4); everyone with XP > 0 is ranked, there is no minimum activity gate. */
  rank: number;
}

export function rankXp(rows: XpScoreInput[]): XpStanding[] {
  const scored = rows
    .filter((r) => r.xp > 0)
    .sort((a, b) => b.xp - a.xp || (a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0));
  let rank = 0;
  return scored.map((r, i) => {
    if (i === 0 || scored[i - 1]!.xp !== r.xp) rank = i + 1;
    return { ...r, rank };
  });
}
