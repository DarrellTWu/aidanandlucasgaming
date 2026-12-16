"use client";

import { useState } from "react";
import type { BetGroupView, BetView } from "@/lib/types";
import { BetCard } from "./bet-card";
import { RoundRobinCard } from "./round-robin-card";

export function BetsTabs({ bets, groups = [] }: { bets: BetView[]; groups?: BetGroupView[] }) {
  const [tab, setTab] = useState<"open" | "settled">("open");
  // Round robin parlays are listed under their parent, not on their own.
  const single = bets.filter((b) => !b.groupId);
  const openBets = single.filter((b) => b.status === "open");
  const settledBets = single.filter((b) => b.status !== "open");
  const openGroups = groups.filter((g) => g.status === "open");
  const settledGroups = groups.filter((g) => g.status === "settled");
  const open = { length: openBets.length + openGroups.length };
  const settled = { length: settledBets.length + settledGroups.length };
  const shownBets = tab === "open" ? openBets : settledBets;
  const shownGroups = tab === "open" ? openGroups : settledGroups;
  const shown = { length: shownBets.length + shownGroups.length };
  const tabs = [
    { id: "open" as const, label: "Open", n: open.length },
    { id: "settled" as const, label: "Settled", n: settled.length },
  ];
  return (
    <div>
      <div role="tablist" aria-label="Bet status" className="mb-4 flex flex-wrap gap-2">
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            type="button"
            id={`tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls="bets-panel"
            onClick={() => setTab(t.id)}
            className="tab"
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
            {shownGroups.map((g) => (
              <RoundRobinCard key={g.id} group={g} />
            ))}
            {shownBets.map((b) => (
              <BetCard key={b.id} bet={b} closable={b.status === "open"} />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
