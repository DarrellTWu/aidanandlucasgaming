// URL contract of the Leaderboards hub (ADR 0007): /leaderboard?metric=&period=&scope=
// Pure and shared by the page and its links. Anything invalid falls back to the defaults.
import { z } from "zod";
import { idSchema } from "./schemas";

export const LB_METRICS = ["profit", "skill", "xp"] as const;
/** "all" (all time) exists only for the XP metric; "year" never applies to XP. parseLeaderboardParams maps one to the other. */
export const LB_PERIODS = ["week", "month", "year", "all"] as const;
export type LbMetric = (typeof LB_METRICS)[number];
export type LbPeriod = (typeof LB_PERIODS)[number];

export type LbScope =
  | { kind: "all" }
  | { kind: "league"; league: "NBA" | "NFL" }
  | { kind: "following" }
  | { kind: "group"; groupId: string };

export interface LbParams {
  metric: LbMetric;
  period: LbPeriod;
  scope: LbScope;
}

export const DEFAULT_LB: LbParams = { metric: "profit", period: "month", scope: { kind: "all" } };

export const scopeToParam = (s: LbScope): string =>
  s.kind === "league" ? s.league : s.kind === "group" ? `group:${s.groupId}` : s.kind;

export function parseScope(raw: unknown): LbScope {
  if (typeof raw !== "string") return DEFAULT_LB.scope;
  if (raw === "NBA" || raw === "NFL") return { kind: "league", league: raw };
  if (raw === "following") return { kind: "following" };
  if (raw.startsWith("group:")) {
    const id = idSchema.safeParse(raw.slice("group:".length));
    if (id.success) return { kind: "group", groupId: id.data };
  }
  return DEFAULT_LB.scope;
}

type Param = string | string[] | undefined;
const first = (p: Param) => (Array.isArray(p) ? p[0] : p);

const schema = z.object({
  metric: z.enum(LB_METRICS).catch(DEFAULT_LB.metric),
  // Legacy `period=season` meant the month.
  period: z.preprocess((v) => (v === "season" ? "month" : v), z.enum(LB_PERIODS)).catch(DEFAULT_LB.period),
});

/**
 * Parse Next search params. Bad values become defaults. Old links keep working:
 * `?period=season|week` and `?league=NBA|NFL` map to `period` / `scope` (an explicit `scope` wins).
 */
export function parseLeaderboardParams(sp: Record<string, Param>): LbParams {
  const { metric, period: rawPeriod } = schema.parse({ metric: first(sp.metric), period: first(sp.period) });
  const period: LbPeriod = metric === "xp" ? (rawPeriod === "year" ? "all" : rawPeriod) : rawPeriod === "all" ? "year" : rawPeriod;
  const scopeRaw = first(sp.scope);
  let scope = parseScope(scopeRaw !== undefined ? scopeRaw : first(sp.league));
  // XP is earned across every sport: there is no league scope.
  if (metric === "xp" && scope.kind === "league") scope = DEFAULT_LB.scope;
  return { metric, period, scope };
}

export function leaderboardHref(p: Partial<LbParams> = {}): string {
  const v = { ...DEFAULT_LB, ...p };
  const q = new URLSearchParams();
  if (v.metric !== DEFAULT_LB.metric) q.set("metric", v.metric);
  // Switching to XP turns "year" into all time and back; the URL only carries what differs from the default.
  const period: LbPeriod = v.metric === "xp" ? (v.period === "year" ? "all" : v.period) : v.period === "all" ? "year" : v.period;
  if (period !== DEFAULT_LB.period) q.set("period", period);
  const scope: LbScope = v.metric === "xp" && v.scope.kind === "league" ? { kind: "all" } : v.scope;
  if (scope.kind !== "all") q.set("scope", scopeToParam(scope));
  const qs = q.toString();
  return qs ? `/leaderboard?${qs}` : "/leaderboard";
}
