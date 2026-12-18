// Web push policy (pure): quiet hours, the daily cap and "streak at risk" eligibility. Delivery lives in the web app.
import { PUSH_DAILY_CAP, PUSH_QUIET_END_HOUR, PUSH_QUIET_START_HOUR, STREAK_AT_RISK_HOUR, STREAK_AT_RISK_MIN_STREAK } from "./tuning";
import { addDaysToDayId, bookHourFor, dayIdFor } from "./season";
import { NOTIFICATION_CATEGORIES, type NotificationCategory } from "./notifications";

/** Per-category push preference. Applies only once the player has opted in (has a push subscription). */
export type PushPrefs = Record<NotificationCategory, boolean>;
export const DEFAULT_PUSH_PREFS: PushPrefs = { bets: true, competitions: true, social: true, achievements: true };
export const PUSH_CATEGORIES = NOTIFICATION_CATEGORIES;

/** True during quiet hours in the book timezone (New York). The window may wrap midnight. */
export function isQuietHour(now: Date, start = PUSH_QUIET_START_HOUR, end = PUSH_QUIET_END_HOUR): boolean {
  const h = bookHourFor(now);
  return start <= end ? h >= start && h < end : h >= start || h < end;
}

export type PushDecision = "send" | "wait" | "drop";

/** What to do with a push right now: send it, hold it until quiet hours end, or drop it (daily cap reached). */
export function decidePush(now: Date, sentToday: number, cap = PUSH_DAILY_CAP): PushDecision {
  if (sentToday >= cap) return "drop";
  return isQuietHour(now) ? "wait" : "send";
}

export interface StreakAtRiskInput {
  now: Date;
  current: number;
  /** Last New York day with a recorded visit */
  lastDay: string | null;
  onBreak: boolean;
}

/** Evening nudge: a real streak, not yet visited today, not on a break. */
export function streakAtRiskEligible(i: StreakAtRiskInput): boolean {
  if (i.onBreak || i.current < STREAK_AT_RISK_MIN_STREAK || !i.lastDay) return false;
  // Only a streak that is alive right now: last visit was yesterday (older gaps were already settled by freezes or ended it).
  if (i.lastDay !== addDaysToDayId(dayIdFor(i.now), -1)) return false;
  const h = bookHourFor(i.now);
  return h >= STREAK_AT_RISK_HOUR && !isQuietHour(i.now);
}
