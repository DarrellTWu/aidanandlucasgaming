"use client";

import { useActionState, useState, useTransition } from "react";
import {
  createGroupPoolAction,
  joinPoolAction,
  savePickemAction,
  savePropsAction,
  survivorPickAction,
  type PoolActionResult,
  type PoolFormState,
} from "@/app/pool-actions";
import type { GameView, PropGameView } from "@/lib/pool-data";

const button = "rounded-md bg-accent px-4 py-2 text-sm font-semibold text-bg disabled:opacity-50";
const field = "w-full rounded-md border border-line bg-bg px-3 py-2 text-sm";

const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`);

export function JoinPoolButton({ id, label = "Join (free)" }: { id: string; label?: string }) {
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  return (
    <span className="inline-flex flex-col items-end">
      <button
        type="button"
        disabled={pending}
        className={button}
        onClick={() =>
          start(async () => {
            const res = await joinPoolAction(id);
            if (res && "error" in res) setError(res.error);
          })
        }
      >
        {pending ? "Joining..." : label}
      </button>
      {error && <span role="alert" className="mt-1 text-xs text-red-400">{error}</span>}
    </span>
  );
}

function useSave() {
  const [message, setMessage] = useState<{ ok: boolean; text: string }>();
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<PoolActionResult>, okText = "Saved.") =>
    start(async () => {
      const res = await fn();
      setMessage("error" in res ? { ok: false, text: res.error } : { ok: true, text: okText });
    });
  return { message, pending, run };
}

function Status({ message }: { message?: { ok: boolean; text: string } }) {
  return (
    <p role={message && !message.ok ? "alert" : "status"} className={`min-h-5 text-sm ${message?.ok ? "text-accent" : "text-red-400"}`}>
      {message?.text}
    </p>
  );
}

// ---------------------------------------------------------------------------
// Survivor
// ---------------------------------------------------------------------------

export function SurvivorPicker({ poolId, games, usedTeams }: { poolId: string; games: GameView[]; usedTeams: string[] }) {
  const s = useSave();
  const used = new Set(usedTeams);
  return (
    <div>
      <ul className="space-y-2">
        {games.map((g) => {
          const side = (which: "home" | "away") => {
            const team = which === "home" ? g.homeTeam : g.awayTeam;
            const chosen = g.mine?.side === which;
            const disabled = s.pending || !g.open || (used.has(team) && !chosen);
            return (
              <button
                key={which}
                type="button"
                disabled={disabled}
                aria-pressed={chosen}
                onClick={() => s.run(() => survivorPickAction({ poolId, eventId: g.eventId, side: which }), `Picked ${team}.`)}
                className={`flex-1 rounded-md border px-3 py-2 text-left text-sm disabled:opacity-50 ${
                  chosen ? "border-accent bg-accent/15 text-ink" : "border-line bg-bg hover:bg-surface-2"
                }`}
              >
                <span className="block font-medium">{team}</span>
                <span className="block text-xs text-muted">
                  {chosen ? "Your pick" : used.has(team) ? "Already used" : which === "home" ? "Home" : "Away"}
                </span>
              </button>
            );
          };
          return (
            <li key={g.eventId} className="rounded-lg border border-line bg-surface p-3">
              <div className="mb-2 flex items-baseline justify-between gap-2 text-xs text-muted">
                <span>{g.label}</span>
                <span>{g.statusText}</span>
              </div>
              <div className="flex gap-2">{side("away")}{side("home")}</div>
            </li>
          );
        })}
      </ul>
      <Status message={s.message} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Pick'em
// ---------------------------------------------------------------------------

export function PickemForm({ poolId, roundKey, games, confidence }: { poolId: string; roundKey: string; games: GameView[]; confidence: boolean }) {
  const s = useSave();
  const [sides, setSides] = useState<Record<string, "home" | "away" | undefined>>(() =>
    Object.fromEntries(games.map((g) => [g.eventId, g.mine?.side])),
  );
  const [conf, setConf] = useState<Record<string, number | undefined>>(() =>
    Object.fromEntries(games.map((g) => [g.eventId, g.mine?.confidence ?? undefined])),
  );
  const n = games.length;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const picks = games
          .filter((g) => g.open && sides[g.eventId])
          .map((g) => ({ eventId: g.eventId, side: sides[g.eventId]!, confidence: confidence ? (conf[g.eventId] ?? null) : null }));
        s.run(() => savePickemAction({ poolId, roundKey, picks }), "Picks saved. You can change any game until it starts.");
      }}
    >
      <ul className="space-y-2">
        {games.map((g) => {
          const lockedLine = g.mine?.line ?? null;
          const opt = (which: "home" | "away") => {
            const team = which === "home" ? g.homeTeam : g.awayTeam;
            const current = which === "home" ? g.homeLine : g.awayLine;
            // an existing pick on this side keeps the line it was made at
            const line = g.mine?.side === which && lockedLine !== null ? lockedLine : current;
            const checked = (g.open ? sides[g.eventId] : g.mine?.side) === which;
            return (
              <label
                key={which}
                className={`flex flex-1 cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm ${
                  checked ? "border-accent bg-accent/15" : "border-line bg-bg"
                } ${g.open ? "" : "cursor-default opacity-70"}`}
              >
                <input
                  type="radio"
                  name={`pick-${g.eventId}`}
                  disabled={!g.open || line === null}
                  checked={checked}
                  onChange={() => setSides((p) => ({ ...p, [g.eventId]: which }))}
                  className="accent-[var(--accent)]"
                />
                <span className="font-medium">{team}</span>
                <span className="ml-auto tabular-nums text-muted">{line === null ? "no line" : signed(line)}</span>
              </label>
            );
          };
          const mineLocked = !g.open && g.mine;
          return (
            <li key={g.eventId} className="rounded-lg border border-line bg-surface p-3">
              <div className="mb-2 flex items-baseline justify-between gap-2 text-xs text-muted">
                <span>{g.label}</span>
                <span>{g.statusText}</span>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row">{opt("away")}{opt("home")}</div>
              {(confidence || mineLocked) && (
                <div className="mt-2 flex items-center justify-between gap-2 text-xs text-muted">
                  {confidence ? (
                    g.open ? (
                      <label className="flex items-center gap-2">
                        Confidence
                        <select
                          value={conf[g.eventId] ?? ""}
                          onChange={(e) => setConf((p) => ({ ...p, [g.eventId]: e.target.value ? Number(e.target.value) : undefined }))}
                          className="rounded-md border border-line bg-bg px-2 py-1 text-sm text-ink"
                          aria-label={`Confidence for ${g.label}`}
                        >
                          <option value="">-</option>
                          {Array.from({ length: n }, (_, i) => i + 1).map((v) => (
                            <option key={v} value={v}>{v}</option>
                          ))}
                        </select>
                      </label>
                    ) : (
                      <span>Confidence {g.mine?.confidence ?? "-"}</span>
                    )
                  ) : <span />}
                  {mineLocked && <span>{g.mine?.result ? `Result: ${g.mine.result}` : "Locked in"}</span>}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <div className="mt-3 flex items-center gap-3">
        <button type="submit" disabled={s.pending || !games.some((g) => g.open)} className={button}>{s.pending ? "Saving..." : "Save picks"}</button>
        {confidence && <span className="text-xs text-muted">Use each number from 1 to {n} at most once.</span>}
      </div>
      <Status message={s.message} />
    </form>
  );
}

// ---------------------------------------------------------------------------
// Prop pick'em
// ---------------------------------------------------------------------------

export function PropsForm({
  poolId,
  roundKey,
  games,
  initial,
  locked,
  max,
  min,
}: {
  poolId: string;
  roundKey: string;
  games: PropGameView[];
  initial: string[];
  locked: boolean;
  max: number;
  min: number;
}) {
  const s = useSave();
  const [chosen, setChosen] = useState<string[]>(initial);
  const marketOf = new Map(games.flatMap((g) => g.markets).flatMap((m) => m.options.map((o) => [o.selectionId, m.marketId] as const)));
  const toggle = (selectionId: string) =>
    setChosen((cur) => {
      if (cur.includes(selectionId)) return cur.filter((x) => x !== selectionId);
      const market = marketOf.get(selectionId);
      const without = cur.filter((x) => marketOf.get(x) !== market); // one side per prop
      return without.length >= max ? without : [...without, selectionId];
    });
  return (
    <div>
      <p className="mb-2 text-sm">
        <span className="font-medium tabular-nums">{chosen.length}</span> of {max} picks
        {chosen.length < min && <span className="text-muted"> &middot; at least {min} are needed to score</span>}
      </p>
      <div className="space-y-3">
        {games.map((g) => (
          <section key={g.eventId} className="rounded-lg border border-line bg-surface p-3">
            <div className="mb-2 flex items-baseline justify-between gap-2 text-xs text-muted">
              <span>{g.label}</span>
              <span>{g.open ? `Locks ${g.startsLabel}` : "Started"}</span>
            </div>
            {g.markets.length === 0 ? (
              <p className="text-xs text-muted">No props posted for this game.</p>
            ) : (
              <ul className="space-y-1.5">
                {g.markets.map((m) => (
                  <li key={m.marketId} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                    <span>{m.player} <span className="text-xs text-muted">{m.stat}</span></span>
                    <span className="flex gap-1.5">
                      {m.options.map((o) => {
                        const on = chosen.includes(o.selectionId);
                        return (
                          <button
                            key={o.selectionId}
                            type="button"
                            aria-pressed={on}
                            disabled={locked || !g.open}
                            onClick={() => toggle(o.selectionId)}
                            className={`rounded-md border px-3 py-1.5 text-xs tabular-nums disabled:opacity-50 ${
                              on ? "border-accent bg-accent/15 text-ink" : "border-line bg-bg text-muted hover:bg-surface-2 hover:text-ink"
                            }`}
                          >
                            {o.side === "over" ? "More" : "Less"} {o.line}
                          </button>
                        );
                      })}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>
      <div className="mt-3 flex items-center gap-3">
        <button
          type="button"
          disabled={s.pending || locked}
          className={button}
          onClick={() => s.run(() => savePropsAction({ poolId, roundKey, selectionIds: chosen }), "Entry saved. It freezes when its first game starts.")}
        >
          {s.pending ? "Saving..." : "Save entry"}
        </button>
        {locked && <span className="text-xs text-muted">Entry locked: its first game has started.</span>}
      </div>
      <Status message={s.message} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Group pool creation
// ---------------------------------------------------------------------------

export function GroupPoolForm({ groupId }: { groupId: string }) {
  const [state, action, pending] = useActionState<PoolFormState, FormData>(createGroupPoolAction, {});
  const [kind, setKind] = useState("pickem");
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="groupId" value={groupId} />
      <div>
        <label htmlFor="pool-name" className="mb-1 block text-sm">Pool name</label>
        <input id="pool-name" name="name" required maxLength={60} defaultValue={state.values?.name} placeholder="e.g. Office survivor" className={field} />
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <label htmlFor="pool-kind" className="mb-1 block text-sm">Type</label>
          <select id="pool-kind" name="kind" value={kind} onChange={(e) => setKind(e.target.value)} className={field}>
            <option value="pickem">Pick&apos;em</option>
            <option value="survivor">Survivor</option>
            <option value="prop_pickem">Prop pick&apos;em</option>
          </select>
        </div>
        <div>
          <label htmlFor="pool-league" className="mb-1 block text-sm">League</label>
          <select id="pool-league" name="league" defaultValue="NFL" className={field}>
            <option value="NFL">NFL</option>
            <option value="NBA">NBA</option>
          </select>
        </div>
        <div>
          <label htmlFor="pool-window" className="mb-1 block text-sm">Duration</label>
          <select id="pool-window" name="window" defaultValue="week" className={field}>
            <option value="week">Next 7 days</option>
            <option value="month">Rest of the month</option>
          </select>
        </div>
      </div>
      {kind === "pickem" && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="confidence" className="accent-[var(--accent)]" /> Confidence points (rank your picks 1 to N)
        </label>
      )}
      {kind === "survivor" && (
        <p className="text-xs text-muted">Survivor: entry closes at the first kickoff, and anyone without a pick by a round&apos;s first kickoff is out for that round.</p>
      )}
      <button type="submit" disabled={pending} className={button}>{pending ? "Creating..." : "Create pool"}</button>
      <p role="alert" className="min-h-5 text-sm text-red-400">{state.error}</p>
    </form>
  );
}
