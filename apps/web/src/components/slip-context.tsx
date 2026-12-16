"use client";

import { isEventEligible } from "@alg/core";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { SlipWalletOption } from "@/lib/types";

export interface SlipSelection {
  selectionId: string;
  eventId: string;
  matchLabel: string; // "Away @ Home"
  marketLabel: string; // "Spread"
  pickLabel: string; // "Summit Peaks -3.5"
  americanOdds: number;
  line: number | null;
  /** Used to mark games that are not eligible in a contest; absent on older saved slips (server still checks). */
  league?: "NFL" | "NBA";
  startsAtMs?: number;
}

export const SEASON_WALLET = "season";

/**
 * auto = single (1 pick) or parlay (2+ picks, one per game). The others are the advanced bet types of
 * ADR 0008: same-game parlay (several picks from ONE game), teaser, round robin.
 */
export type SlipMode = "auto" | "sgp" | "teaser" | "round_robin";
const MODES: readonly SlipMode[] = ["auto", "sgp", "teaser", "round_robin"];

/** Keeps only the latest pick per game (selections are in the order they were added). */
function latestPerGame(list: SlipSelection[]): SlipSelection[] {
  const lastIdx = new Map<string, number>();
  list.forEach((s, i) => lastIdx.set(s.eventId, i));
  return list.filter((s, i) => lastIdx.get(s.eventId) === i);
}

/** Set while the slip holds a tail / fade of another player's bet. Any edit to the picks clears it. */
export interface SlipOrigin {
  betId: string;
  mode: "tail" | "fade";
  bettorName: string;
}

/** Whether a pick's game can be bet in the contest wallet (always true when no contest is selected). */
export function isEligibleIn(contest: SlipWalletOption | null, g: { league?: "NFL" | "NBA"; startsAtMs?: number }): boolean {
  if (!contest || !g.league || g.startsAtMs === undefined) return true;
  return isEventEligible(
    { startsAt: new Date(contest.startsAtMs), endsAt: new Date(contest.endsAtMs), leagues: contest.leagues },
    { league: g.league, startsAt: new Date(g.startsAtMs) },
  );
}

interface SlipState {
  /** Wallets other than the season wallet this player can bet from right now */
  wallets: SlipWalletOption[];
  /** "season" or a contest id (always one of the available wallets) */
  target: string;
  setTarget: (id: string) => void;
  /** The selected contest wallet, or null for the season wallet */
  activeContest: SlipWalletOption | null;
  selections: SlipSelection[];
  /** Tail / fade attribution for the current picks (server re-verifies on placement) */
  origin: SlipOrigin | null;
  /** Replace the slip with a tail / fade, already priced at the current markets */
  loadTail: (selections: SlipSelection[], origin: SlipOrigin) => void;
  clearOrigin: () => void;
  stake: number | "";
  mode: SlipMode;
  /** Switching modes can drop picks; the slip says so plainly here until the next change */
  notice: string | null;
  setMode: (m: SlipMode) => void;
  clearNotice: () => void;
  isSelected: (selectionId: string) => boolean;
  /**
   * Toggle: removes if present; otherwise adds. Outside same-game mode a new pick replaces any pick from the
   * same game; in same-game mode several picks from one game stack, and a pick from another game starts over.
   */
  toggle: (s: SlipSelection) => void;
  remove: (selectionId: string) => void;
  clear: () => void;
  setStake: (v: number | "") => void;
  mobileOpen: boolean;
  setMobileOpen: (v: boolean) => void;
}

const KEY = "alg.slip.v1";
const Ctx = createContext<SlipState | null>(null);

