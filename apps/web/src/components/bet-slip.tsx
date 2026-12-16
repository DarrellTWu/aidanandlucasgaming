"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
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
  const uid = useId();
  const walletId = `${uid}-wallet`;
  const stakeId = `${uid}-stake`;
  const stakeHelpId = `${uid}-stake-help`;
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
  const combinedDecimal = selections.length ? parlayDecimalOdds(odds) : null;
  const combinedAmerican = combinedDecimal !== null ? decimalToAmerican(combinedDecimal) : null;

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

  const statusText = message ? (
    <p role="status" className={`rounded-chip border-3 border-line px-3 py-2 text-sm font-bold ${message.kind === "error" ? "bg-surface text-danger" : "bg-surface text-ink"}`}>
      {message.text}
    </p>
  ) : (
    <p role="status" className="sr-only" />
  );

  return (
    <section
      className="on-purple flex flex-col gap-3 rounded-card border-3 border-line bg-purple p-4 text-white shadow-card"
      aria-labelledby="slip-title"
    >
      <div className="flex items-center gap-2.5">
        <h2 id="slip-title" className="text-2xl text-white">Bet slip</h2>
        {selections.length > 0 && (
          <span className="badge">{selections.length} {selections.length === 1 ? "leg" : "legs"}</span>
        )}
        <div className="ml-auto flex items-center gap-1">
          {selections.length > 0 && (
            <button type="button" onClick={clear} className="inline-flex min-h-11 items-center rounded-chip px-2 text-sm font-bold text-white underline underline-offset-2">
              Clear all
            </button>
          )}
          {onClose && (
            <button type="button" onClick={onClose} className="inline-flex min-h-11 items-center rounded-chip px-2 text-sm font-bold text-white underline underline-offset-2">
              Close
            </button>
          )}
        </div>
      </div>

      {origin && selections.length > 0 && (
        <p className="rounded-row border-3 border-line bg-surface-2 px-3 py-2 text-sm font-bold text-ink" data-testid="slip-origin">
          {origin.mode === "tail" ? "Tailing" : "Fading"} {origin.bettorName}. Priced at the current odds; you pick the stake.
        </p>
      )}

      {signedIn && (
        <div className="flex flex-col gap-1.5 rounded-row border-3 border-line bg-bg px-3 py-2.5 text-ink">
          <label htmlFor={walletId} className="text-xs font-extrabold text-muted">
            Betting from:
          </label>
          <select
            id={walletId}
            value={target}
            onChange={(e) => {
              setMessage(null);
              setTarget(e.target.value);
            }}
            className="field w-full font-display text-base"
          >
            <option value={SEASON_WALLET}>Season</option>
            {wallets.map((w) => (
              <option key={w.id} value={w.id}>
                {w.label}
              </option>
            ))}
          </select>
          <p className="text-xs font-bold text-muted tabular-nums" data-testid="slip-balance">
            {activeContest ? `${activeContest.label} bankroll` : "Season balance"}:{" "}
            {balance === null ? "-" : `${balance.toLocaleString("en-US")} coins`}
          </p>
        </div>
      )}

      {selections.length === 0 ? (
        <div className="flex flex-col gap-3 text-sm font-bold">
          <p>Your slip is empty. Tap any odds on the board to add a pick.</p>
          {statusText}
        </div>
      ) : (
        <>
          <ul className="flex flex-col gap-2.5">
            {selections.map((s) => (
              <li key={s.selectionId} className="flex items-center gap-2 rounded-row border-3 border-line bg-surface py-2 pl-3.5 pr-1.5 text-ink">
                <div className="min-w-0 flex-1">
                  <div className="font-display text-[15px] font-semibold leading-tight">{s.pickLabel}</div>
                  <div className="text-xs font-bold text-muted">
                    {s.marketLabel} &middot; {s.matchLabel}
                  </div>
                  {!isEligibleIn(activeContest, s) && (
                    <div className="mt-1 text-xs font-bold text-danger">Not eligible in {activeContest?.label}. Remove it to continue.</div>
                  )}
                </div>
                <div className="font-display text-base font-bold tabular-nums">{formatOdds(s.americanOdds)}</div>
                <button
                  type="button"
                  onClick={() => remove(s.selectionId)}
                  aria-label={`Remove ${s.pickLabel}`}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-chip text-xl font-bold text-ink"
                >
                  <span aria-hidden="true">&times;</span>
                </button>
              </li>
            ))}
          </ul>

          <div>
            <div className="flex items-center gap-2.5">
              <label htmlFor={stakeId} className="text-sm font-bold">Stake</label>
              <input
                id={stakeId}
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
                aria-describedby={stakeHelpId}
                className="field min-w-0 flex-1 font-display text-xl tabular-nums"
              />
              <span className="text-[13px] font-bold">coins</span>
            </div>
            <p id={stakeHelpId} className="mt-1.5 text-xs font-bold">
              {stake !== "" && !stakeValid
                ? `Enter a whole number of at least ${MIN_STAKE}.`
                : `Whole coins only, minimum ${MIN_STAKE}.`}
            </p>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-panel border-3 border-line bg-bg px-4 py-3.5 text-ink">
            <div>
              <div className="text-xs font-extrabold uppercase text-muted">{isParlay ? "Parlay multiplier" : "Payout multiplier"}</div>
              <div className="font-display text-[34px] font-bold leading-none tabular-nums" data-testid="slip-multiplier">
                &times;{combinedDecimal !== null ? combinedDecimal.toFixed(2) : "-"}
              </div>
              <div className="text-xs font-bold text-muted tabular-nums">
                {isParlay ? "Combined odds" : "Odds"} {combinedAmerican !== null ? formatOdds(combinedAmerican) : "-"}
              </div>
            </div>
            <div className="text-right">
              <div className="text-xs font-extrabold uppercase text-muted">Win up to</div>
              <div className="font-display text-[26px] font-bold leading-tight tabular-nums">
                {payout !== null ? `+${(payout - stakeNum).toLocaleString("en-US")}` : "-"}
              </div>
              <div className="text-xs font-bold text-muted tabular-nums">
                {payout !== null ? `${payout.toLocaleString("en-US")} coins back` : "Enter a stake"}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={submit}
            disabled={!stakeValid || pending || !signedIn}
            className="btn btn-primary h-14 w-full text-lg"
          >
            {pending ? "Placing..." : isParlay ? "Lock in parlay" : "Place bet"}
          </button>
          {!signedIn && (
            <p className="text-sm font-bold">
              <Link href="/sign-in" className="underline">Sign in</Link> or{" "}
              <Link href="/sign-up" className="underline">create an account</Link> to place this bet.
            </p>
          )}
          {statusText}
        </>
      )}
      <p className="text-center text-xs font-bold">Play money only. Coins have no cash value.</p>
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
        // Sits directly above the bottom tab bar (h-16 + safe-area inset, plus its 3px top border).
        <div className="fixed inset-x-0 bottom-[calc(4rem+3px+env(safe-area-inset-bottom))] z-40 border-t-3 border-line bg-bg p-3 sm:bottom-0 sm:pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-haspopup="dialog"
            className="btn btn-purple h-12 w-full justify-between"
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
            className="absolute inset-0 bg-ink/60"
            onClick={() => setMobileOpen(false)}
          />
          <div className="absolute inset-x-0 bottom-0 max-h-[88vh] overflow-y-auto rounded-t-card border-t-3 border-line bg-bg p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
            <BetSlip signedIn={signedIn} seasonBalance={seasonBalance} onClose={() => setMobileOpen(false)} />
          </div>
        </div>
      )}
    </div>
  );
}
