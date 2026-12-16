// Pure pool logic (ADR 0006): rounds, survivor elimination, pick'em scoring, prop pick'em payouts,
// join rules and window planning. No I/O. Picks are graded with the same gradeLeg as bets.
import { gradeLeg } from "./grading";
import { addDaysToDayId, dayBounds, dayIdFor, seasonBounds, seasonIdFor, weekBounds } from "./season";
import type { EventStatus, League, LegResult, MarketType, PropType, SelectionSide, SportEvent } from "./types";

export type PoolKind = "survivor" | "pickem" | "prop_pickem";
export type PoolStatus = "open" | "live" | "final" | "cancelled";
export type PoolVisibility = "public" | "group";

export const POOL_KINDS: readonly PoolKind[] = ["survivor", "pickem", "prop_pickem"];
export const POOL_KIND_LABEL: Record<PoolKind, string> = {
  survivor: "Survivor",
  pickem: "Pick'em",
  prop_pickem: "Prop pick'em",
};

export const PROP_ENTRY_MIN = 2;
export const PROP_ENTRY_MAX = 6;
/** Points for an entry with all picks correct, by number of picks that count (after pushes drop out). */
export const PROP_PAYOUT_POINTS: Readonly<Record<number, number>> = { 2: 3, 3: 5, 4: 10, 5: 20, 6: 40 };

export const MAX_ACTIVE_POOLS_PER_USER = 5;
export const POOL_NAME_MAX = 60;

// ---------------------------------------------------------------------------
// Rounds
// ---------------------------------------------------------------------------

/** Round key of a date: NFL = Monday of the NY week ("2026-12-14"); NBA = the NY calendar day. */
export function roundKeyFor(league: League, date: Date): string {
  return league === "NFL" ? weekBounds(date).id : dayIdFor(date);
}

/** [start, end) of a round. */
export function roundBoundsFor(league: League, key: string): { start: Date; end: Date } {
  if (league === "NBA") return dayBounds(key);
  const { start } = dayBounds(key);
  const w = weekBounds(new Date(start.getTime() + 12 * 3_600_000));
  return { start: w.start, end: w.end };
}

const labelFmt = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "America/New_York" });

export function roundLabel(league: League, key: string): string {
  const { start } = roundBoundsFor(league, key);
  const d = labelFmt.format(new Date(start.getTime() + 12 * 3_600_000));
  return league === "NFL" ? `Week of ${d.replace(/^\w+,\s*/, "")}` : d;
}

export interface PoolRound {
  key: string;
  events: SportEvent[];
  /** Earliest start among non-cancelled events; null if every game was cancelled. */
  firstStart: Date | null;
  lastStart: Date;
}

/** Groups the league's events that start inside [startsAt, endsAt) into rounds, oldest first. */
export function buildRounds(league: League, events: SportEvent[], window: { startsAt: Date; endsAt: Date }): PoolRound[] {
  const byKey = new Map<string, SportEvent[]>();
  for (const e of events) {
    const t = e.startsAt.getTime();
    if (e.league !== league || t < window.startsAt.getTime() || t >= window.endsAt.getTime()) continue;
    const key = roundKeyFor(league, e.startsAt);
    (byKey.get(key) ?? byKey.set(key, []).get(key)!).push(e);
  }
  return [...byKey.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, evs]) => {
      evs.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime() || a.id.localeCompare(b.id));
      const live = evs.filter((e) => e.status !== "cancelled");
      return { key, events: evs, firstStart: live[0]?.startsAt ?? null, lastStart: evs[evs.length - 1]!.startsAt };
    });
}

/** The round to show by default: the first with a game still to start, else the last one. */
export function currentRoundKey(rounds: PoolRound[], now: Date): string | null {
  if (rounds.length === 0) return null;
  const t = now.getTime();
  return (rounds.find((r) => r.lastStart.getTime() > t) ?? rounds[rounds.length - 1]!).key;
}

/** A game is open for picks until it starts (and only while scheduled). */
export function isEventOpen(e: { startsAt: Date; status: EventStatus }, now: Date): boolean {
  return e.status === "scheduled" && e.startsAt.getTime() > now.getTime();
}

// ---------------------------------------------------------------------------
// Picks and grading
// ---------------------------------------------------------------------------

