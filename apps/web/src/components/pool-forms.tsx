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

const button = "btn btn-primary";
const field = "w-full field";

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
      {error && <span role="alert" className="mt-1 text-xs text-danger">{error}</span>}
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
    <p role={message && !message.ok ? "alert" : "status"} className={`min-h-5 text-sm ${message?.ok ? "text-accent" : "text-danger"}`}>
      {message?.text}
    </p>
  );
}

// ---------------------------------------------------------------------------
// Survivor
// ---------------------------------------------------------------------------

/** Radio card: the native radio is visually hidden; the card shows the checked / disabled state. */
function TeamCard({
  name,
  value,
  groupName,
  checked,
  disabled,
  onSelect,
  sub,
  struck = false,
  trailing,
}: {
  name: string;
  value: string;
  groupName: string;
  checked: boolean;
  disabled: boolean;
  onSelect: () => void;
  sub: string;
  struck?: boolean;
  trailing?: string;
}) {
  return (
    <label className="block min-w-0 flex-1">
      <input type="radio" name={groupName} value={value} checked={checked} disabled={disabled} onChange={onSelect} className="peer sr-only" />
      <span
        className={`flex min-h-[56px] flex-col justify-center gap-0.5 rounded-row border-3 px-3 py-1.5 peer-focus-visible:outline peer-focus-visible:outline-3 peer-focus-visible:outline-offset-3 peer-focus-visible:outline-accent ${
          disabled
            ? `cursor-not-allowed border-dashed !border-muted bg-surface-2 text-muted ${struck ? "" : "opacity-80"}`
            : checked
              ? "translate-y-0.5 cursor-pointer border-line bg-yellow shadow-pressed"
              : "cursor-pointer border-line bg-white shadow-btn hover:bg-surface-2"
        }`}
      >
        <span className={`flex items-center gap-1.5 font-display text-[15px] font-semibold leading-tight ${struck ? "line-through decoration-2" : ""}`}>
          <span className="min-w-0 break-words">{name}</span>
          {checked && (
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="#1b1340" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
              <path d="M4 10l4 4 8-9" />
            </svg>
          )}
          {trailing && <span className="ml-auto shrink-0 text-xs font-bold tabular-nums">{trailing}</span>}
        </span>
        <span className="text-xs font-bold text-muted">{sub}</span>
      </span>
    </label>
  );
}

