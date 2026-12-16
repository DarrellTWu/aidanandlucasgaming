// URL contract of the Leaderboards hub (ADR 0007): /leaderboard?metric=&period=&scope=
// Pure and shared by the page and its links. Anything invalid falls back to the defaults.
import { z } from "zod";
import { idSchema } from "./schemas";

export const LB_METRICS = ["profit", "skill"] as const;
export const LB_PERIODS = ["week", "month", "year"] as const;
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
  const { metric, period } = schema.parse({ metric: first(sp.metric), period: first(sp.period) });
  const scopeRaw = first(sp.scope);
  const scope = parseScope(scopeRaw !== undefined ? scopeRaw : first(sp.league));
  return { metric, period, scope };
}

export function leaderboardHref(p: Partial<LbParams> = {}): string {
  const v = { ...DEFAULT_LB, ...p };
  const q = new URLSearchParams();
  if (v.metric !== DEFAULT_LB.metric) q.set("metric", v.metric);
  if (v.period !== DEFAULT_LB.period) q.set("period", v.period);
  if (v.scope.kind !== "all") q.set("scope", scopeToParam(v.scope));
  const qs = q.toString();
  return qs ? `/leaderboard?${qs}` : "/leaderboard";
}
