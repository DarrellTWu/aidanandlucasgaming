"use client";

import { useId, useState } from "react";
import { explainPrice } from "@alg/core";
import { formatCoins } from "@/lib/coins";
import { formatOdds } from "@/lib/odds-math";

const PRICES = [-110, 150, -300] as const;
const pct = (p: number) => `${(p * 100).toFixed(1)}%`;

/** Interactive: pick a price and a stake, see what it pays and what chance the price implies. */
export function PriceExplorer({ minStake, maxStake }: { minStake: number; maxStake: number }) {
  const id = useId();
  const [price, setPrice] = useState<number>(-110);
  const [stake, setStake] = useState(Math.min(maxStake, Math.max(minStake, 100)));
  const r = explainPrice(stake, price);
  return (
    <div className="space-y-4" data-testid="price-explorer">
      <div role="group" aria-label="Sample price" className="flex flex-wrap gap-2">
        {PRICES.map((p) => (
          <button key={p} type="button" onClick={() => setPrice(p)} className="pill" aria-pressed={price === p}>
            {formatOdds(p)}
          </button>
        ))}
      </div>
      <div>
        <label htmlFor={`${id}-stake`} className="mb-1 flex items-baseline justify-between text-sm font-extrabold">
          <span>Stake</span>
          <span className="font-display text-lg" data-testid="stake-value">{formatCoins(stake)} coins</span>
        </label>
        <input
          id={`${id}-stake`}
          type="range"
          min={minStake}
          max={maxStake}
          step={minStake}
          value={stake}
          onChange={(e) => setStake(Number(e.target.value))}
          className="h-11 w-full accent-accent"
        />
      </div>
      <dl className="grid grid-cols-3 gap-2 text-center" aria-live="polite">
        <div className="panel bg-yellow p-2 sm:p-3">
          <dt className="text-xs font-extrabold uppercase tracking-wide">You win</dt>
          <dd className="font-display text-xl sm:text-2xl" data-testid="profit">+{formatCoins(r.profit)}</dd>
        </div>
        <div className="panel p-2 sm:p-3">
          <dt className="text-xs font-extrabold uppercase tracking-wide text-muted">You get back</dt>
          <dd className="font-display text-xl sm:text-2xl" data-testid="payout">{formatCoins(r.payout)}</dd>
        </div>
        <div className="panel bg-surface-2 p-2 sm:p-3">
          <dt className="text-xs font-extrabold uppercase tracking-wide text-muted">Implied chance</dt>
          <dd className="font-display text-xl sm:text-2xl" data-testid="implied">{pct(r.impliedProbability)}</dd>
        </div>
      </dl>
      <p className="text-sm font-bold text-muted">
        {price < 0
          ? `A minus number is the favorite. Stake ${formatCoins(-price)} to win 100 (stake plus profit comes back).`
          : `A plus number is the underdog. Stake 100 to win ${formatCoins(price)}.`}{" "}
        The price implies about {pct(r.impliedProbability)}. The book builds in a small cut, so the true chance is a little lower.
      </p>
    </div>
  );
}
