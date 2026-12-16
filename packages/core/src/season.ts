import { BOOK_TIMEZONE, DAILY_ALLOWANCE, SEASON_START_BANKROLL } from "./types";

const partsFmt = new Intl.DateTimeFormat("en-US", {
  timeZone: BOOK_TIMEZONE,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

function bookParts(date: Date) {
  const p: Record<string, string> = {};
  for (const { type, value } of partsFmt.formatToParts(date)) p[type] = value;
  return {
    year: Number(p.year),
    month: Number(p.month),
    day: Number(p.day),
    hour: Number(p.hour),
    minute: Number(p.minute),
    second: Number(p.second),
  };
}

const pad = (n: number, w = 2) => String(n).padStart(w, "0");

/** Season id = calendar month in BOOK_TIMEZONE, e.g. "2026-03". */
export function seasonIdFor(date: Date): string {
  const { year, month } = bookParts(date);
  return `${pad(year, 4)}-${pad(month)}`;
}

/** Day id = calendar day in BOOK_TIMEZONE, e.g. "2026-03-15". */
export function dayIdFor(date: Date): string {
  const { year, month, day } = bookParts(date);
  return `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
}

/** UTC instant at which the given wall-clock time (midnight of y-m-1) occurs in BOOK_TIMEZONE. */
function zonedMonthStart(year: number, month: number): Date {
  return zonedMidnight(year, month, 1);
}

/** UTC instant of 00:00 on y-m-d (day may overflow the month) in BOOK_TIMEZONE. */
function zonedMidnight(year: number, month: number, day: number): Date {
  const wall = Date.UTC(year, month - 1, day);
  // Offset can differ before/after a transition, so iterate until stable.
  let guess = wall;
  for (let i = 0; i < 3; i++) {
    const p = bookParts(new Date(guess));
    const shown = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    const next = guess + (wall - shown);
    if (next === guess) break;
    guess = next;
  }
  return new Date(guess);
}

/** [start, end) as UTC instants of the month's boundaries in BOOK_TIMEZONE. */
export function seasonBounds(seasonId: string): { start: Date; end: Date } {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(seasonId);
  if (!match) throw new RangeError(`Invalid season id: ${seasonId}`);
  const y = Number(match[1]);
  const m = Number(match[2]);
  return {
    start: zonedMonthStart(y, m),
    end: m === 12 ? zonedMonthStart(y + 1, 1) : zonedMonthStart(y, m + 1),
  };
}

/** [start, end) UTC instants of the calendar year in BOOK_TIMEZONE. */
export function yearBounds(year: number): { start: Date; end: Date } {
  if (!Number.isInteger(year) || year < 1000 || year > 9999) throw new RangeError(`Invalid year: ${year}`);
  return { start: zonedMonthStart(year, 1), end: zonedMonthStart(year + 1, 1) };
}

/** Calendar year of `date` in BOOK_TIMEZONE. */
export function bookYearFor(date: Date): number {
  return bookParts(date).year;
}

/**
 * 1-based index of `dayId` within the season (first day of the month = 1).
 * Throws RangeError if dayId is malformed or not a day of that season.
 */
export function daysElapsedInSeason(seasonId: string, dayId: string): number {
  const sm = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(seasonId);
  if (!sm) throw new RangeError(`Invalid season id: ${seasonId}`);
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dayId);
  if (!dm || `${dm[1]}-${dm[2]}` !== seasonId) throw new RangeError(`Day ${dayId} is not in season ${seasonId}`);
  const day = Number(dm[3]);
  const daysInMonth = new Date(Date.UTC(Number(sm[1]), Number(sm[2]), 0)).getUTCDate();
  if (day < 1 || day > daysInMonth) throw new RangeError(`Invalid day id: ${dayId}`);
  return day;
}

/**
 * Total coins every player has been granted as of `dayId` (inclusive): the start
 * bankroll on day 1, plus DAILY_ALLOWANCE for each later day. Identical for all players.
 */
export function seasonGrantedThrough(seasonId: string, dayId: string): number {
  return SEASON_START_BANKROLL + DAILY_ALLOWANCE * (daysElapsedInSeason(seasonId, dayId) - 1);
}

/**
 * The Monday-to-Sunday week (BOOK_TIMEZONE) containing `date`, as [start, end) UTC instants.
 * `id` is the Monday's day id, e.g. "2026-12-14". Weeks may straddle two seasons.
 */
export function weekBounds(date: Date): { id: string; start: Date; end: Date } {
  const { year, month, day } = bookParts(date);
  const dow = new Date(Date.UTC(year, month - 1, day)).getUTCDay(); // 0 = Sunday
  const sinceMonday = (dow + 6) % 7;
  const monday = new Date(Date.UTC(year, month - 1, day - sinceMonday));
  const y = monday.getUTCFullYear();
  const m = monday.getUTCMonth() + 1;
  const d = monday.getUTCDate();
  return {
    id: `${pad(y, 4)}-${pad(m)}-${pad(d)}`,
    start: zonedMidnight(y, m, d),
    end: zonedMidnight(y, m, d + 7),
  };
}

/** Day id n days after (or before, if negative) `dayId` (pure calendar arithmetic). */
export function addDaysToDayId(dayId: string, n: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dayId);
  if (!m) throw new RangeError(`Invalid day id: ${dayId}`);
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + n));
  return `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** [start, end) UTC instants of the BOOK_TIMEZONE calendar day `dayId`. */
export function dayBounds(dayId: string): { start: Date; end: Date } {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dayId);
  if (!m) throw new RangeError(`Invalid day id: ${dayId}`);
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return { start: zonedMidnight(y, mo, d), end: zonedMidnight(y, mo, d + 1) };
}

/** Wall-clock hour (0-23) in BOOK_TIMEZONE. */
export function bookHourFor(date: Date): number {
  return bookParts(date).hour;
}

/** Weekday in BOOK_TIMEZONE: 0 = Sunday ... 6 = Saturday. */
export function bookWeekdayFor(date: Date): number {
  const { year, month, day } = bookParts(date);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}
