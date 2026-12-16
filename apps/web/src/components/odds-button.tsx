"use client";

import { formatOdds } from "@/lib/odds-math";
import { isEligibleIn, useSlip, type SlipSelection } from "./slip-context";

export function OddsButton({
  selection,
  topLabel,
  className = "",
}: {
  selection: SlipSelection;
  /** Line text shown beside the odds, e.g. "-3.5", "O 224.5" (omitted for moneyline) */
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
      className={`flex min-h-11 w-full items-center justify-center gap-1 whitespace-nowrap text-xs sm:gap-2 sm:text-sm rounded-md border px-1 py-1.5 tabular-nums sm:px-2 transition-colors ${
        !eligible
          ? "cursor-not-allowed border-line bg-surface-2 text-muted opacity-40"
          : selected
          ? "border-accent bg-accent/15 text-accent"
          : "border-line bg-surface-2 text-ink hover:border-muted"
      } ${className}`}
    >
      {topLabel ? <span className="text-muted">{topLabel}</span> : null}
      <span className="font-medium">{formatOdds(selection.americanOdds)}</span>
    </button>
  );
}