export interface PoolPick {
  userId: string;
  roundKey: string;
  eventId: string;
  marketType: MarketType;
  side: SelectionSide;
  /** spread / prop line locked when the pick was made */
  line: number | null;
  propType?: PropType | null;
  playerName?: string | null;
  /** survivor: the team picked to win */
  team?: string | null;
  confidence?: number | null;
  /** cached grade; recomputed from the event when absent */
  result?: LegResult | null;
}

/** Grades a pick (null while undecided). A stored result wins. */
export function gradePoolPick(pick: PoolPick, event: SportEvent | undefined): LegResult | null {
  if (pick.result) return pick.result;
  if (!event) return null;
  return gradeLeg(
    {
      selectionId: "",
      eventId: pick.eventId,
      marketType: pick.marketType,
      side: pick.side,
      americanOdds: -110,
      line: pick.line,
      propType: pick.propType ?? null,
      playerName: pick.playerName ?? null,
    },
    event,
  );
}

type EventsById = ReadonlyMap<string, SportEvent>;

/** Team name a moneyline side stands for. */
export const teamForSide = (e: { homeTeam: string; awayTeam: string }, side: SelectionSide): string =>
  side === "home" ? e.homeTeam : e.awayTeam;

// ---------------------------------------------------------------------------
// Survivor
// ---------------------------------------------------------------------------

export type SurvivorReason = "lost" | "tie" | "no_pick";
export type SurvivorRoundStatus = "survived" | "eliminated" | "pending" | "cancelled";

export interface SurvivorRoundOutcome {
  roundKey: string;
  eventId: string | null;
  team: string | null;
  status: SurvivorRoundStatus;
  reason: SurvivorReason | null;
}

export interface SurvivorEntrant {
  userId: string;
  status: "alive" | "eliminated" | "winner";
  eliminatedRound: string | null;
  reason: SurvivorReason | null;
  /** Teams this entrant can no longer pick (cancelled games do not consume a team). */
  usedTeams: string[];
  history: SurvivorRoundOutcome[];
}

export interface SurvivorState {
  entrants: SurvivorEntrant[];
  /** First round not yet resolved for everyone still alive; where picks are made. null = none left. */
  activeRoundKey: string | null;
  finished: boolean;
  winners: string[];
}

export interface SurvivorInput {
  rounds: PoolRound[];
  entrants: string[];
  picks: PoolPick[];
  eventsById: EventsById;
  now: Date;
  /** now >= the pool's endsAt: remaining entrants co-win once their last round resolves. */
  poolEnded: boolean;
}

function survivorOutcome(
  pick: PoolPick | undefined,
  round: PoolRound,
  eventsById: EventsById,
  now: Date,
): Pick<SurvivorRoundOutcome, "status" | "reason"> {
  if (!pick) {
    return round.firstStart && now.getTime() >= round.firstStart.getTime()
      ? { status: "eliminated", reason: "no_pick" }
      : { status: "pending", reason: null };
  }
  switch (gradePoolPick(pick, eventsById.get(pick.eventId))) {
    case "won":
      return { status: "survived", reason: null };
    case "lost":
      return { status: "eliminated", reason: "lost" };
    case "push":
      return { status: "eliminated", reason: "tie" };
    case "void":
      return { status: "cancelled", reason: null };
    default:
      return { status: "pending", reason: null };
  }
}

/**
 * Survivor state. Rounds resolve in order; the next round is only played once every entrant still
 * alive has an outcome for the current one. A round whose games were all cancelled is skipped.
 */
