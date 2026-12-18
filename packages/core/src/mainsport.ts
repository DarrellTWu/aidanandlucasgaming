// Main sport (docs/game-design/progression.md section 10; UI label "Your main"). Pure.
import { MAIN_SPORT_ELIGIBLE_BY_DAY, MAIN_SPORT_SWITCHES_PER_SEASON, MAIN_SPORT_XP_MULTIPLIER } from "./tuning";
import { dayBounds, seasonBounds, seasonIdFor } from "./season";
import type { League } from "./types";

export const MAIN_SPORT_LEAGUES: readonly League[] = ["NBA", "NFL"];
export const isLeague = (v: unknown): v is League => v === "NBA" || v === "NFL";

/** One pick of a main sport. History is every pick a player has made, in any season. */
export interface MainSportEntry {
  league: League;
  setAt: Date;
}

const sorted = (history: readonly MainSportEntry[]) => [...history].sort((a, b) => a.setAt.getTime() - b.setAt.getTime());

/** The main sport at instant `at`: the last pick made at or before it. A pick carries over into later seasons. */
export function mainSportAt(history: readonly MainSportEntry[], at: Date): League | null {
  let out: League | null = null;
  for (const e of sorted(history)) if (e.setAt.getTime() <= at.getTime()) out = e.league;
  return out;
}

export type MainChange = { ok: true; firstPick: boolean } | { ok: false; reason: "same" | "switch_used" };

/**
 * May the player pick `league` now? The first pick ever is free. After that one switch per season is
 * allowed; picking the sport you already have is a no-op. The very first pick does not use up the season's switch.
 */
export function canSetMainSport(history: readonly MainSportEntry[], now: Date, league: League): MainChange {
  const h = sorted(history);
  const current = mainSportAt(h, now);
  if (current === null) return { ok: true, firstPick: true };
  if (current === league) return { ok: false, reason: "same" };
  const season = seasonIdFor(now);
  const switches = h.slice(1).filter((e) => seasonIdFor(e.setAt) === season).length;
  return switches >= MAIN_SPORT_SWITCHES_PER_SEASON ? { ok: false, reason: "switch_used" } : { ok: true, firstPick: false };
}

/** Switches left this season (0 or 1 today). A player with no main yet has a free first pick instead. */
export function switchesLeft(history: readonly MainSportEntry[], now: Date): number {
  const h = sorted(history);
  const season = seasonIdFor(now);
  return Math.max(0, MAIN_SPORT_SWITCHES_PER_SEASON - h.slice(1).filter((e) => seasonIdFor(e.setAt) === season).length);
}

/**
 * Prize eligibility on a sport's season board: `league` must be the player's main at the end of day
 * MAIN_SPORT_ELIGIBLE_BY_DAY of the season and still at the season's end, so nobody switches onto a board
 * they already lead. The cross-sport season board is open to everyone and does not use this.
 */
export function isSportPrizeEligible(history: readonly MainSportEntry[], seasonId: string, league: League): boolean {
  const { end } = seasonBounds(seasonId);
  const day = `${seasonId}-${String(MAIN_SPORT_ELIGIBLE_BY_DAY).padStart(2, "0")}`;
  const byDay = dayBounds(day).end;
  const atDay = mainSportAt(history, new Date(Math.min(byDay.getTime(), end.getTime()) - 1));
  const atEnd = mainSportAt(history, new Date(end.getTime() - 1));
  return atDay === league && atEnd === league;
}

/** 2 when the bet has legs and every one is in the main sport; otherwise 1. */
export function mainSportMultiplier(legLeagues: readonly League[], main: League | null): number {
  if (main === null || legLeagues.length === 0) return 1;
  return legLeagues.every((l) => l === main) ? MAIN_SPORT_XP_MULTIPLIER : 1;
}