export function SlipProvider({ children, wallets = [] }: { children: React.ReactNode; wallets?: SlipWalletOption[] }) {
  const [rawTarget, setRawTarget] = useState<string>(SEASON_WALLET);
  const [origin, setOrigin] = useState<SlipOrigin | null>(null);
  const [selections, setSelections] = useState<SlipSelection[]>([]);
  const [stake, setStake] = useState<number | "">("");
  const [mode, setModeState] = useState<SlipMode>("auto");
  const [notice, setNotice] = useState<string | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [hydrated, setHydrated] = useState(false);

  // Load after mount so server and first client render match.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { selections?: SlipSelection[]; stake?: number | ""; target?: string; origin?: SlipOrigin | null; mode?: SlipMode };
        // eslint-disable-next-line react-hooks/set-state-in-effect
        if (typeof parsed.target === "string") setRawTarget(parsed.target);
        if (parsed.origin && typeof parsed.origin.betId === "string") setOrigin(parsed.origin);
        if (Array.isArray(parsed.selections)) setSelections(parsed.selections);
        if (parsed.mode && MODES.includes(parsed.mode)) setModeState(parsed.mode);
        if (typeof parsed.stake === "number" || parsed.stake === "") setStake(parsed.stake);
      }
    } catch {
      /* ignore corrupt storage */
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(KEY, JSON.stringify({ selections, stake, target: rawTarget, origin, mode }));
    } catch {
      /* storage unavailable */
    }
  }, [selections, stake, rawTarget, origin, mode, hydrated]);

  const toggle = useCallback(
    (s: SlipSelection) => {
    setOrigin(null);
    setNotice(null);
    setSelections((prev) => {
      const existing = prev.find((p) => p.selectionId === s.selectionId);
      if (existing) {
        // Re-tapping a pick whose price moved takes the new price instead of removing it.
        if (existing.americanOdds !== s.americanOdds || existing.line !== s.line) {
          return prev.map((p) => (p.selectionId === s.selectionId ? s : p));
        }
        return prev.filter((p) => p.selectionId !== s.selectionId);
      }
      if (mode === "sgp") {
        if (prev.some((p) => p.eventId !== s.eventId)) {
          setNotice("Same-game parlays use one game, so your slip started over with this game.");
          return [s];
        }
        return [...prev, s];
      }
      return [...prev.filter((p) => p.eventId !== s.eventId), s];
    });
    },
    [mode],
  );
  const setMode = useCallback(
    (next: SlipMode) => {
      setOrigin(null);
      if (next === mode) return;
      setModeState(next);
      if (next === "sgp") {
        // Same-game keeps one game: the one you picked from last.
        const last = selections[selections.length - 1];
        const kept = last ? selections.filter((p) => p.eventId === last.eventId) : [];
        const dropped = selections.length - kept.length;
        setSelections(kept);
        setNotice(dropped > 0 ? `Same-game parlays use one game: kept your picks from ${last!.matchLabel} and removed ${dropped}.` : null);
      } else if (mode === "sgp") {
        // Back to a normal slip: one pick per game, the latest one wins.
        const kept = latestPerGame(selections);
        const dropped = selections.length - kept.length;
        setSelections(kept);
        setNotice(dropped > 0 ? `Switched off same-game: only one pick per game fits here, so we kept your latest pick from each game and removed ${dropped}.` : null);
      } else {
        setNotice(null);
      }
    },
    [mode, selections],
  );
  const clearNotice = useCallback(() => setNotice(null), []);
  const remove = useCallback((id: string) => {
    setOrigin(null);
    setNotice(null);
    setSelections((p) => p.filter((x) => x.selectionId !== id));
  }, []);
  const clear = useCallback(() => {
    setOrigin(null);
    setNotice(null);
    setSelections([]);
  }, []);
  const loadTail = useCallback((next: SlipSelection[], o: SlipOrigin) => {
    setRawTarget(SEASON_WALLET); // tails are season bets
    setModeState("auto");
    setNotice(null);
    setSelections(next);
    setOrigin(o);
  }, []);
  const clearOrigin = useCallback(() => setOrigin(null), []);
  const setTarget = useCallback((id: string) => {
    setRawTarget(id);
    if (id !== SEASON_WALLET) setOrigin(null);
  }, []);

  // A saved contest that is no longer open (or that the user left) falls back to the season wallet.
  const activeContest = wallets.find((w) => w.id === rawTarget) ?? null;
  const target = activeContest ? activeContest.id : SEASON_WALLET;

  const value = useMemo<SlipState>(
    () => ({
      wallets,
      target,
      setTarget,
      activeContest,
      selections,
      origin,
      loadTail,
      clearOrigin,
      stake,
      mode,
      notice,
      setMode,
      clearNotice,
      isSelected: (id) => selections.some((s) => s.selectionId === id),
      toggle,
      remove,
      clear,
      setStake,
      mobileOpen,
      setMobileOpen,
    }),
    [wallets, target, setTarget, activeContest, selections, origin, loadTail, clearOrigin, stake, mode, notice, setMode, clearNotice, toggle, remove, clear, mobileOpen],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSlip(): SlipState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useSlip must be used inside SlipProvider");
  return v;
}