export function computeSurvivor(input: SurvivorInput): SurvivorState {
  const { rounds, picks, eventsById, now } = input;
  const state = new Map<string, SurvivorEntrant>(
    input.entrants.map((userId) => [userId, { userId, status: "alive", eliminatedRound: null, reason: null, usedTeams: [], history: [] }]),
  );
  const pickBy = new Map(picks.map((p) => [`${p.userId}|${p.roundKey}`, p]));
  let active: string | null = null;
  let winners: string[] = [];
  let finished = false;

  const playable = rounds.filter((r) => r.firstStart !== null);
  for (const round of playable) {
    const alive = [...state.values()].filter((e) => e.status === "alive");
    if (alive.length === 0) break;
    let pending = false;
    const fallen: SurvivorEntrant[] = [];
    for (const e of alive) {
      const pick = pickBy.get(`${e.userId}|${round.key}`);
      const o = survivorOutcome(pick, round, eventsById, now);
      e.history.push({ roundKey: round.key, eventId: pick?.eventId ?? null, team: pick?.team ?? null, ...o });
      if (pick?.team && o.status !== "cancelled") e.usedTeams.push(pick.team);
      if (o.status === "pending") pending = true;
      if (o.status === "eliminated") {
        e.status = "eliminated";
        e.eliminatedRound = round.key;
        e.reason = o.reason;
        fallen.push(e);
      }
    }
    if (pending) {
      active = round.key;
      break;
    }
    const left = [...state.values()].filter((e) => e.status === "alive");
    if (left.length === 0) {
      winners = fallen.map((e) => e.userId); // everyone fell together: co-winners
      finished = true;
      break;
    }
    if (left.length === 1 && state.size > 1) {
      winners = [left[0]!.userId];
      finished = true;
      break;
    }
  }

  if (!finished && active === null && input.poolEnded && playable.length > 0) {
    const left = [...state.values()].filter((e) => e.status === "alive");
    if (left.length > 0) {
      winners = left.map((e) => e.userId);
      finished = true;
    }
  }
  if (finished) {
    for (const e of state.values()) {
      if (winners.includes(e.userId)) e.status = "winner";
    }
  }
  return { entrants: [...state.values()], activeRoundKey: finished ? null : active, finished, winners };
}

/** Plain-language reason for the standings table. */
export function survivorReasonLabel(r: SurvivorReason | null): string {
  return r === "lost" ? "Lost" : r === "tie" ? "Tied (ties are out)" : r === "no_pick" ? "No pick before the first kickoff" : "";
}

/** Order survivors: winners, alive, then those eliminated later first; name tiebreak left to caller. */
export function sortSurvivors(list: SurvivorEntrant[]): SurvivorEntrant[] {
  const rank = (e: SurvivorEntrant) => (e.status === "winner" ? 0 : e.status === "alive" ? 1 : 2);
  return [...list].sort(
    (a, b) => rank(a) - rank(b) || (b.eliminatedRound ?? "").localeCompare(a.eliminatedRound ?? "") || a.userId.localeCompare(b.userId),
  );
}

// ---------------------------------------------------------------------------
// Pick'em
// ---------------------------------------------------------------------------

export interface PoolScoreRow {
  userId: string;
  rank: number;
  score: number;
  /** picks won / total picks decided */
  correct: number;
  graded: number;
}

/** Competition ranking (1,1,3): equal score and equal tiebreak share a rank. */
function assignRanks<T extends { score: number; correct: number }>(rows: T[]): (T & { rank: number })[] {
  const sorted = [...rows].sort((a, b) => b.score - a.score || b.correct - a.correct);
  const out: (T & { rank: number })[] = [];
  sorted.forEach((r, i) => {
    const prev = out[i - 1];
    out.push({ ...r, rank: prev && prev.score === r.score && prev.correct === r.correct ? prev.rank : i + 1 });
  });
  return out;
}

/** Error text if `values` are not unique whole numbers within 1..n, else null. */
export function validateConfidence(values: number[], n: number): string | null {
  const seen = new Set<number>();
  for (const v of values) {
    if (!Number.isInteger(v) || v < 1 || v > n) return `Confidence points must be whole numbers from 1 to ${n}.`;
    if (seen.has(v)) return "Each confidence point can only be used once.";
    seen.add(v);
  }
  return null;
}

export function pickemPickScore(pick: PoolPick, result: LegResult | null, confidence: boolean): number {
  if (result !== "won") return 0;
  return confidence ? (pick.confidence ?? 0) : 1;
}

export interface PickemInput {
  entrants: string[];
  picks: PoolPick[];
  eventsById: EventsById;
  confidence: boolean;
}

function scoreRows(
  entrants: string[],
  picks: PoolPick[],
  eventsById: EventsById,
  confidence: boolean,
): (PoolScoreRow)[] {
  const acc = new Map(entrants.map((u) => [u, { userId: u, score: 0, correct: 0, graded: 0 }]));
  for (const p of picks) {
    const row = acc.get(p.userId);
    if (!row) continue;
    const result = gradePoolPick(p, eventsById.get(p.eventId));
    if (result === null) continue;
    row.graded++;
    if (result === "won") row.correct++;
    row.score += pickemPickScore(p, result, confidence);
  }
  return assignRanks([...acc.values()]);
}

