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
    <div className="mt-3 border-t border-line pt-2">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((o) => !o)}
        className="flex min-h-11 w-full items-center justify-between rounded text-sm text-muted hover:text-ink sm:min-h-0 sm:py-1"
      >
        <span>Props ({props.length})</span>
        <span aria-hidden="true">{open ? "−" : "+"}</span>
      </button>
      <div id={panelId} hidden={!open}>
        {open && (
          <ul className="mt-2 space-y-2">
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
                <li key={m.id} className="grid grid-cols-[minmax(0,1fr)_repeat(2,minmax(0,4.6rem))] items-center gap-x-2 sm:grid-cols-[minmax(0,1fr)_repeat(2,minmax(0,7.5rem))]">
                  <div className="min-w-0">
                    <div className="text-sm font-medium leading-tight">{m.playerName}</div>
                    <div className="text-xs text-muted">
                      {line} {propUnit(m.propType!)}
                    </div>
                  </div>
                  {over && line !== null ? <OddsButton selection={toSlip(over)} topLabel={`O ${line}`} /> : <div />}
                  {under && line !== null ? <OddsButton selection={toSlip(under)} topLabel={`U ${line}`} /> : <div />}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
