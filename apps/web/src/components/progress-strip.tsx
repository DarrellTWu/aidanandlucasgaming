"use client";

import { useId, useState, type ReactNode } from "react";

/**
 * Mobile: the quest and Today cards collapse into one compact "Your progress" strip that expands on tap, so the games
 * sit within the first screen or two. From `sm` up the cards always show (the toggle is hidden), so the content is
 * rendered once and server and client markup match.
 */
export function ProgressStrip({ summary, children }: { summary: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <section aria-label="Your progress" data-testid="progress-strip" className="space-y-3">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
        className="card flex min-h-12 w-full items-center gap-2 px-3 py-2 text-left sm:hidden"
      >
        <span className="font-display text-base font-bold">Your progress</span>
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 text-xs font-extrabold">{summary}</span>
        <span aria-hidden="true" className={`text-lg font-extrabold transition-transform ${open ? "rotate-180" : ""}`}>&#9662;</span>
      </button>
      <div id={id} className={`space-y-3 ${open ? "" : "max-sm:hidden"}`}>
        {children}
      </div>
    </section>
  );
}
