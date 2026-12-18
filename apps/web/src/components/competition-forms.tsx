"use client";

import { useActionState, useState, useTransition } from "react";
import {
  createBracketAction,
  createLeagueAction,
  joinBracketAction,
  joinLeagueAction,
  leaveLeagueAction,
  startBracketAction,
  type CompetitionFormState,
} from "@/app/bracket-actions";
import type { BracketFormOptions } from "@/lib/bracket-data";

const button = "btn btn-primary";
const ghost = "btn btn-secondary btn-sm";
const field = "w-full field";

export function BracketForm({ groupId, options, idPrefix = "br" }: { groupId?: string; options: BracketFormOptions; idPrefix?: string }) {
  const [state, action, pending] = useActionState<CompetitionFormState, FormData>(createBracketAction, {});
  const [league, setLeague] = useState<"NBA" | "NFL">("NBA");
  return (
    <form action={action} className="space-y-3">
      {groupId && <input type="hidden" name="groupId" value={groupId} />}
      <div>
        <label htmlFor={`${idPrefix}-name`} className="mb-1 block text-sm">Bracket name</label>
        <input id={`${idPrefix}-name`} name="name" required maxLength={60} defaultValue={state.values?.name} placeholder="e.g. Friday night knockout" className={field} />
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <label htmlFor={`${idPrefix}-league`} className="mb-1 block text-sm">League</label>
          <select id={`${idPrefix}-league`} name="league" value={league} onChange={(e) => setLeague(e.target.value as "NBA" | "NFL")} className={field}>
            <option value="NBA">NBA (a round per day)</option>
            <option value="NFL">NFL (a round per week)</option>
          </select>
        </div>
        <div>
          <label htmlFor={`${idPrefix}-size`} className="mb-1 block text-sm">Players</label>
          <select id={`${idPrefix}-size`} name="size" defaultValue="8" className={field}>
            <option value="4">Up to 4</option>
            <option value="8">Up to 8</option>
            <option value="16">Up to 16</option>
          </select>
        </div>
        <div>
          <label htmlFor={`${idPrefix}-start`} className="mb-1 block text-sm">First round</label>
          <select id={`${idPrefix}-start`} name="start" key={league} className={field}>
            {options[league].map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </div>
      </div>
      <p className="text-xs text-muted">
        {groupId ? "Only members of this group can join." : "Share the invite link on the bracket page to let friends in."} Seeded by duel rating when it starts; if the bracket is not full, the top seeds get byes.
      </p>
      <button type="submit" disabled={pending} className={button}>{pending ? "Creating..." : "Create bracket"}</button>
      <p role="alert" className="min-h-5 empty:hidden text-sm text-danger">{state.error}</p>
    </form>
  );
}

export function LeagueForm({ groupId, months }: { groupId: string; months: { monthId: string; label: string; weeks: number; startsLabel: string }[] }) {
  const [state, action, pending] = useActionState<CompetitionFormState, FormData>(createLeagueAction, {});
  if (months.length === 0) {
    return <p className="text-sm font-bold text-muted">Leagues need at least two Mondays left in a month. Check back soon.</p>;
  }
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="groupId" value={groupId} />
      <div>
        <label htmlFor="league-name" className="mb-1 block text-sm">League name</label>
        <input id="league-name" name="name" required maxLength={60} defaultValue={state.values?.name} placeholder="e.g. Crew League" className={field} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="league-month" className="mb-1 block text-sm">Month</label>
          <select id="league-month" name="month" className={field}>
            {months.map((m) => (
              <option key={m.monthId} value={m.monthId}>{m.label} ({m.weeks} weeks from {m.startsLabel})</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="league-leagues" className="mb-1 block text-sm">Leagues</label>
          <select id="league-leagues" name="league" defaultValue="all" className={field}>
            <option value="all">All leagues</option>
            <option value="NBA">NBA only</option>
            <option value="NFL">NFL only</option>
          </select>
        </div>
      </div>
      <p className="text-xs text-muted">Members opt in until the first Monday, then one duel a week against a different member. With four or more players the last week is playoffs.</p>
      <button type="submit" disabled={pending} className={button}>{pending ? "Creating..." : "Create league"}</button>
      <p role="alert" className="min-h-5 empty:hidden text-sm text-danger">{state.error}</p>
    </form>
  );
}

function useAction(run: () => Promise<{ error: string } | void>) {
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  return {
    error,
    pending,
    run: () =>
      start(async () => {
        const res = await run();
        if (res && "error" in res) setError(res.error);
      }),
  };
}

function ActionButton({ a, label, busy, secondary = false }: { a: ReturnType<typeof useAction>; label: string; busy: string; secondary?: boolean }) {
  return (
    <span className="inline-flex flex-col items-start">
      <button type="button" disabled={a.pending} onClick={a.run} className={secondary ? ghost : button}>{a.pending ? busy : label}</button>
      {a.error && <span role="alert" className="mt-1 text-xs text-danger">{a.error}</span>}
    </span>
  );
}

export function JoinBracketButton({ id, inviteCode }: { id: string; inviteCode?: string | null }) {
  const a = useAction(() => joinBracketAction(id, inviteCode ?? undefined));
  return <ActionButton a={a} label="Join bracket (free)" busy="Joining..." />;
}

export function StartBracketButton({ id }: { id: string }) {
  const a = useAction(() => startBracketAction(id));
  return <ActionButton a={a} label="Start bracket now" busy="Starting..." />;
}

export function JoinLeagueButton({ id }: { id: string }) {
  const a = useAction(() => joinLeagueAction(id));
  return <ActionButton a={a} label="Join league (free)" busy="Joining..." />;
}

export function LeaveLeagueButton({ id }: { id: string }) {
  const a = useAction(() => leaveLeagueAction(id));
  return <ActionButton a={a} label="Leave league" busy="Leaving..." secondary />;
}