/** Standings per round and cumulative. Entrants with no picks rank with a zero score. */
export function computePickemStandings(i: PickemInput): { overall: PoolScoreRow[]; byRound: Record<string, PoolScoreRow[]> } {
  const rounds = [...new Set(i.picks.map((p) => p.roundKey))].sort();
  const byRound: Record<string, PoolScoreRow[]> = {};
  for (const r of rounds) {
    byRound[r] = scoreRows(i.entrants, i.picks.filter((p) => p.roundKey === r), i.eventsById, i.confidence);
  }
  return { overall: scoreRows(i.entrants, i.picks, i.eventsById, i.confidence), byRound };
}

// ---------------------------------------------------------------------------
// Prop pick'em
// ---------------------------------------------------------------------------

export type PropEntryStatus = "pending" | "won" | "lost" | "void";
export interface PropEntryResult {
  status: PropEntryStatus;
  picks: number;
  /** picks that count after pushes/voids drop out */
  effective: number;
  points: number;
}

/**
 * Scores one entry from its picks' results (null = undecided). Any loss = 0 points. Pushed or void
 * picks drop out and the entry pays at the smaller size's tier; fewer than 2 left = void (0).
 * `locked` = the first game has started, so the pick count can no longer grow.
 */
export function gradePropEntry(results: (LegResult | null)[], locked: boolean): PropEntryResult {
  const n = results.length;
  if (results.includes("lost")) return { status: "lost", picks: n, effective: 0, points: 0 };
  if (n < PROP_ENTRY_MIN) return { status: locked ? "void" : "pending", picks: n, effective: n, points: 0 };
  if (results.includes(null)) return { status: "pending", picks: n, effective: n, points: 0 };
  const effective = results.filter((r) => r === "won").length;
  if (effective < PROP_ENTRY_MIN) return { status: "void", picks: n, effective, points: 0 };
  return { status: "won", picks: n, effective, points: PROP_PAYOUT_POINTS[effective] ?? 0 };
}

/** Whether an entry's pick set is frozen: any of its games has started. */
export function propEntryLocked(events: { startsAt: Date; status: EventStatus }[], now: Date): boolean {
  return events.some((e) => !isEventOpen(e, now));
}

export interface PropStandingRow extends PoolScoreRow {
  entries: number;
}

export function computePropStandings(i: {
  entrants: string[];
  picks: PoolPick[];
  eventsById: EventsById;
  now: Date;
}): { overall: PropStandingRow[]; entries: Map<string, PropEntryResult> } {
  const groups = new Map<string, PoolPick[]>();
  for (const p of i.picks) (groups.get(`${p.userId}|${p.roundKey}`) ?? groups.set(`${p.userId}|${p.roundKey}`, []).get(`${p.userId}|${p.roundKey}`)!).push(p);
  const entries = new Map<string, PropEntryResult>();
  const acc = new Map(i.entrants.map((u) => [u, { userId: u, score: 0, correct: 0, graded: 0, entries: 0 }]));
  for (const [key, picks] of groups) {
    const evs = picks.map((p) => i.eventsById.get(p.eventId)).filter((e): e is SportEvent => !!e);
    const locked = propEntryLocked(evs, i.now);
    const res = gradePropEntry(picks.map((p) => gradePoolPick(p, i.eventsById.get(p.eventId))), locked);
    entries.set(key, res);
    const row = acc.get(picks[0]!.userId);
    if (!row) continue;
    if (res.status === "won" || res.status === "lost") {
      row.graded++;
      row.entries++;
    }
    if (res.status === "won") row.correct++;
    row.score += res.points;
  }
  const ranked = assignRanks([...acc.values()]).map((r) => ({ ...r }));
  return { overall: ranked as PropStandingRow[], entries };
}

// ---------------------------------------------------------------------------
// Joining, windows, system pools
// ---------------------------------------------------------------------------

export interface JoinInput {
  kind: PoolKind;
  status: PoolStatus;
  endsAt: Date;
  rounds: PoolRound[];
  now: Date;
}

/**
 * Why `now` is too late to join (null = fine). Survivor entry closes at the first kickoff of the
 * pool's first round; the other formats accept entrants until the pool ends (earlier rounds score 0).
 */
export function joinPoolError(i: JoinInput): string | null {
  if (i.status === "final" || i.status === "cancelled") return "This pool is over.";
  if (i.now.getTime() >= i.endsAt.getTime()) return "This pool has ended.";
  if (i.kind === "survivor") {
    const first = i.rounds.find((r) => r.firstStart)?.firstStart;
    if (first && i.now.getTime() >= first.getTime()) return "Survivor entry closed at the first kickoff.";
  }
  return null;
}

