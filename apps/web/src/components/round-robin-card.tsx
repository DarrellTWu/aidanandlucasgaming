"use client";

import { useId, useState } from "react";
import type { BetGroupView } from "@/lib/types";
import { signedCoins } from "@/lib/bet-status";
import { BetCard } from "./bet-card";

const fmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });
const coins = (n: number) => n.toLocaleString("en-US");

/** A round robin: one summary row over its child parlays (each an ordinary bet that settles on its own). */
export function RoundRobinCard({ group }: { group: BetGroupView }) {
  const [expanded, setExpanded] = useState(false);
  const panelId = useId();
  const n = group.children.length;
  const settled = group.status === "settled";
  const net = group.totalPayout - group.totalStake;
  return (
    <li className="card !rounded-panel p-4" data-testid="round-robin-card">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="font-display text-base font-semibold">
          Round robin &middot; {group.selectionCount} picks, by {group.legsPerParlay}s
        </div>
        <span className="badge !text-xs">{settled ? "Settled" : `${group.openCount} of ${n} open`}</span>
      </div>
      <div className="mt-0.5 text-xs text-muted">Placed {fmt.format(group.placedAt)} ET</div>
      <dl className="mt-3 flex justify-between border-t-2 border-line pt-3 text-sm">
        <div>
          <dt className="text-xs text-muted">
            {n} parlays &times; {coins(group.stakePerBet)}
          </dt>
          <dd className="tabular-nums">{coins(group.totalStake)} coins staked</dd>
        </div>
        <div className="text-right">
          <dt className="text-xs text-muted">{settled ? "Returned" : "Returned so far"}</dt>
          <dd className="tabular-nums">
            {coins(group.totalPayout)} coins{settled ? ` (${signedCoins(net)})` : ""}
          </dd>
        </div>
      </dl>
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={() => setExpanded((v) => !v)}
        className="btn btn-secondary btn-sm mt-3"
      >
        {expanded ? "Hide parlays" : `Show ${n} parlays`}
      </button>
      {expanded && (
        <ul id={panelId} className="mt-3 space-y-3">
          {group.children.map((b) => (
            <BetCard key={b.id} bet={b} closable />
          ))}
        </ul>
      )}
    </li>
  );
}
