"use client";

import { useId, useState } from "react";
import { propName, propPickLabel, propUnit, type Market } from "@alg/core";
import { OddsButton } from "./odds-button";
import type { SlipSelection } from "./slip-context";

/** "Props" expander for a game row. Rows render only once opened. */
export function PlayerProps({
  matchLabel,
  markets,
  league,
  startsAtMs,
}: {
  matchLabel: string;
  markets: Market[];
  league: "NFL" | "NBA";
  startsAtMs: number;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const props = markets.filter((m) => m.type === "player_prop" && m.propType && m.playerName);
  if (props.length === 0) return null;

  return (
    <div className="flex flex-col gap-2.5">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((o) => !o)}
        className={`flex min-h-12 w-full items-center justify-between rounded-row border-3 border-line px-3.5 font-display text-[15px] font-bold text-ink ${open ? "bg-yellow" : "bg-surface-2"}`}
      >
        <span>Player props &middot; {props.length} available</span>
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
          <path d={open ? "M5 12l5-5 5 5" : "M5 8l5 5 5-5"} />
        </svg>
      </button>
      <div id={panelId} hidden={!open}>
        {open && (
          <ul className="flex flex-col gap-3">
            {props.map((m) => {
              const over = m.selections.find((s) => s.side === "over");
              const under = m.selections.find((s) => s.side === "under");
              const line = over?.line ?? under?.line ?? null;
              const toSlip = (s: NonNullable<typeof over>): SlipSelection => ({
                selectionId: s.id,
                eventId: m.eventId,
                matchLabel,
                marketLabel: propName(m.propType!),
                pickLabel: propPickLabel({ playerName: m.playerName!, propType: m.propType!, side: s.side, line: s.line }),
                americanOdds: s.americanOdds,
                line: s.line,
                league,
                startsAtMs,
              });
              return (
                <li key={m.id} className="flex flex-wrap items-center gap-2.5">
                  <div className="min-w-0 flex-[1_1_130px]">
                    <div className="font-display text-[15px] font-semibold leading-tight">{m.playerName}</div>
                    <div className="text-xs font-bold text-muted">
                      {propName(m.propType!)} {line} {propUnit(m.propType!)}
                    </div>
                  </div>
                  <div className="grid flex-[1_1_170px] grid-cols-2 gap-2">
                    {over && line !== null ? <OddsButton selection={toSlip(over)} label="Over" /> : <div />}
                    {under && line !== null ? <OddsButton selection={toSlip(under)} label="Under" /> : <div />}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