/** When survivor entry closes (first kickoff of the first playable round), or null if unknown. */
export function survivorEntryDeadline(rounds: PoolRound[]): Date | null {
  return rounds.find((r) => r.firstStart)?.firstStart ?? null;
}

export type PoolWindowPreset = "week" | "month";

/**
 * Window for a user-created pool. `week` = 7 days; `month` = through the end of this NY month.
 * Survivor pools start at the beginning of the first round that has not kicked off yet (so entry
 * is open); null if no such game exists in `events` (nothing to play).
 */
export function poolWindowFor(
  kind: PoolKind,
  league: League,
  preset: PoolWindowPreset,
  now: Date,
  events: Pick<SportEvent, "league" | "startsAt" | "status">[],
): { startsAt: Date; endsAt: Date } | null {
  const today = dayBounds(dayIdFor(now)).start;
  const monthEnd = seasonBounds(seasonIdFor(now)).end;
  const weekEnd = dayBounds(addDaysToDayId(dayIdFor(now), 7)).start;
  const endsAt = preset === "month" ? monthEnd : weekEnd;
  if (kind !== "survivor") return { startsAt: today, endsAt };
  const start = survivorStartFor(league, events, now, endsAt);
  return start ? { startsAt: start, endsAt: start.getTime() >= endsAt.getTime() ? endsAt : maxDate(endsAt, roundBoundsFor(league, roundKeyFor(league, start)).end) } : null;
}

const maxDate = (a: Date, b: Date) => (a.getTime() >= b.getTime() ? a : b);

/** Start of the first round whose first kickoff is after `now` and before `before`; null if none. */
export function survivorStartFor(
  league: League,
  events: Pick<SportEvent, "league" | "startsAt" | "status">[],
  now: Date,
  before: Date,
): Date | null {
  const next = events
    .filter((e) => e.league === league && e.status !== "cancelled" && e.startsAt.getTime() > now.getTime() && e.startsAt.getTime() < before.getTime())
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())[0];
  return next ? roundBoundsFor(league, roundKeyFor(league, next.startsAt)).start : null;
}

export interface PlannedPool {
  key: string;
  kind: PoolKind;
  name: string;
  league: League;
  startsAt: Date;
  endsAt: Date;
}

/**
 * System pools implied by the synced fixtures: an "NFL Survivor" per season-month (starting at the
 * first not-yet-started NFL round) and a weekly "NBA Pick'em" for this and next week when games exist.
 */
export function planSystemPools(events: Pick<SportEvent, "league" | "startsAt" | "status">[], now: Date): PlannedPool[] {
  const plans: PlannedPool[] = [];
  const season = seasonIdFor(now);
  const { start: mStart, end: mEnd } = seasonBounds(season);
  const start = survivorStartFor("NFL", events, now, mEnd);
  if (start) {
    const monthName = new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "America/New_York" }).format(new Date(mStart.getTime() + 12 * 3_600_000));
    plans.push({
      key: `nfl-survivor:${season}`,
      kind: "survivor",
      name: `NFL Survivor - ${monthName}`,
      league: "NFL",
      startsAt: start,
      endsAt: maxDate(mEnd, roundBoundsFor("NFL", roundKeyFor("NFL", start)).end),
    });
  }
  const w = weekBounds(now);
  for (const b of [w, weekBounds(w.end)]) {
    const has = events.some((e) => e.league === "NBA" && e.status !== "cancelled" && e.startsAt.getTime() >= Math.max(b.start.getTime(), now.getTime() - 86_400_000) && e.startsAt.getTime() < b.end.getTime());
    if (!has) continue;
    const label = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" }).format(new Date(b.start.getTime() + 12 * 3_600_000));
    plans.push({ key: `nba-pickem:${b.id}`, kind: "pickem", name: `NBA Pick'em - week of ${label}`, league: "NBA", startsAt: b.start, endsAt: b.end });
  }
  return plans;
}

/** Pool status implied by the clock alone (finalization is decided by the caller from grades). */
export function poolStatusAt(status: PoolStatus, startsAt: Date, now: Date): PoolStatus {
  if (status === "final" || status === "cancelled") return status;
  return now.getTime() >= startsAt.getTime() ? "live" : "open";
}
