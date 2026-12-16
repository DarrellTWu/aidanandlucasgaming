"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState, useTransition } from "react";
import { placeBetAction } from "@/app/actions";
import { placeRoundRobinAction, placeSgpAction, placeTeaserAction, quoteSgpAction, quoteTeaserAction } from "@/app/bet-actions-v2";
import {
  MAX_SGP_LEGS,
  MAX_TEASER_LEGS,
  MIN_STAKE,
  MIN_TEASER_LEGS,
  RR_MAX_SELECTIONS,
  RR_MIN_SELECTIONS,
  combinations,
  decimalToAmerican,
  parlayDecimalOdds,
  potentialPayout,
  teaserPayout,
} from "@alg/core";
import { formatLine, formatOdds } from "@/lib/odds-math";
import { SEASON_WALLET, isEligibleIn, useSlip, type SlipMode, type SlipSelection } from "./slip-context";

const MODE_LABEL: Record<SlipMode, string> = { auto: "Parlay", sgp: "Same game", teaser: "Teaser", round_robin: "Round robin" };
const MODE_ORDER: SlipMode[] = ["auto", "sgp", "teaser", "round_robin"];

type Priced<T> = { key: string; res: T };
type SgpOk = { ok: true; decimal: number; baseDecimal: number; adjustment: number; jointProb: number; payoutPer100: number };
type TeaserOk = { ok: true; league: "NFL" | "NBA"; legs: { selectionId: string; originalLine: number; teasedLine: number }[]; americanOdds: number; payoutPer100: number };
type Fail = { ok: false; error: string };

