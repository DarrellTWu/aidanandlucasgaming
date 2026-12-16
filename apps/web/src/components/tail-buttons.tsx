"use client";

import { useState, useTransition } from "react";
import { prepareTailAction } from "@/app/social-actions";
import { useSlip } from "./slip-context";

/** Tail (copy the picks) or fade (take the other side), loaded onto your slip at the current prices. */
export function TailButtons({ betId, bettorName }: { betId: string; bettorName: string }) {
  const { loadTail, setMobileOpen } = useSlip();
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  function go(mode: "tail" | "fade") {
    setMessage(null);
    startTransition(async () => {
      const res = await prepareTailAction({ betId, mode });
      if (!res.ok) {
        setMessage({ kind: "error", text: res.message });
        return;
      }
      loadTail(
        res.legs.map((l) => ({
          selectionId: l.selectionId,
          eventId: l.eventId,
          matchLabel: l.matchLabel,
          marketLabel: l.marketLabel,
          pickLabel: l.pickLabel,
          americanOdds: l.americanOdds,
          line: l.line,
          league: l.league,
          startsAtMs: l.startsAtMs,
        })),
        { betId, mode, bettorName },
      );
      setMobileOpen(true);
      setMessage({ kind: "ok", text: `${mode === "tail" ? "Tailing" : "Fading"} ${bettorName}: picks added to your slip at current prices.` });
    });
  }

  const btn = "rounded-md border border-line bg-surface-2 px-3 py-1.5 text-xs font-medium hover:border-accent hover:text-accent disabled:opacity-50";
  return (
    <div className="mt-3 border-t border-line pt-3">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => go("tail")} disabled={pending} className={btn}>
          Tail
        </button>
        <button type="button" onClick={() => go("fade")} disabled={pending} className={btn}>
          Fade
        </button>
        <span className="text-xs text-muted">Copy these picks, or bet the other side. You set the stake.</span>
      </div>
      {message && (
        <p role="status" className={`mt-2 text-xs ${message.kind === "error" ? "text-red-400" : "text-accent"}`}>
          {message.text}
        </p>
      )}
    </div>
  );
}
