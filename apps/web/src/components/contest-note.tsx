"use client";

import { isEligibleIn, useSlip } from "./slip-context";

/** Inline note on a game that cannot be bet in the contest currently selected in the bet slip. */
export function ContestNote({ league, startsAtMs }: { league: "NFL" | "NBA"; startsAtMs: number }) {
  const { activeContest } = useSlip();
  if (!activeContest || isEligibleIn(activeContest, { league, startsAtMs })) return null;
  return <span className="ml-2 text-muted">Not in {activeContest.label}</span>;
}