const legsPayload = (sel: SlipSelection[]) => sel.map((s) => ({ selectionId: s.selectionId, eventId: s.eventId, americanOdds: s.americanOdds, line: s.line }));
const coins = (n: number) => n.toLocaleString("en-US");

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
  const sizesId = `${uid}-sizes`;
  const { selections, stake, setStake, remove, clear, wallets, target, setTarget, activeContest, origin, clearOrigin, mode, setMode, notice } = useSlip();
  const [message, setMessage] = useState<{ kind: "error" | "ok"; text: string } | null>(null);
  const [pending, startTransition] = useTransition();
  const [rrSizes, setRrSizes] = useState<number[]>([2]);
  const [sgpQuote, setSgpQuote] = useState<Priced<SgpOk | Fail> | null>(null);
  const [teaserQuote, setTeaserQuote] = useState<Priced<TeaserOk | Fail> | null>(null);

  const n = selections.length;
  const odds = selections.map((s) => ({ americanOdds: s.americanOdds }));
  const isParlay = n >= 2;
  const stakeNum = typeof stake === "number" ? stake : 0;
  const balance = activeContest ? activeContest.balance : seasonBalance;
  const ineligible = selections.filter((s) => !isEligibleIn(activeContest, s));
  const stakeOk = Number.isInteger(stakeNum) && stakeNum >= MIN_STAKE && ineligible.length === 0;

  // Requirements per mode: `needs` says what is missing, in plain words.
  const sameGame = n > 0 && selections.every((s) => s.eventId === selections[0]!.eventId);
  const badForTeaser = selections.filter((s) => s.marketLabel !== "Spread" && s.marketLabel !== "Total");
  const leagues = new Set(selections.map((s) => s.league).filter(Boolean));
  const teaserLeague = leagues.size === 1 ? ([...leagues][0] as "NFL" | "NBA") : null;
  const rrValidSizes = Array.from({ length: Math.max(0, n - 2) }, (_, i) => i + 2); // 2..n-1
  const sizes = rrSizes.filter((k) => rrValidSizes.includes(k)).sort((a, b) => a - b);
  const rrCombos = n >= RR_MIN_SELECTIONS && n <= RR_MAX_SELECTIONS ? sizes.map((k) => ({ k, combos: combinations(n, k) })) : [];
  const rrCount = rrCombos.reduce((t, c) => t + c.combos.length, 0);
  const rrTotal = rrCount * stakeNum;
  const rrMaxReturn = stakeOk ? rrCombos.reduce((t, c) => t + c.combos.reduce((u, idx) => u + potentialPayout(stakeNum, idx.map((i) => odds[i]!)), 0), 0) : null;

  let needs: string | null = null;
  if (mode === "sgp") {
    if (!sameGame) needs = "Same-game parlays use picks from one game.";
    else if (n < 2) needs = "Add at least one more pick from this game.";
    else if (n > MAX_SGP_LEGS) needs = `A same-game parlay has at most ${MAX_SGP_LEGS} picks.`;
  } else if (mode === "teaser") {
    if (badForTeaser.length > 0) needs = "Teasers can only include spreads and totals. Remove the others to continue.";
    else if (n < MIN_TEASER_LEGS) needs = `Add at least ${MIN_TEASER_LEGS - n} more spread or total pick${MIN_TEASER_LEGS - n === 1 ? "" : "s"} (different games).`;
    else if (n > MAX_TEASER_LEGS) needs = `A teaser has at most ${MAX_TEASER_LEGS} picks.`;
    else if (!teaserLeague) needs = "All teaser picks must be in the same league.";
  } else if (mode === "round_robin") {
    if (n < RR_MIN_SELECTIONS) needs = `Add ${RR_MIN_SELECTIONS - n} more pick${RR_MIN_SELECTIONS - n === 1 ? "" : "s"} (a round robin needs ${RR_MIN_SELECTIONS} to ${RR_MAX_SELECTIONS}).`;
    else if (n > RR_MAX_SELECTIONS) needs = `A round robin has at most ${RR_MAX_SELECTIONS} picks.`;
    else if (sizes.length === 0) needs = "Choose at least one parlay size.";
  }

  // Live prices for same-game parlays and teasers. Results are keyed by the slip they priced, so a stale
  // answer is never shown for a different slip.
  const sgpKey = mode === "sgp" && !needs ? JSON.stringify(legsPayload(selections)) : null;
  const teaserKey = mode === "teaser" && !needs ? JSON.stringify(legsPayload(selections)) : null;
  useEffect(() => {
    if (!sgpKey) return;
    let live = true;
    const t = setTimeout(async () => {
      const res = await quoteSgpAction({ stake: 1, legs: JSON.parse(sgpKey) });
      if (live) setSgpQuote({ key: sgpKey, res: res as SgpOk | Fail });
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [sgpKey]);
  useEffect(() => {
    if (!teaserKey) return;
    let live = true;
    const t = setTimeout(async () => {
      const res = await quoteTeaserAction({ stake: 1, legs: JSON.parse(teaserKey) });
      if (live) setTeaserQuote({ key: teaserKey, res: res as TeaserOk | Fail });
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [teaserKey]);
  const sgp = sgpKey && sgpQuote?.key === sgpKey ? sgpQuote.res : null;
  const teaser = teaserKey && teaserQuote?.key === teaserKey ? teaserQuote.res : null;
  const sgpPriced = sgp?.ok ? sgp : null;
  const teaserPriced = teaser?.ok ? teaser : null;
  const quoteError = (sgp && !sgp.ok ? sgp.error : null) ?? (teaser && !teaser.ok ? teaser.error : null);
  const pricing = (sgpKey && !sgp) || (teaserKey && !teaser);

  const ready = !needs && !pricing && !quoteError && (mode !== "sgp" || !!sgpPriced) && (mode !== "teaser" || !!teaserPriced);
  const stakeValid = stakeOk && ready && (mode !== "round_robin" || (balance === null || rrTotal <= balance));

  let combinedDecimal: number | null = null;
  let payout: number | null = null;
  if (mode === "auto") {
    combinedDecimal = n ? parlayDecimalOdds(odds) : null;
    payout = stakeValid ? potentialPayout(stakeNum, odds) : null;
  } else if (mode === "sgp" && sgpPriced) {
    combinedDecimal = sgpPriced.decimal;
    payout = stakeValid ? Math.floor(stakeNum * sgpPriced.decimal) : null;
  } else if (mode === "teaser" && teaserPriced) {
    combinedDecimal = teaserPriced.payoutPer100 / 100;
    payout = stakeValid ? teaserPayout(stakeNum, teaserPriced.league, n) : null;
  } else if (mode === "round_robin") {
    payout = stakeValid ? rrMaxReturn : null;
  }
  const combinedAmerican = combinedDecimal !== null && mode !== "round_robin" ? decimalToAmerican(combinedDecimal) : null;
  const teasedLine = (id: string) => teaserPriced?.legs.find((l) => l.selectionId === id);

  function submit() {
    if (!stakeValid) return;
    setMessage(null);
    const betTarget = activeContest?.id ?? null;
    startTransition(async () => {
      let res: { ok: true } | { ok: false; error: string; code?: string };
      let okText = betTarget ? "Bet placed in the contest. See it on the contest page." : "Bet placed. Good luck! See it under My Bets.";
      const legs = legsPayload(selections);
      if (mode === "sgp") res = await placeSgpAction({ stake: stakeNum, legs, contestId: betTarget });
      else if (mode === "teaser") res = await placeTeaserAction({ stake: stakeNum, legs, contestId: betTarget });
      else if (mode === "round_robin") {
        res = { ok: true };
        let placed = 0;
        for (const k of sizes) {
          const r = await placeRoundRobinAction({ stakePerBet: stakeNum, legsPerParlay: k, legs, contestId: betTarget });
          if (!r.ok) {
            res = r;
            break;
          }
          placed += combinations(n, k).length;
        }
        if (res.ok) okText = `Round robin placed: ${placed} parlays, ${coins(rrTotal)} coins staked. See it under My Bets.`;
        else if (placed > 0) {
          res = { ok: false, error: `${placed} parlays were placed, then: ${res.error} Check My Bets before trying again.` };
        }
      } else
        res = await placeBetAction({
          contestId: betTarget,
          tailedFromBetId: !betTarget && origin ? origin.betId : null,
          tailMode: !betTarget && origin ? origin.mode : null,
          stake: stakeNum,
          legs,
        });
      if (res.ok) {
        clear();
        setStake("");
        setMessage({ kind: "ok", text: okText });
        router.refresh();
      } else {
        setMessage({ kind: "error", text: res.error });
        if (res.code === "odds_changed" || res.code === "line_changed") router.refresh();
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
      className="on-purple flex max-h-full min-h-0 flex-col rounded-card border-3 border-line bg-purple text-white shadow-card"
      aria-labelledby="slip-title"
    >
      {/* Scrolls when the slip is taller than its container; the footer below stays put. */}
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain p-4">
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
            {balance === null ? "loading..." : `${balance.toLocaleString("en-US")} coins`}
          </p>
        </div>
      )}

      <div role="radiogroup" aria-label="Bet type" className="flex gap-1 rounded-chip border-3 border-line bg-bg p-1 text-ink">
        {MODE_ORDER.map((m) => (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={mode === m}
            className={`min-h-11 min-w-0 flex-1 whitespace-nowrap rounded-[10px] px-1 font-display text-[13px] font-bold leading-none ${mode === m ? "bg-yellow shadow-[inset_0_0_0_2px_var(--color-line)]" : "hover:bg-surface-2"}`}
            onClick={() => { setMessage(null); setMode(m); }}
          >
            {MODE_LABEL[m]}
          </button>
        ))}
      </div>
      {mode !== "auto" && (
        <p className="text-xs font-bold" data-testid="slip-mode-help">
          {mode === "sgp" && "Same-game parlay: 2 to 6 picks from one game. Related picks are priced together."}
          {mode === "teaser" && "Teaser: spreads and totals move in your favor, with a fixed price by number of picks."}
          {mode === "round_robin" && "Round robin: every parlay of the sizes you choose, each with its own stake."}
        </p>
      )}
      {notice && (
        <p role="status" className="rounded-chip border-3 border-line bg-surface-2 px-3 py-2 text-sm font-bold text-ink" data-testid="slip-notice">
          {notice}
        </p>
      )}

      {selections.length === 0 ? (
        <div className="flex flex-col gap-3 text-sm font-bold">
          <p>{mode === "sgp" ? "Tap two or more odds from the same game to build a same-game parlay." : "Your slip is empty. Tap any odds on the board to add a pick."}</p>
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
                  {mode === "teaser" && teasedLine(s.selectionId) && (
                    <div className="mt-0.5 text-xs font-extrabold text-ink tabular-nums" data-testid="teaser-line">
                      Line {s.marketLabel === "Spread" ? formatLine(teasedLine(s.selectionId)!.originalLine, true) : teasedLine(s.selectionId)!.originalLine}
                      {" \u2192 "}
                      {s.marketLabel === "Spread" ? formatLine(teasedLine(s.selectionId)!.teasedLine, true) : teasedLine(s.selectionId)!.teasedLine}
                    </div>
                  )}
                  {mode === "teaser" && s.marketLabel !== "Spread" && s.marketLabel !== "Total" && (
                    <div className="mt-1 text-xs font-bold text-danger">Not allowed in a teaser. Remove it to continue.</div>
                  )}
                  {!isEligibleIn(activeContest, s) && (
                    <div className="mt-1 text-xs font-bold text-danger">Not eligible in {activeContest?.label}. Remove it to continue.</div>
                  )}
                </div>
                <div className={`font-display text-base font-bold tabular-nums ${mode === "teaser" ? "text-muted" : ""}`}>{mode === "teaser" ? "" : formatOdds(s.americanOdds)}</div>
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

          {mode === "round_robin" && n >= RR_MIN_SELECTIONS && n <= RR_MAX_SELECTIONS && (
            <div role="group" aria-labelledby={sizesId} className="rounded-row border-3 border-line bg-bg px-3 py-2.5 text-ink">
              <div id={sizesId} className="mb-1.5 text-xs font-extrabold uppercase text-muted">Parlay sizes</div>
              <div className="flex flex-wrap gap-2">
                {rrValidSizes.map((k) => {
                  const on = sizes.includes(k);
                  return (
                    <button
                      key={k}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setRrSizes((cur) => (cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k]))}
                      className="pill !min-h-11 !px-3 !text-sm"
                    >
                      By {k}s &middot; {combinations(n, k).length}
                    </button>
                  );
                })}
              </div>
              <p className="mt-1.5 text-xs font-bold text-muted">Each size is placed as its own group of parlays. Every parlay wins or loses on its own.</p>
            </div>
          )}
          {needs && (
            <p role="status" className="rounded-chip border-3 border-line bg-surface px-3 py-2 text-sm font-bold text-ink" data-testid="slip-needs">
              {needs}
            </p>
          )}
          {!needs && quoteError && (
            <p role="alert" className="rounded-chip border-3 border-line bg-surface px-3 py-2 text-sm font-bold text-danger" data-testid="slip-quote-error">
              {quoteError}
            </p>
          )}

          {mode === "sgp" && sgpPriced && (
            <div className="rounded-row border-3 border-line bg-bg px-3 py-2.5 text-ink" data-testid="sgp-compare">
              <dl className="flex justify-between gap-3 text-sm font-bold tabular-nums">
                <div>
                  <dt className="text-xs font-extrabold text-muted">Legs multiplied</dt>
                  <dd className="font-display text-lg">&times;{sgpPriced.baseDecimal.toFixed(2)}</dd>
                </div>
                <div className="text-right">
                  <dt className="text-xs font-extrabold text-muted">Same-game price</dt>
                  <dd className="font-display text-lg">&times;{sgpPriced.decimal.toFixed(2)}</dd>
                </div>
              </dl>
              <p className="mt-1 text-xs font-bold text-muted">Legs are related, so the price is adjusted.</p>
            </div>
          )}
          {mode === "teaser" && teaserPriced && (
            <p className="text-xs font-bold" data-testid="teaser-note">
              Lines moved {teaserPriced.league === "NFL" ? 6 : 4} points in your favor. Pays a fixed price when every leg wins; a push drops that leg out.
            </p>
          )}

          {needs && !signedIn && (
            <p className="text-sm font-bold">
              <Link href="/sign-in" className="underline">Sign in</Link> or{" "}
              <Link href="/sign-up" className="underline">create an account</Link> to place this bet.
            </p>
          )}
          {needs && statusText}
        </>
      )}
      <p className="text-center text-xs font-bold">Play money only. Coins have no cash value.</p>
      </div>
      {selections.length > 0 && !needs && (
        <div className="flex shrink-0 flex-col gap-3 border-t-3 border-line bg-purple p-4" data-testid="slip-footer">
          <div>
            <div className="flex items-center gap-2.5">
              <label htmlFor={stakeId} className="text-sm font-bold">{mode === "round_robin" ? "Stake per parlay" : "Stake"}</label>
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

          {mode === "round_robin" ? (
            <div className="rounded-panel border-3 border-line bg-bg px-4 py-3.5 text-ink" data-testid="rr-summary">
              <div className="text-xs font-extrabold uppercase text-muted">Round robin</div>
              <div className="font-display text-2xl font-bold tabular-nums" data-testid="rr-total">
                {stakeNum > 0 ? (
                  <>{rrCount} &times; {coins(stakeNum)} = {coins(rrTotal)} coins</>
                ) : (
                  <>{rrCount} {rrCount === 1 ? "parlay" : "parlays"} &times; stake</>
                )}
              </div>
              <div className="text-xs font-bold text-muted tabular-nums">
                {rrCount} parlay{rrCount === 1 ? "" : "s"} &times; stake per parlay = total staked
                {rrMaxReturn !== null ? ` \u00b7 up to ${coins(rrMaxReturn)} coins back if every parlay hits` : ""}
              </div>
              {balance !== null && stakeNum > 0 && rrTotal > balance && (
                <div className="mt-1 text-xs font-bold text-danger">That is more than your balance. Lower the stake or pick fewer sizes.</div>
              )}
            </div>
          ) : combinedDecimal === null && !pricing && mode !== "auto" ? null : (
            <div className="flex items-center justify-between gap-3 rounded-panel border-3 border-line bg-bg px-4 py-3.5 text-ink">
              <div>
                <div className="text-xs font-extrabold uppercase text-muted">
                  {mode === "sgp" ? "Same-game multiplier" : mode === "teaser" ? "Teaser multiplier" : isParlay ? "Parlay multiplier" : "Payout multiplier"}
                </div>
                <div className="font-display text-[34px] font-bold leading-none tabular-nums" data-testid="slip-multiplier">
                  {pricing ? "..." : combinedDecimal !== null ? <>&times;{combinedDecimal.toFixed(2)}</> : <span className="text-lg text-muted">Add picks to price</span>}
                </div>
                <div className="text-xs font-bold text-muted tabular-nums">
                  {combinedAmerican !== null
                    ? `${mode === "teaser" ? "Fixed price" : isParlay ? "Combined odds" : "Odds"} ${formatOdds(combinedAmerican)}`
                    : "Odds show once priced"}
                </div>
              </div>
              <div className="text-right">
                <div className="text-xs font-extrabold uppercase text-muted">Win up to</div>
                <div className="font-display text-[26px] font-bold leading-tight tabular-nums">
                  {payout !== null ? `+${(payout - stakeNum).toLocaleString("en-US")}` : <span className="text-lg text-muted">Enter a stake</span>}
                </div>
                <div className="text-xs font-bold text-muted tabular-nums">
                  {payout !== null ? `${payout.toLocaleString("en-US")} coins back` : "to see what you could win"}
                </div>
              </div>
            </div>
          )}
          <button
            type="button"
            onClick={submit}
            disabled={!stakeValid || pending || !signedIn}
            className="btn btn-primary h-14 w-full text-lg"
          >
            {pending
              ? "Placing..."
              : mode === "sgp"
                ? "Lock in same-game parlay"
                : mode === "teaser"
                  ? "Lock in teaser"
                  : mode === "round_robin"
                    ? `Place ${rrCount || ""} parlays`.replace("  ", " ")
                    : isParlay
                      ? "Lock in parlay"
                      : "Place bet"}
          </button>
          {!signedIn && (
            <p className="text-sm font-bold">
              <Link href="/sign-in" className="underline">Sign in</Link> or{" "}
              <Link href="/sign-up" className="underline">create an account</Link> to place this bet.
            </p>
          )}
          {statusText}
        </div>
      )}
    </section>
  );
}

/** Mobile: persistent summary bar + bottom sheet. Hidden on desktop. */
export function MobileSlipBar({ signedIn, seasonBalance }: { signedIn: boolean; seasonBalance: number | null }) {
  const { selections, mobileOpen, setMobileOpen, mode } = useSlip();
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
            <span>{mode === "auto" ? (selections.length >= 2 ? "Parlay" : "Single") : MODE_LABEL[mode]}</span>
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
          <div className="absolute inset-x-0 bottom-0 flex max-h-[88dvh] flex-col rounded-t-card border-t-3 border-line bg-bg p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
            <BetSlip signedIn={signedIn} seasonBalance={seasonBalance} onClose={() => setMobileOpen(false)} />
          </div>
        </div>
      )}
    </div>
  );
}
