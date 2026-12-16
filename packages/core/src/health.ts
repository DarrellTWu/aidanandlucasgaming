// Healthy-play rules (ADR 0010): pure helpers for self-set limits, breaks, activity time and the reality check.
import { SEASON_START_BANKROLL } from "./types";
import {
  ACTIVITY_IDLE_GAP_SECONDS,
  ACTIVITY_PING_INTERVAL_SECONDS,
  ACTIVITY_VISIT_CREDIT_SECONDS,
  BREAK_OPTIONS_HOURS,
  DAILY_BET_LIMIT_MAX,
  DAILY_BET_LIMIT_MIN,
  REALITY_CHECK_LOSS_FRACTION,
  REMINDER_MINUTES_MAX,
  REMINDER_MINUTES_MIN,
} from "./tuning";

export type BreakOption = keyof typeof BREAK_OPTIONS_HOURS;
export const BREAK_OPTIONS = Object.keys(BREAK_OPTIONS_HOURS) as BreakOption[];
export const isBreakOption = (v: unknown): v is BreakOption => typeof v === "string" && v in BREAK_OPTIONS_HOURS;

export const BREAK_LABELS: Record<BreakOption, string> = { "24h": "24 hours", "7d": "7 days", "30d": "30 days" };

const HOUR_MS = 3_600_000;

/** Is betting paused at `now`? */
export const isOnBreak = (breakUntil: Date | null, now: Date): boolean => breakUntil !== null && breakUntil.getTime() > now.getTime();

export type BreakResolution = { ok: true; until: Date } | { ok: false; reason: "shorter_than_current" };

/**
 * The end time after the player asks for a break of `option` starting `now`. A break can be extended
 * (a longer option from now) but never shortened or lifted: choosing something that would end before
 * the current break is refused. Choosing the same length again restarts nothing (keeps the later end).
 */
export function resolveBreak(current: Date | null, now: Date, option: BreakOption): BreakResolution {
  const until = new Date(now.getTime() + BREAK_OPTIONS_HOURS[option] * HOUR_MS);
  if (isOnBreak(current, now) && until.getTime() < current!.getTime()) return { ok: false, reason: "shorter_than_current" };
  return { ok: true, until };
}

/** Validate a daily bet-count limit (null = no limit). */
export function parseDailyBetLimit(v: unknown): { ok: true; value: number | null } | { ok: false; message: string } {
  if (v === null || v === undefined) return { ok: true, value: null };
  if (typeof v !== "number" || !Number.isInteger(v) || v < DAILY_BET_LIMIT_MIN || v > DAILY_BET_LIMIT_MAX)
    return { ok: false, message: `Choose a whole number from ${DAILY_BET_LIMIT_MIN} to ${DAILY_BET_LIMIT_MAX}, or leave it off.` };
  return { ok: true, value: v };
}

/** Validate a daily time reminder in minutes (null = off). */
export function parseReminderMinutes(v: unknown): { ok: true; value: number | null } | { ok: false; message: string } {
  if (v === null || v === undefined) return { ok: true, value: null };
  if (typeof v !== "number" || !Number.isInteger(v) || v < REMINDER_MINUTES_MIN || v > REMINDER_MINUTES_MAX)
    return { ok: false, message: `Choose a reminder between ${REMINDER_MINUTES_MIN} and ${REMINDER_MINUTES_MAX} minutes, or turn it off.` };
  return { ok: true, value: v };
}

export type PlayRefusal = { code: "on_break" | "daily_limit"; message: string };

const dayLabel = (d: Date): string =>
  d.toLocaleString("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** Kind, plain refusal copy for a paused player. */
export const breakMessage = (until: Date): string =>
  `You're on a break you chose, until ${dayLabel(until)} (New York time). You can still browse, and your open bets keep playing out. See you then.`;

export const dailyLimitMessage = (limit: number): string =>
  `You've reached the daily limit you set (${limit} ${limit === 1 ? "bet" : "bets"}). It resets at midnight New York time. Nice work sticking to your plan.`;

/**
 * Whether a placement is allowed. `placedToday` counts today's placements (a round robin is one);
 * `adding` is how many this action would add (1).
 */
export function playRefusal(
  s: { breakUntil: Date | null; dailyBetLimit: number | null },
  placedToday: number,
  now: Date,
  adding = 1,
): PlayRefusal | null {
  if (isOnBreak(s.breakUntil, now)) return { code: "on_break", message: breakMessage(s.breakUntil!) };
  if (s.dailyBetLimit !== null && placedToday + adding > s.dailyBetLimit)
    return { code: "daily_limit", message: dailyLimitMessage(s.dailyBetLimit) };
  return null;
}

/**
 * Activity ping accounting. `lastSeen` is the previous accepted ping on the same day (null = first of
 * the day). Pings closer than the interval are ignored (server-side throttle); a gap within the idle
 * window credits the gap; anything else is a new visit and credits one minute.
 */
export function activityCredit(lastSeen: Date | null, now: Date): { accept: boolean; creditSeconds: number } {
  if (lastSeen === null) return { accept: true, creditSeconds: ACTIVITY_VISIT_CREDIT_SECONDS };
  const gap = (now.getTime() - lastSeen.getTime()) / 1000;
  if (gap < ACTIVITY_PING_INTERVAL_SECONDS - 1) return { accept: false, creditSeconds: 0 }; // 1 s of clock slack
  if (gap <= ACTIVITY_IDLE_GAP_SECONDS) return { accept: true, creditSeconds: Math.round(gap) };
  return { accept: true, creditSeconds: ACTIVITY_VISIT_CREDIT_SECONDS };
}

/** Whole minutes (rounded) for display. */
export const minutesFromSeconds = (s: number): number => Math.round(s / 60);

/** Coins of net loss in one day that trigger the reality check. */
export const REALITY_CHECK_LOSS_COINS = Math.round(SEASON_START_BANKROLL * REALITY_CHECK_LOSS_FRACTION);

/** True when today's realized net (season bets settled today, coins) is a loss of at least the threshold. */
export const realityCheckTriggered = (netToday: number): boolean => netToday <= -REALITY_CHECK_LOSS_COINS;
