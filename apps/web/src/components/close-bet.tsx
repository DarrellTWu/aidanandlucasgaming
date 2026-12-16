"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { closeBetAction, quoteCloseBetAction } from "@/app/bet-actions-v2";
import { signedCoins } from "@/lib/bet-status";

type Sheet =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "confirm"; value: number; changed: boolean }
  | { kind: "unavailable"; message: string }
  | { kind: "closed"; payout: number; profit: number };

const coins = (n: number) => n.toLocaleString("en-US");

/**
 * "Close bet": settle an open single or parlay early at its current value. The value is quoted on demand
 * (when the player asks), shown in a confirm sheet, and re-checked on the server when confirming.
 */
export function CloseBet({ betId, stake }: { betId: string; stake: number }) {
  const router = useRouter();
  const headingId = useId();
  const [sheet, setSheet] = useState<Sheet>({ kind: "idle" });
  const [pending, startTransition] = useTransition();

  function open() {
    setSheet({ kind: "loading" });
    startTransition(async () => {
      const q = await quoteCloseBetAction(betId);
      if (q.ok) setSheet({ kind: "confirm", value: q.value, changed: false });
      else setSheet({ kind: "unavailable", message: q.ok === false && "message" in q ? q.message : q.error });
    });
  }

  function confirm(value: number) {
    startTransition(async () => {
      const res = await closeBetAction({ betId, expectedValue: value });
      if (res.ok) {
        setSheet({ kind: "closed", payout: res.payout, profit: res.profit });
        router.refresh();
      } else if (res.code === "value_changed" && typeof res.value === "number") {
        setSheet({ kind: "confirm", value: res.value, changed: true });
      } else {
        setSheet({ kind: "unavailable", message: res.error });
      }
    });
  }

  if (sheet.kind === "idle")
    return (
      <div className="mt-3">
        <button type="button" onClick={open} className="btn btn-secondary btn-sm" data-testid="close-bet-open">
          Close bet
        </button>
      </div>
    );

  return (
    <div className="mt-3 rounded-row border-3 border-line bg-surface-2 p-3" role="group" aria-labelledby={headingId} data-testid="close-bet-sheet">
      {sheet.kind === "loading" && (
        <p id={headingId} role="status" className="text-sm font-bold">
          Checking the current value...
        </p>
      )}
      {sheet.kind === "confirm" && (
        <>
          <p id={headingId} className="font-display text-base font-semibold">
            Close now for {coins(sheet.value)} coins?
          </p>
          <p className="mt-0.5 text-xs font-bold text-muted">
            Value may change. You staked {coins(stake)}, so this settles at {signedCoins(sheet.value - stake)}.
          </p>
          {sheet.changed && (
            <p role="status" className="mt-2 text-sm font-bold" data-testid="close-bet-changed">
              The value changed to {coins(sheet.value)} coins. Review it, then confirm.
            </p>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" disabled={pending} onClick={() => confirm(sheet.value)} className="btn btn-secondary btn-sm" data-testid="close-bet-confirm">
              {pending ? "Closing..." : `Close bet for ${coins(sheet.value)} coins`}
            </button>
            <button type="button" disabled={pending} onClick={() => setSheet({ kind: "idle" })} className="btn btn-ghost btn-sm underline">
              Keep bet
            </button>
          </div>
        </>
      )}
      {sheet.kind === "unavailable" && (
        <>
          <p id={headingId} role="status" className="text-sm font-bold">
            {sheet.message}
          </p>
          <button type="button" onClick={() => setSheet({ kind: "idle" })} className="btn btn-ghost btn-sm mt-1 underline">
            Okay
          </button>
        </>
      )}
      {sheet.kind === "closed" && (
        <p id={headingId} role="status" className="text-sm font-bold">
          Closed for {coins(sheet.payout)} coins ({signedCoins(sheet.profit)}).
        </p>
      )}
    </div>
  );
}
