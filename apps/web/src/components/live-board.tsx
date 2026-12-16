"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import type { Market, Selection, SportEvent } from "@alg/core";
import { MIN_STAKE } from "@alg/core";
import { liveBoardAction, placeLiveBetAction } from "@/app/bet-actions-v2";
import { LIVE_POLL_MS } from "@/lib/constants";
import { formatOdds } from "@/lib/odds-math";
import { useSlip } from "./slip-context";

export interface LiveSnapshot {
  event: SportEvent;
  markets: Market[];
}
export interface LiveBoardData {
  quotedAt: number;
  events: LiveSnapshot[];
}

interface Picked {
  eventId: string;
  selectionId: string;
  matchLabel: string;
  pickLabel: string;
  marketLabel: string;
  americanOdds: number;
  line: number | null;
}

const coins = (n: number) => n.toLocaleString("en-US");

function findSelection(data: LiveBoardData, selectionId: string): { sel: Selection; market: Market; event: SportEvent } | null {
  for (const s of data.events)
    for (const m of s.markets) {
      const sel = m.selections.find((x) => x.id === selectionId);
      if (sel) return { sel, market: m, event: s.event };
    }
  return null;
}

/** "Live now": games in progress with live moneyline and total, refreshed by polling. No flashing, no countdowns. */
export function LiveBoard({ initial, signedIn }: { initial: LiveBoardData; signedIn: boolean }) {
  const router = useRouter();
  const { activeContest } = useSlip();
  const [data, setData] = useState<LiveBoardData>(initial);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [stake, setStake] = useState<number | "">("");
  const [message, setMessage] = useState<{ kind: "error" | "ok" | "info"; text: string } | null>(null);
  const [pending, startTransition] = useTransition();
  const pickedRef = useRef<Picked | null>(null);
  useEffect(() => {
    pickedRef.current = picked;
  }, [picked]);

  // Poll for fresh scores and prices. Paused while the tab is hidden.
  useEffect(() => {
    let live = true;
    const tick = async () => {
      if (document.visibilityState === "hidden") return;
      try {
        const next = await liveBoardAction();
        if (!live) return;
        setData(next);
        const p = pickedRef.current;
        if (p) {
          const found = findSelection(next, p.selectionId);
          if (!found) {
            setPicked(null);
            setMessage({ kind: "info", text: "That market is no longer open in play." });
          } else if (found.sel.americanOdds !== p.americanOdds || found.sel.line !== p.line) {
            setMessage({ kind: "info", text: `The price moved from ${formatOdds(p.americanOdds)} to ${formatOdds(found.sel.americanOdds)}. Review it before you confirm.` });
            setPicked({ ...p, americanOdds: found.sel.americanOdds, line: found.sel.line, pickLabel: relabel(p, found.sel) });
          }
        }
      } catch {
        /* keep showing the last prices */
      }
    };
    const id = setInterval(tick, LIVE_POLL_MS);
    return () => {
      live = false;
      clearInterval(id);
    };
  }, []);

  if (data.events.length === 0) return null;
  const stakeNum = typeof stake === "number" ? stake : 0;
  const stakeValid = Number.isInteger(stakeNum) && stakeNum >= MIN_STAKE;

  function pick(p: Picked) {
    setMessage(null);
    setPicked((cur) => (cur?.selectionId === p.selectionId ? null : p));
  }

  function place() {
    const p = picked;
    if (!p || !stakeValid) return;
    setMessage(null);
    startTransition(async () => {
      // Re-quote right before betting: the player confirms the price they can actually get.
      const fresh = await liveBoardAction();
      setData(fresh);
      const found = findSelection(fresh, p.selectionId);
      if (!found) {
        setPicked(null);
        setMessage({ kind: "error", text: "That market is no longer open in play." });
        return;
      }
      if (found.sel.americanOdds !== p.americanOdds || found.sel.line !== p.line) {
        setPicked({ ...p, americanOdds: found.sel.americanOdds, line: found.sel.line, pickLabel: relabel(p, found.sel) });
        setMessage({ kind: "info", text: `The price moved from ${formatOdds(p.americanOdds)} to ${formatOdds(found.sel.americanOdds)}. Confirm to bet at the new price.` });
        return;
      }
      const res = await placeLiveBetAction({
        stake: stakeNum,
        quotedAt: fresh.quotedAt,
        contestId: activeContest?.id ?? null,
        legs: [{ selectionId: p.selectionId, eventId: p.eventId, americanOdds: p.americanOdds, line: p.line }],
      });
      if (res.ok) {
        setPicked(null);
        setStake("");
        setMessage({ kind: "ok", text: "Live bet placed. See it under My Bets." });
        router.refresh();
        return;
      }
      if ((res.code === "odds_changed" || res.code === "line_changed") && typeof res.currentOdds === "number") {
        setPicked({ ...p, americanOdds: res.currentOdds, line: res.currentLine ?? p.line, pickLabel: relabel(p, { americanOdds: res.currentOdds, line: res.currentLine ?? p.line }) });
        setMessage({ kind: "info", text: `The price moved from ${formatOdds(p.americanOdds)} to ${formatOdds(res.currentOdds)}. Confirm to bet at the new price.` });
        return;
      }
      if (res.code === "quote_stale") {
        setMessage({ kind: "info", text: "That price was out of date. It has been refreshed; confirm again." });
        return;
      }
      setMessage({ kind: "error", text: res.error });
    });
  }

  return (
    <section aria-labelledby="live-now" data-testid="live-now">
      <h2 id="live-now" className="mb-4 inline-flex items-center gap-2 rounded-full border-3 border-line bg-surface-2 px-4 py-1 text-xl">
        Live now
      </h2>
      <p className="-mt-2 mb-3 text-sm font-bold text-muted">In-play moneyline and totals. Prices refresh about every {LIVE_POLL_MS / 1000} seconds; you always confirm the price before you bet.</p>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(min(340px,100%),1fr))] items-start gap-6">
        {data.events.map(({ event, markets }) => (
          <LiveCard
            key={event.id}
            event={event}
            markets={markets}
            picked={picked}
            onPick={pick}
            panel={
              picked && picked.eventId === event.id ? (
                <LivePanel
                  picked={picked}
                  stake={stake}
                  setStake={setStake}
                  stakeValid={stakeValid}
                  stakeNum={stakeNum}
                  message={message}
                  pending={pending}
                  signedIn={signedIn}
                  contestLabel={activeContest?.label ?? null}
                  onPlace={place}
                  onCancel={() => setPicked(null)}
                />
              ) : null
            }
          />
        ))}
      </div>
      {message && !picked && (
        <p role="status" className="mt-3 rounded-chip border-3 border-line bg-surface px-3 py-2 text-sm font-bold">
          {message.text}
        </p>
      )}
    </section>
  );
}

