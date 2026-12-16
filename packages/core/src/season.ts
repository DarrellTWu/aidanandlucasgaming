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
  const wall = Date.UTC(year, month - 1, 1);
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
