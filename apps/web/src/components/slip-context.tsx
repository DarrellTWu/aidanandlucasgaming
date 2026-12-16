"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

export interface SlipSelection {
  selectionId: string;
  eventId: string;
  matchLabel: string; // "Away @ Home"
  marketLabel: string; // "Spread"
  pickLabel: string; // "Summit Peaks -3.5"
  americanOdds: number;
  line: number | null;
}

interface SlipState {
  selections: SlipSelection[];
  stake: number | "";
  isSelected: (selectionId: string) => boolean;
  /** Toggle: removes if present; otherwise adds, replacing any selection from the same event. */
  toggle: (s: SlipSelection) => void;
  remove: (selectionId: string) => void;
  clear: () => void;
  setStake: (v: number | "") => void;
  mobileOpen: boolean;
  setMobileOpen: (v: boolean) => void;
}

const KEY = "alg.slip.v1";
const Ctx = createContext<SlipState | null>(null);

export function SlipProvider({ children }: { children: React.ReactNode }) {
  const [selections, setSelections] = useState<SlipSelection[]>([]);
  const [stake, setStake] = useState<number | "">("");
  const [mobileOpen, setMobileOpen] = useState(false);
  const [hydrated, setHydrated] = useState(false);

  // Load after mount so server and first client render match.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { selections?: SlipSelection[]; stake?: number | "" };
        // eslint-disable-next-line react-hooks/set-state-in-effect
        if (Array.isArray(parsed.selections)) setSelections(parsed.selections);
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
      localStorage.setItem(KEY, JSON.stringify({ selections, stake }));
    } catch {
      /* storage unavailable */
    }
  }, [selections, stake, hydrated]);

  const toggle = useCallback((s: SlipSelection) => {
    setSelections((prev) => {
      const existing = prev.find((p) => p.selectionId === s.selectionId);
      if (existing) {
        // Re-tapping a pick whose price moved takes the new price instead of removing it.
        if (existing.americanOdds !== s.americanOdds || existing.line !== s.line) {
          return prev.map((p) => (p.selectionId === s.selectionId ? s : p));
        }
        return prev.filter((p) => p.selectionId !== s.selectionId);
      }
      return [...prev.filter((p) => p.eventId !== s.eventId), s];
    });
  }, []);
  const remove = useCallback((id: string) => setSelections((p) => p.filter((x) => x.selectionId !== id)), []);
  const clear = useCallback(() => setSelections([]), []);

  const value = useMemo<SlipState>(
    () => ({
      selections,
      stake,
      isSelected: (id) => selections.some((s) => s.selectionId === id),
      toggle,
      remove,
      clear,
      setStake,
      mobileOpen,
      setMobileOpen,
    }),
    [selections, stake, toggle, remove, clear, mobileOpen],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSlip(): SlipState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useSlip must be used inside SlipProvider");
  return v;
}
