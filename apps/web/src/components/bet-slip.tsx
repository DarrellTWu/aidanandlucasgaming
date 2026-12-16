"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { placeBetAction } from "@/app/actions";
import { MIN_STAKE, decimalToAmerican, parlayDecimalOdds, potentialPayout } from "@alg/core";
import { formatOdds } from "@/lib/odds-math";
import { SEASON_WALLET, isEligibleIn, useSlip } from "./slip-context";

export function BetSlip({
  onClose,
  signedIn,
  seasonBalance,
}: {
  onClose?: () => void;
  signedIn: boolean;
  seasonBalance: number | null;
}) {
  const router = useRouter();
  const { selections, stake, setStake, remove, clear, wallets, target, setTarget, activeContest, origin, clearOrigin } = useSlip();
  const [message, setMessage] = useState<{ kind: "error" | "ok"; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  const odds = selections.map((s) => ({ americanOdds: s.americanOdds }));
  const isParlay = selections.length >= 2;
  const stakeNum = typeof stake === "number" ? stake : 0;
  const balance = activeContest ? activeContest.balance : seasonBalance;
  const ineligible = selections.filter((s) => !isEligibleIn(activeContest, s));
  const stakeValid = Number.isInteger(stakeNum) && stakeNum >= MIN_STAKE && ineligible.length === 0;
  const payout = stakeValid ? potentialPayout(stakeNum, odds) : null;
  const combinedAmerican = selections.length ? decimalToAmerican(parlayDecimalOdds(odds)) : null;

  function submit() {
    if (!stakeValid) return;
    setMessage(null);
    const betTarget = activeContest?.id ?? null;
    startTransition(async () => {
      const res = await placeBetAction({
        contestId: betTarget,
        tailedFromBetId: !betTarget && origin ? origin.betId : null,
        tailMode: !betTarget && origin ? origin.mode : null,
        stake: stakeNum,
        legs: selections.map((s) => ({
          selectionId: s.selectionId,
          eventId: s.eventId,
          americanOdds: s.americanOdds,
          line: s.line,
        })),
      });
      if (res.ok) {
        clear();
        setStake("");
        setMessage({
          kind: "ok",
          text: betTarget ? "Bet placed in the contest. See it on the contest page." : "Bet placed. Good luck! See it under My Bets.",
        });
        router.refresh();
      } else {
        setMessage({ kind: "error", text: res.error });
        if (res.code === "odds_changed") router.refresh();
        // The pick is no longer tailable (unshared, started, edited): keep the legs as a normal bet.
        if (res.code === "tail_invalid") clearOrigin();
      }
    });
  }

  return (
    <section className="rounded-lg border border-line bg-surface" aria-labelledby="slip-title">
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <h2 id="slip-title" className="text-sm font-semibold">
          Bet slip{" "}
          {selections.length > 0 && (
            <span className="ml-1 rounded bg-surface-2 px-1.5 py-0.5 text-xs text-muted">
              {isParlay ? `Parlay (${selections.length} legs)` : "Single"}
            </span>
          )}
        </h2>
        <div className="flex items-center gap-2">
          {selections.length > 0 && (
            <button type="button" onClick={clear} className="rounded px-2 py-1 text-xs text-muted hover:text-ink">
              Clear all
            </button>
          )}
          {onClose && (
            <button type="button" onClick={onClose} className="rounded px-2 py-1 text-xs text-muted hover:text-ink">
              Close
            </button>
          )}
        </div>
      </div>


      {origin && selections.length > 0 && (
        <p className="border-b border-line bg-accent/10 px-4 py-2 text-xs text-accent" data-testid="slip-origin">
          {origin.mode === "tail" ? "Tailing" : "Fading"} {origin.bettorName}. Priced at the current odds; you pick the stake.
        </p>
      )}

      {signedIn && (
        <div className="border-b border-line px-4 py-3">
          <label htmlFor="slip-wallet" className="mb-1 block text-xs text-muted">
            Betting from
          </label>
          <select
            id="slip-wallet"
            value={target}
            onChange={(e) => {
              setMessage(null);
              setTarget(e.target.value);
            }}
            className="w-full rounded-md border border-line bg-bg px-3 py-2 text-sm"
          >
            <option value={SEASON_WALLET}>Season</option>
            {wallets.map((w) => (
              <option key={w.id} value={w.id}>
                {w.label}
              </option>
            ))}
          </select>
          <p className="mt-1 text-xs text-muted tabular-nums" data-testid="slip-balance">
            {activeContest ? `${activeContest.label} bankroll` : "Season balance"}:{" "}
            {balance === null ? "-" : `${balance.toLocaleString("en-US")} coins`}
          </p>
        </div>
      )}

      {selections.length === 0 ? (
        <div className="px-4 py-6 text-sm">
          <p className="text-muted">Your slip is empty. Tap any odds on the board to add a pick.</p>
          <p role="status" className={`mt-3 ${message?.kind === "error" ? "text-red-400" : "text-accent"}`}>
            {message?.text}
          </p>
        </div>
      ) : (
        <div className="space-y-4 p-4">
          <ul className="space-y-3">
            {selections.map((s) => (
              <li key={s.selectionId} className="flex items-start gap-2 rounded-md bg-surface-2 p-3">
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium">{s.pickLabel}</div>
                  <div className="text-xs text-muted">
                    {s.marketLabel} &middot; {s.matchLabel}
                  </div>
                  {!isEligibleIn(activeContest, s) && (
                    <div className="mt-1 text-xs text-red-400">Not eligible in {activeContest?.label}. Remove it to continue.</div>
                  )}
                </div>
                <div className="text-sm font-medium tabular-nums">{formatOdds(s.americanOdds)}</div>
                <button
                  type="button"
                  onClick={() => remove(s.selectionId)}
                  aria-label={`Remove ${s.pickLabel}`}
                  className="-mr-1 rounded px-1.5 text-muted hover:text-ink"
                >
                  &times;
                </button>
              </li>
            ))}
          </ul>

          <div>
            <label htmlFor="stake" className="mb-1 block text-xs text-muted">
              Stake (coins, minimum {MIN_STAKE})
            </label>
            <input
              id="stake"
              type="number"
              inputMode="numeric"
              min={MIN_STAKE}
              step={1}
              value={stake}
              onChange={(e) => {
                const v = e.target.value;
                setMessage(null);
                setStake(v === "" ? "" : Math.trunc(Number(v)));
              }}
              aria-describedby="stake-help"
              className="w-full rounded-md border border-line bg-bg px-3 py-2 text-sm tabular-nums"
            />
            <p id="stake-help" className="mt-1 text-xs text-muted">
              {stake !== "" && !stakeValid
                ? `Enter a whole number of at least ${MIN_STAKE}.`
                : "Whole coins only."}
            </p>
          </div>

          <dl className="space-y-1 text-sm">
            <div className="flex justify-between">
              <dt className="text-muted">{isParlay ? "Combined odds" : "Odds"}</dt>
              <dd className="tabular-nums">{combinedAmerican !== null ? formatOdds(combinedAmerican) : "-"}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-muted">Potential payout</dt>
              <dd className="tabular-nums">{payout !== null ? `${payout.toLocaleString("en-US")} coins` : "-"}</dd>
            </div>
          </dl>

          <button
            type="button"
            onClick={submit}
            disabled={!stakeValid || pending || !signedIn}
            className="w-full rounded-md bg-accent px-3 py-2.5 text-sm font-semibold text-bg disabled:cursor-not-allowed disabled:opacity-40"
          >
            {pending ? "Placing..." : "Place bet"}
          </button>
          {!signedIn && (
            <p className="text-xs text-muted">
              <Link href="/sign-in" className="text-accent underline">Sign in</Link> or{" "}
              <Link href="/sign-up" className="text-accent underline">create an account</Link> to place this bet.
            </p>
          )}
          <p role="status" className={`text-xs ${message?.kind === "error" ? "text-red-400" : "text-accent"}`}>
            {message?.text}
          </p>
        </div>
      )}
    </section>
  );
}

/** Mobile: persistent summary bar + bottom sheet. Hidden on desktop. */
export function MobileSlipBar({ signedIn, seasonBalance }: { signedIn: boolean; seasonBalance: number | null }) {
  const { selections, mobileOpen, setMobileOpen } = useSlip();
  if (selections.length === 0 && !mobileOpen) return null;
  return (
    <div className="lg:hidden">
      {!mobileOpen && (
        <div className="fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-40 border-t border-line bg-surface p-3 sm:bottom-0">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-haspopup="dialog"
            className="flex w-full items-center justify-between rounded-md bg-accent px-4 py-3 text-sm font-semibold text-bg"
          >
            <span>Bet slip ({selections.length})</span>
            <span>{selections.length >= 2 ? "Parlay" : "Single"}</span>
          </button>
        </div>
      )}
      {mobileOpen && (
        <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Bet slip">
          <button
            type="button"
            aria-label="Close bet slip"
            className="absolute inset-0 bg-black/60"
            onClick={() => setMobileOpen(false)}
          />
          <div className="absolute inset-x-0 bottom-0 max-h-[85vh] overflow-y-auto rounded-t-xl bg-bg p-2">
            <BetSlip signedIn={signedIn} seasonBalance={seasonBalance} onClose={() => setMobileOpen(false)} />
          </div>
        </div>
      )}
    </div>
  );
}
