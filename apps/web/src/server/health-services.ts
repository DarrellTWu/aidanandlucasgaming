// Healthy-play services (ADR 0010): the placement guard used by every bet path, plus the settings operations
// behind the Me page. Kept free of other service imports so services.ts and bet-services.ts can both use it.
import {
  BREAK_LABELS,
  dayIdFor,
  parseDailyBetLimit,
  parseReminderMinutes,
  playRefusal,
  type BreakOption,
  type PlayRefusal,
} from "@alg/core";
import {
  countPlacementsOnDay,
  dismissRealityCheck,
  dismissReminder,
  getPlaySettings,
  savePlayLimits,
  startBreak,
  type Db,
} from "@alg/db";

/**
 * Refuses a bet placement while the player is on a self-set break or has reached their daily bet limit.
 * Call it first in every placement path (season, contest wallet, SGP, teaser, round robin, live, futures,
 * tail / fade). Closing a bet is not a placement and never calls this. Returns null when allowed.
 */
export async function betPlacementRefusal(db: Db, userId: string, now: Date): Promise<PlayRefusal | null> {
  const settings = await getPlaySettings(db, userId);
  // Only count today's bets when a limit is set and no break already decides it.
  const placed = settings.dailyBetLimit !== null ? await countPlacementsOnDay(db, userId, dayIdFor(now)) : 0;
  return playRefusal(settings, placed, now, 1);
}

export type HealthResult = { ok: true; message: string } | { ok: false; error: string };

export async function saveLimitsForUser(db: Db, userId: string, input: { dailyBetLimit: unknown; reminderMinutes: unknown }, now: Date): Promise<HealthResult> {
  const bets = parseDailyBetLimit(input.dailyBetLimit);
  if (!bets.ok) return { ok: false, error: bets.message };
  const rem = parseReminderMinutes(input.reminderMinutes);
  if (!rem.ok) return { ok: false, error: rem.message };
  await savePlayLimits(db, userId, { dailyBetLimit: bets.value, reminderMinutes: rem.value }, now);
  return { ok: true, message: "Saved. Your limits are on." };
}

export async function takeBreakForUser(db: Db, userId: string, option: BreakOption, now: Date): Promise<HealthResult> {
  const res = await startBreak(db, userId, option, now);
  if (!res.ok) return { ok: false, error: res.message };
  return { ok: true, message: `Your break has started (${BREAK_LABELS[option]}). Betting is paused until it ends; browsing is still open.` };
}

export const dismissReminderForUser = (db: Db, userId: string, now: Date) => dismissReminder(db, userId, dayIdFor(now), now);
export const dismissRealityCheckForUser = (db: Db, userId: string, now: Date) => dismissRealityCheck(db, userId, dayIdFor(now), now);
