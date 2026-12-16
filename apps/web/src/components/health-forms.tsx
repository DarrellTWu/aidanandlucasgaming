"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import {
  BREAK_LABELS,
  BREAK_OPTIONS,
  DAILY_BET_LIMIT_MAX,
  DAILY_BET_LIMIT_MIN,
  REMINDER_MINUTES_CHOICES,
  type BreakOption,
} from "@alg/core";
import { saveLimitsAction, takeBreakAction } from "@/app/health-actions";

type Status = { kind: "ok" | "error"; text: string } | null;

function StatusLine({ status }: { status: Status }) {
  if (!status) return null;
  return (
    <p role={status.kind === "error" ? "alert" : "status"} className={`text-sm font-bold ${status.kind === "error" ? "text-danger" : "text-ink"}`}>
      {status.text}
    </p>
  );
}

/** Daily bet-count limit and daily time reminder. Both are optional and the player's own. */
export function LimitsForm({ initial }: { initial: { dailyBetLimit: number | null; reminderMinutes: number | null } }) {
  const router = useRouter();
  const limitId = useId();
  const reminderId = useId();
  const [limit, setLimit] = useState(initial.dailyBetLimit === null ? "" : String(initial.dailyBetLimit));
  const [reminder, setReminder] = useState(initial.reminderMinutes === null ? "" : String(initial.reminderMinutes));
  const [status, setStatus] = useState<Status>(null);
  const [pending, startTransition] = useTransition();
  const choices = initial.reminderMinutes !== null && !REMINDER_MINUTES_CHOICES.includes(initial.reminderMinutes)
    ? [...REMINDER_MINUTES_CHOICES, initial.reminderMinutes].sort((a, b) => a - b)
    : REMINDER_MINUTES_CHOICES;

  function save(e: React.FormEvent) {
    e.preventDefault();
    setStatus(null);
    const dailyBetLimit = limit.trim() === "" ? null : Number(limit);
    const reminderMinutes = reminder === "" ? null : Number(reminder);
    startTransition(async () => {
      const res = await saveLimitsAction({ dailyBetLimit, reminderMinutes });
      setStatus(res.ok ? { kind: "ok", text: res.message } : { kind: "error", text: res.error });
      if (res.ok) router.refresh();
    });
  }

  return (
    <form onSubmit={save} className="panel space-y-4 p-4 shadow-btn" aria-label="Play limits">
      <div className="space-y-1">
        <label htmlFor={limitId} className="block text-sm font-extrabold">Daily bet limit</label>
        <input
          id={limitId}
          type="number"
          inputMode="numeric"
          min={DAILY_BET_LIMIT_MIN}
          max={DAILY_BET_LIMIT_MAX}
          step={1}
          value={limit}
          onChange={(e) => setLimit(e.target.value)}
          placeholder="No limit"
          className="field w-40 font-display text-lg tabular-nums"
        />
        <p className="text-xs font-bold text-muted">
          The most bets you can place in a New York day. Counts every bet, contest bets included; a round robin counts as one. Leave blank for no limit.
        </p>
      </div>
      <div className="space-y-1">
        <label htmlFor={reminderId} className="block text-sm font-extrabold">Daily time reminder</label>
        <select id={reminderId} value={reminder} onChange={(e) => setReminder(e.target.value)} className="field w-52 font-display text-base">
          <option value="">Off</option>
          {choices.map((m) => (
            <option key={m} value={m}>
              After {m} minutes
            </option>
          ))}
        </select>
        <p className="text-xs font-bold text-muted">A quiet note, once a day at most, when you have been here about this long. You can dismiss it.</p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={pending} className="btn btn-yellow btn-sm">{pending ? "Saving..." : "Save limits"}</button>
        <StatusLine status={status} />
      </div>
    </form>
  );
}

/** Take a break: pause betting for 24 hours, 7 days or 30 days. Can be extended, never shortened. */
export function BreakForm({ breakUntilLabel }: { breakUntilLabel: string | null }) {
  const router = useRouter();
  const [status, setStatus] = useState<Status>(null);
  const [pending, startTransition] = useTransition();

  function start(option: BreakOption) {
    setStatus(null);
    startTransition(async () => {
      const res = await takeBreakAction(option);
      setStatus(res.ok ? { kind: "ok", text: res.message } : { kind: "error", text: res.error });
      if (res.ok) router.refresh();
    });
  }

  return (
    <div className="panel space-y-3 p-4 shadow-btn">
      <div>
        <h3 className="text-base font-extrabold">Take a break</h3>
        <p className="text-xs font-bold text-muted">
          Pauses placing bets, entering contests and making pool picks. You can still browse, and open bets keep playing out. A break can be
          made longer but not shorter, so decide when you are ready.
        </p>
      </div>
      {breakUntilLabel && (
        <p data-testid="break-active" className="rounded-row border-3 border-line bg-surface-2 px-3 py-2 text-sm font-bold">
          You&apos;re on a break until {breakUntilLabel} (New York time).
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {BREAK_OPTIONS.map((o) => (
          <button key={o} type="button" disabled={pending} onClick={() => start(o)} className="btn btn-secondary btn-sm">
            {breakUntilLabel ? `Extend: ${BREAK_LABELS[o]} from now` : `Break for ${BREAK_LABELS[o]}`}
          </button>
        ))}
      </div>
      <StatusLine status={status} />
    </div>
  );
}
