// Play streak (docs/game-design/progression.md section 5). Pure: the db layer stores the state and calls advanceStreak.
import { STREAK_FREEZE_EVERY, STREAK_FREEZE_MAX, XP_STREAK_CAP, XP_STREAK_PER_DAY } from "./tuning";
import { addDaysToDayId } from "./season";

export interface StreakState {
  /** Consecutive streak days, counting today once recorded */
  current: number;
  longest: number;
  /** Freezes held (0..STREAK_FREEZE_MAX) */
  freezes: number;
  /** Last New York day id with a recorded visit; null before the first visit */
  lastDay: string | null;
}

export const emptyStreak = (): StreakState => ({ current: 0, longest: 0, freezes: 0, lastDay: null });

/** Inclusive range of New York day ids covered by a self-chosen break (ADR 0010). Missed days inside it never hurt the streak. */
export interface BreakWindow {
  from: string;
  to: string;
}

export interface StreakStep {
  state: StreakState;
  /** False when `today` was already recorded (or is in the past): nothing changed */
  newDay: boolean;
  freezesUsed: number;
  /** The streak ran out of freezes and restarted; the length it had */
  brokeFrom: number | null;
  freezeEarned: boolean;
  /** XP for today's streak day (0 when not a new day) */
  xp: number;
}

/** XP for a streak day: 10 x length, capped at 70. */
export const streakXp = (length: number): number => (length <= 0 ? 0 : Math.min(XP_STREAK_CAP, XP_STREAK_PER_DAY * length));

const inWindow = (day: string, w: BreakWindow | null) => w !== null && day >= w.from && day <= w.to;

/** Gap beyond which the streak is simply over (also bounds the loop). */
const MAX_GAP_DAYS = 400;

/**
 * Records a visit on `today`. Missed days since the last visit are handled in order: a day inside the break
 * window is skipped (no break, no freeze used); otherwise a held freeze covers it; with no freeze left the
 * streak restarts at 1. Every STREAK_FREEZE_EVERY-th consecutive day earns a freeze (hold at most STREAK_FREEZE_MAX).
 */
export function advanceStreak(prev: StreakState, today: string, brk: BreakWindow | null = null): StreakStep {
  const noop: StreakStep = { state: prev, newDay: false, freezesUsed: 0, brokeFrom: null, freezeEarned: false, xp: 0 };
  if (prev.lastDay !== null && today <= prev.lastDay) return noop;
  let current = prev.current;
  let freezes = prev.freezes;
  let freezesUsed = 0;
  let brokeFrom: number | null = null;
  if (prev.lastDay === null) {
    current = 0;
  } else {
    let day = addDaysToDayId(prev.lastDay, 1);
    let guard = 0;
    while (day < today) {
      if (++guard > MAX_GAP_DAYS) {
        brokeFrom = current;
        current = 0;
        break;
      }
      if (!inWindow(day, brk)) {
        if (freezes > 0) {
          freezes -= 1;
          freezesUsed += 1;
        } else {
          brokeFrom = current;
          current = 0;
          break;
        }
      }
      day = addDaysToDayId(day, 1);
    }
  }
  current += 1;
  const freezeEarned = current % STREAK_FREEZE_EVERY === 0 && freezes < STREAK_FREEZE_MAX;
  if (freezeEarned) freezes += 1;
  return {
    state: { current, longest: Math.max(prev.longest, current), freezes, lastDay: today },
    newDay: true,
    freezesUsed,
    brokeFrom: brokeFrom !== null && brokeFrom > 0 ? brokeFrom : null,
    freezeEarned,
    xp: streakXp(current),
  };
}

/** Days of streak left until the next freeze is earned. */
export const daysToNextFreeze = (current: number): number => STREAK_FREEZE_EVERY - (current % STREAK_FREEZE_EVERY);