export function SurvivorPicker({
  poolId,
  games,
  usedTeams,
  usedRounds = {},
}: {
  poolId: string;
  games: GameView[];
  usedTeams: string[];
  usedRounds?: Record<string, string>;
}) {
  const s = useSave();
  const used = new Set(usedTeams);
  return (
    <div>
      <ul className="space-y-3">
        {games.map((g) => {
          const side = (which: "home" | "away") => {
            const team = which === "home" ? g.homeTeam : g.awayTeam;
            const chosen = g.mine?.side === which;
            const isUsed = used.has(team) && !chosen;
            const disabled = s.pending || !g.open || isUsed;
            return (
              <TeamCard
                key={which}
                name={team}
                value={team}
                groupName={`survivor-${g.eventId}`}
                checked={chosen}
                disabled={disabled}
                struck={isUsed}
                onSelect={() => s.run(() => survivorPickAction({ poolId, eventId: g.eventId, side: which }), `Picked ${team}.`)}
                sub={isUsed ? `used ${usedRounds[team] ?? "earlier"}` : chosen ? "Your pick" : which === "home" ? "Home" : "Away"}
              />
            );
          };
          return (
            <li key={g.eventId}>
              <fieldset>
                <legend className="mb-1.5 flex w-full items-baseline justify-between gap-2 text-xs font-extrabold uppercase tracking-wide text-muted">
                  <span>{g.startsLabel}</span>
                  <span className="normal-case tracking-normal">{g.open ? "Locks at kickoff" : g.statusText}</span>
                </legend>
                <div className="flex gap-2">{side("away")}{side("home")}</div>
              </fieldset>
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
      <ul className="space-y-3">
        {games.map((g) => {
          const lockedLine = g.mine?.line ?? null;
          const opt = (which: "home" | "away") => {
            const team = which === "home" ? g.homeTeam : g.awayTeam;
            const current = which === "home" ? g.homeLine : g.awayLine;
            // an existing pick on this side keeps the line it was made at
            const line = g.mine?.side === which && lockedLine !== null ? lockedLine : current;
            const checked = (g.open ? sides[g.eventId] : g.mine?.side) === which;
            return (
              <TeamCard
                key={which}
                name={team}
                value={which}
                groupName={`pick-${g.eventId}`}
                checked={checked}
                disabled={!g.open || line === null}
                onSelect={() => setSides((p) => ({ ...p, [g.eventId]: which }))}
                sub={which === "home" ? "Home" : "Away"}
                trailing={line === null ? "no line" : signed(line)}
              />
            );
          };
          const mineLocked = !g.open && g.mine;
          return (
            <li key={g.eventId}>
              <fieldset>
                <legend className="mb-1.5 flex w-full items-baseline justify-between gap-2 text-xs font-extrabold uppercase tracking-wide text-muted">
                  <span>{g.label}</span>
                  <span className="normal-case tracking-normal">{g.open ? "Locks at kickoff" : g.statusText}</span>
                </legend>
                <div className="flex flex-col gap-2 sm:flex-row">{opt("away")}{opt("home")}</div>
              </fieldset>
              {(confidence || mineLocked) && (
                <div className="mt-2 flex items-center justify-between gap-2 text-xs font-bold text-muted">
                  {confidence ? (
                    g.open ? (
                      <label className="flex items-center gap-2">
                        Confidence
                        <select
                          value={conf[g.eventId] ?? ""}
                          onChange={(e) => setConf((p) => ({ ...p, [g.eventId]: e.target.value ? Number(e.target.value) : undefined }))}
                          className="field text-ink"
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
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="submit" disabled={s.pending || !games.some((g) => g.open)} className={button}>{s.pending ? "Saving..." : "Save picks"}</button>
        {confidence && <span className="text-xs font-bold text-muted">Use each number from 1 to {n} at most once.</span>}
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
      <p className="mb-3 text-sm font-bold">
        <span className="font-display text-lg tabular-nums">{chosen.length}</span> of {max} picks
        {chosen.length < min && <span className="text-muted"> &middot; at least {min} are needed to score</span>}
      </p>
      <div className="space-y-3">
        {games.map((g) => (
          <section key={g.eventId} className="card !shadow-btn p-3">
            <div className="mb-2 flex items-baseline justify-between gap-2 text-xs font-bold text-muted">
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
                            className={`min-h-11 rounded-row border-3 px-3 font-display text-sm font-semibold tabular-nums disabled:cursor-not-allowed disabled:border-dashed disabled:!border-muted disabled:bg-surface-2 disabled:text-muted ${
                              on ? "translate-y-0.5 border-line bg-yellow shadow-pressed" : "border-line bg-white shadow-btn hover:bg-surface-2"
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
        <label htmlFor="pool-name" className="mb-1 block text-sm font-bold">Pool name</label>
        <input id="pool-name" name="name" required maxLength={60} defaultValue={state.values?.name} placeholder="e.g. Office survivor" className={field} />
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <label htmlFor="pool-kind" className="mb-1 block text-sm font-bold">Type</label>
          <select id="pool-kind" name="kind" value={kind} onChange={(e) => setKind(e.target.value)} className={field}>
            <option value="pickem">Pick&apos;em</option>
            <option value="survivor">Survivor</option>
            <option value="prop_pickem">Prop pick&apos;em</option>
          </select>
        </div>
        <div>
          <label htmlFor="pool-league" className="mb-1 block text-sm font-bold">League</label>
          <select id="pool-league" name="league" defaultValue="NFL" className={field}>
            <option value="NFL">NFL</option>
            <option value="NBA">NBA</option>
          </select>
        </div>
        <div>
          <label htmlFor="pool-window" className="mb-1 block text-sm font-bold">Duration</label>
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
      <p role="alert" className="min-h-5 empty:hidden text-sm text-danger">{state.error}</p>
    </form>
  );
}
