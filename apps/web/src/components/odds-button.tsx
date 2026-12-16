"use client";

import { formatOdds } from "@/lib/odds-math";
import { isEligibleIn, useSlip, type SlipSelection } from "./slip-context";

/** Arcade odds button: default (white, raised), selected (yellow, pressed), locked (dashed lavender). */
export function OddsButton({
  selection,
  label,
  topLabel,
  className = "",
}: {
  selection: SlipSelection;
  /** Small caption above the numbers, e.g. a team code or "Over" */
  label?: string;
  /** Line shown beside the odds, e.g. "-3.5", "221.5" (omitted for moneyline) */
  topLabel?: string;
  className?: string;
}) {
  const { isSelected, toggle, activeContest } = useSlip();
  const selected = isSelected(selection.selectionId);
  const eligible = isEligibleIn(activeContest, selection);
  return (
    <button
      type="button"
      aria-pressed={selected}
      disabled={!eligible}
      aria-label={`${selection.matchLabel}: ${selection.marketLabel} ${selection.pickLabel} at ${formatOdds(selection.americanOdds)}`}
      onClick={() => toggle(selection)}
      className={`odds ${className}`}
    >
      {label ? <span className="font-sans text-[11px] font-extrabold leading-none">{label}</span> : null}
      <span className="tabular-nums">
        {topLabel ? <>{topLabel} </> : null}
        {formatOdds(selection.americanOdds)}
      </span>
    </button>
  );
}
