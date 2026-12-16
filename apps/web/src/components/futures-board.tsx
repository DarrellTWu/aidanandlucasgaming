"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { MIN_STAKE, futuresPayout } from "@alg/core";
import { placeFutureAction } from "@/app/bet-actions-v2";
import { formatOdds } from "@/lib/odds-math";
import type { FuturesMarketView, FuturesSelectionView } from "@/lib/types";

const dateFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/New_York" });
const coins = (n: number) => n.toLocaleString("en-US");

/** Futures: "most wins this month" markets. Single bets only, from the season wallet. */
export function FuturesBoard({ markets, signedIn }: { markets: FuturesMarketView[]; signedIn: boolean }) {
  if (markets.length === 0) return <p className="text-sm font-bold text-muted">No futures markets are open right now. Check back soon.</p>;
  return (
    <div className="space-y-8">
      {markets.map((m) => (
        <FuturesMarket key={m.id} market={m} signedIn={signedIn} />
      ))}
    </div>
  );
}

function FuturesMarket({ market, signedIn }: { market: FuturesMarketView; signedIn: boolean }) {
  const router = useRouter();
  const uid = useId();
  const [picked, setPicked] = useState<FuturesSelectionView | null>(null);
  const [stake, setStake] = useState<number | "">("");
  const [message, setMessage] = useState<{ kind: "error" | "ok" | "info"; text: string } | null>(null);
  const [pending, startTransition] = useTransition();
  const stakeNum = typeof stake === "number" ? stake : 0;
  const stakeValid = Number.isInteger(stakeNum) && stakeNum >= MIN_STAKE;
  const payout = picked && stakeValid ? futuresPayout(stakeNum, picked.americanOdds) : null;

  function place() {
    if (!picked || !stakeValid) return;
    setMessage(null);
    startTransition(async () => {
      const res = await placeFutureAction({ selectionId: picked.id, americanOdds: picked.americanOdds, stake: stakeNum });
      if (res.ok) {
        setPicked(null);
        setStake("");
        setMessage({ kind: "ok", text: "Futures bet placed. See it under My Bets." });
        router.refresh();
      } else if (res.code === "odds_changed" && typeof res.currentOdds === "number") {
        setPicked({ ...picked, americanOdds: res.currentOdds });
        setMessage({ kind: "info", text: `The price moved from ${formatOdds(picked.americanOdds)} to ${formatOdds(res.currentOdds)}. Confirm to bet at the new price.` });
        router.refresh();
      } else {
        setMessage({ kind: "error", text: res.error });
      }
    });
  }

  return (
    <section aria-labelledby={`${uid}-h`} className="card p-4" data-testid="futures-market">
      <div className="flex flex-wrap items-center gap-2">
        <span className="chip">{market.league}</span>
        <h2 id={`${uid}-h`} className="text-xl">{market.title}</h2>
      </div>
      <p className="mt-1 text-sm font-bold text-muted" data-testid="futures-closes">
        Betting closes {dateFmt.format(market.closesAt)} ET &middot; settles after {dateFmt.format(new Date(market.endsAt.getTime() - 1))} &middot; single bets only
      </p>
      <ul className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-2.5">
        {market.selections.map((s) => (
          <li key={s.id}>
            <button
              type="button"
              className="odds"
              aria-pressed={picked?.id === s.id}
              aria-label={`${market.league} ${market.title}: ${s.team} at ${formatOdds(s.americanOdds)}`}
              onClick={() => {
                setMessage(null);
                setPicked((cur) => (cur?.id === s.id ? null : s));
              }}
            >
              <span className="font-sans text-[12px] font-extrabold leading-tight">{s.team}</span>
              <span className="tabular-nums">{formatOdds(s.americanOdds)}</span>
            </button>
          </li>
        ))}
      </ul>
      {picked && (
        <div className="mt-4 rounded-row border-3 border-line bg-surface-2 p-3" data-testid="futures-panel">
          <p className="font-display text-base font-semibold">
            {picked.team} <span className="tabular-nums">{formatOdds(picked.americanOdds)}</span>
          </p>
          <p className="text-xs font-bold text-muted">Most wins this month. Season wallet. A single bet, not part of a parlay.</p>
          <div className="mt-2.5 flex items-center gap-2.5">
            <label htmlFor={`${uid}-stake`} className="text-sm font-bold">Stake</label>
            <input
              id={`${uid}-stake`}
              type="number"
              inputMode="numeric"
              min={MIN_STAKE}
              step={1}
              value={stake}
              onChange={(e) => setStake(e.target.value === "" ? "" : Math.trunc(Number(e.target.value)))}
              className="field min-w-0 flex-1 font-display text-lg tabular-nums"
            />
            <span className="text-[13px] font-bold">coins</span>
          </div>
          {payout !== null && <p className="mt-1.5 text-xs font-bold tabular-nums">Pays {coins(payout)} coins back if it wins.</p>}
          <div className="mt-2.5 flex flex-wrap gap-2">
            <button type="button" onClick={place} disabled={!stakeValid || pending || !signedIn} className="btn btn-primary btn-sm" data-testid="futures-place">
              {pending ? "Placing..." : `Place futures bet at ${formatOdds(picked.americanOdds)}`}
            </button>
            <button type="button" onClick={() => setPicked(null)} className="btn btn-ghost btn-sm underline">
              Cancel
            </button>
          </div>
          {!signedIn && <p className="mt-1.5 text-xs font-bold">Sign in to place bets.</p>}
        </div>
      )}
      {message && (
        <p role={message.kind === "error" ? "alert" : "status"} className={`mt-3 rounded-chip border-3 border-line bg-surface px-3 py-2 text-sm font-bold ${message.kind === "error" ? "text-danger" : ""}`} data-testid="futures-message">
          {message.text}
        </p>
      )}
    </section>
  );
}