function relabel(p: Picked, sel: { americanOdds: number; line: number | null }): string {
  // Totals carry the line in the pick label ("Over 224.5"); a moved line changes it.
  if (p.marketLabel === "Total" && sel.line !== null) return `${p.pickLabel.split(" ")[0]} ${sel.line}`;
  return p.pickLabel;
}

function LiveCard({
  event,
  markets,
  picked,
  onPick,
  panel,
}: {
  event: SportEvent;
  markets: Market[];
  picked: Picked | null;
  onPick: (p: Picked) => void;
  panel: React.ReactNode;
}) {
  const matchLabel = `${event.awayTeam} @ ${event.homeTeam}`;
  const live = event.live;
  const ml = markets.find((m) => m.type === "moneyline" && m.live);
  const total = markets.find((m) => m.type === "total" && m.live);
  const mkPick = (m: Market, s: Selection, marketLabel: string, pickLabel: string): Picked => ({
    eventId: event.id,
    selectionId: s.id,
    matchLabel,
    pickLabel,
    marketLabel,
    americanOdds: s.americanOdds,
    line: s.line,
  });
  const btn = (p: Picked, caption: string, top?: string) => (
    <button
      key={p.selectionId}
      type="button"
      aria-pressed={picked?.selectionId === p.selectionId}
      aria-label={`Live ${matchLabel}: ${p.marketLabel} ${p.pickLabel} at ${formatOdds(p.americanOdds)}`}
      onClick={() => onPick(p)}
      className="odds"
    >
      <span className="font-sans text-[11px] font-extrabold leading-none">{caption}</span>
      <span className="tabular-nums">
        {top ? `${top} ` : ""}
        {formatOdds(p.americanOdds)}
      </span>
    </button>
  );
  const code = (name: string) => name.replace(/[^A-Za-z ]/g, "").split(/\s+/).filter(Boolean).map((w) => w[0]).join("").slice(0, 3).toUpperCase();
  return (
    <article className="card flex flex-col gap-3.5 p-4" aria-label={`Live: ${matchLabel}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="chip">{event.league}</span>
        <span className="chip !bg-purple !text-white" data-testid="live-pill">
          <span aria-hidden="true" className="inline-block h-2 w-2 rounded-full bg-yellow" />
          Live
        </span>
        {live && (
          <span className="text-[13px] font-bold text-muted tabular-nums">
            {live.period} &middot; {live.clock}
          </span>
        )}
      </div>
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 text-center">
        <div>
          <div className="font-display text-[15px] font-semibold leading-tight">{event.awayTeam}</div>
          <div className="font-display text-4xl font-bold tabular-nums" data-testid="live-away-score">{live?.awayScore ?? "-"}</div>
        </div>
        <span className="font-display text-sm font-bold text-muted">@</span>
        <div>
          <div className="font-display text-[15px] font-semibold leading-tight">{event.homeTeam}</div>
          <div className="font-display text-4xl font-bold tabular-nums" data-testid="live-home-score">{live?.homeScore ?? "-"}</div>
        </div>
      </div>
      {ml && (
        <div>
          <div className="mb-1.5 ml-1 text-xs font-extrabold uppercase tracking-[0.08em] text-muted">Moneyline</div>
          <div className="grid grid-cols-2 gap-2.5 pb-1">
            {(["away", "home"] as const).map((side) => {
              const s = ml.selections.find((x) => x.side === side);
              const name = side === "away" ? event.awayTeam : event.homeTeam;
              return s ? btn(mkPick(ml, s, "Moneyline", name), code(name)) : null;
            })}
          </div>
        </div>
      )}
      {total && (
        <div>
          <div className="mb-1.5 ml-1 text-xs font-extrabold uppercase tracking-[0.08em] text-muted">Total</div>
          <div className="grid grid-cols-2 gap-2.5 pb-1">
            {(["over", "under"] as const).map((side) => {
              const s = total.selections.find((x) => x.side === side);
              const word = side === "over" ? "Over" : "Under";
              return s && s.line !== null ? btn(mkPick(total, s, "Total", `${word} ${s.line}`), word, String(s.line)) : null;
            })}
          </div>
        </div>
      )}
      {!ml && !total && <p className="text-sm font-bold text-muted">Betting is paused for this game right now.</p>}
      {panel}
    </article>
  );
}

function LivePanel({
  picked,
  stake,
  setStake,
  stakeValid,
  stakeNum,
  message,
  pending,
  signedIn,
  contestLabel,
  onPlace,
  onCancel,
}: {
  picked: Picked;
  stake: number | "";
  setStake: (v: number | "") => void;
  stakeValid: boolean;
  stakeNum: number;
  message: { kind: "error" | "ok" | "info"; text: string } | null;
  pending: boolean;
  signedIn: boolean;
  contestLabel: string | null;
  onPlace: () => void;
  onCancel: () => void;
}) {
  const uid = useId();
  const decimal = picked.americanOdds > 0 ? 1 + picked.americanOdds / 100 : 1 + 100 / Math.abs(picked.americanOdds);
  const payout = stakeValid ? Math.floor(stakeNum * decimal) : null;
  return (
    <div className="rounded-row border-3 border-line bg-surface-2 p-3" data-testid="live-panel">
      <p className="font-display text-base font-semibold">
        {picked.pickLabel} <span className="tabular-nums">{formatOdds(picked.americanOdds)}</span>
      </p>
      <p className="text-xs font-bold text-muted">
        Live {picked.marketLabel.toLowerCase()} &middot; {picked.matchLabel}
        {contestLabel ? ` · from ${contestLabel}` : ""}
      </p>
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
        <button type="button" onClick={onPlace} disabled={!stakeValid || pending || !signedIn} className="btn btn-primary btn-sm" data-testid="live-place">
          {pending ? "Checking price..." : `Place live bet at ${formatOdds(picked.americanOdds)}`}
        </button>
        <button type="button" onClick={onCancel} className="btn btn-ghost btn-sm underline">
          Cancel
        </button>
      </div>
      {!signedIn && <p className="mt-1.5 text-xs font-bold">Sign in to place bets.</p>}
      {message && (
        <p role={message.kind === "error" ? "alert" : "status"} className={`mt-2 text-sm font-bold ${message.kind === "error" ? "text-danger" : ""}`} data-testid="live-message">
          {message.text}
        </p>
      )}
    </div>
  );
}
