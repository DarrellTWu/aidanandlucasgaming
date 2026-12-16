"use client";

import { useState } from "react";
import type { BetView } from "@/lib/types";
import { BetCard } from "./bet-card";

export function BetsTabs({ bets }: { bets: BetView[] }) {
  const [tab, setTab] = useState<"open" | "settled">("open");
  const open = bets.filter((b) => b.status === "open");
  const settled = bets.filter((b) => b.status !== "open");
  const shown = tab === "open" ? open : settled;
  const tabs = [
    { id: "open" as const, label: "Open", n: open.length },
    { id: "settled" as const, label: "Settled", n: settled.length },
  ];
  return (
    <div>
      <div role="tablist" aria-label="Bet status" className="mb-4 flex gap-1 border-b border-line">
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            type="button"
            id={`tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls="bets-panel"
            onClick={() => setTab(t.id)}
            className={`-mb-px border-b-2 px-4 py-2 text-sm ${
              tab === t.id ? "border-accent text-ink" : "border-transparent text-muted hover:text-ink"
            }`}
          >
            {t.label} ({t.n})
          </button>
        ))}
      </div>
      <div role="tabpanel" id="bets-panel" aria-labelledby={`tab-${tab}`}>
        {shown.length === 0 ? (
          <p className="text-sm text-muted">No {tab} bets yet.</p>
        ) : (
          <ul className="space-y-3">
            {shown.map((b) => (
              <BetCard key={b.id} bet={b} />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
