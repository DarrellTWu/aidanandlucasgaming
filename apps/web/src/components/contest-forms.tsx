"use client";

import { useRouter } from "next/navigation";
import { CONTEST_BANKROLL } from "@alg/core";
import { formatCoins } from "@/lib/coins";
import { useActionState, useState, useTransition } from "react";
import {
  acceptDuelAction,
  createDuelAction,
  createGroupTournamentAction,
  declineDuelAction,
  joinContestAction,
  type ContestFormState,
} from "@/app/contest-actions";
import { useSlip } from "./slip-context";

const button = "rounded-md bg-accent px-4 py-2 text-sm font-semibold text-bg disabled:opacity-50";
const ghost = "rounded-md border border-line px-3 py-2 text-sm text-muted hover:bg-surface-2 hover:text-ink disabled:opacity-50";
const field = "w-full rounded-md border border-line bg-bg px-3 py-2 text-sm";

function WindowAndLeague({ idPrefix }: { idPrefix: string }) {
  return (
    <>
      <div>
        <label htmlFor={`${idPrefix}-window`} className="mb-1 block text-sm">Window</label>
        <select id={`${idPrefix}-window`} name="window" defaultValue="week" className={field}>
          <option value="tonight">Tonight</option>
          <option value="weekend">This weekend</option>
          <option value="week">Next 7 days</option>
        </select>
      </div>
      <div>
        <label htmlFor={`${idPrefix}-league`} className="mb-1 block text-sm">Leagues</label>
        <select id={`${idPrefix}-league`} name="league" defaultValue="all" className={field}>
          <option value="all">All leagues</option>
          <option value="NBA">NBA only</option>
          <option value="NFL">NFL only</option>
        </select>
      </div>
    </>
  );
}

export function ChallengeForm() {
  const [state, action, pending] = useActionState<ContestFormState, FormData>(createDuelAction, {});
  return (
    <form action={action} className="space-y-3">
      <div>
        <label htmlFor="opponent" className="mb-1 block text-sm">Opponent display name</label>
        <input
          id="opponent"
          name="opponent"
          maxLength={40}
          autoComplete="off"
          defaultValue={state.values?.opponent}
          placeholder="Leave blank for an open challenge"
          className={field}
        />
        <p className="mt-1 text-xs text-muted">Blank = anyone can accept. Each player starts with {formatCoins(CONTEST_BANKROLL)} contest coins.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <WindowAndLeague idPrefix="duel" />
      </div>
      <button type="submit" disabled={pending} className={button}>{pending ? "Sending..." : "Send challenge"}</button>
      <p role="alert" className="min-h-5 text-sm text-red-400">{state.error}</p>
    </form>
  );
}

export function GroupTournamentForm({ groupId }: { groupId: string }) {
  const [state, action, pending] = useActionState<ContestFormState, FormData>(createGroupTournamentAction, {});
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="groupId" value={groupId} />
      <div>
        <label htmlFor="tournament-name" className="mb-1 block text-sm">Tournament name</label>
        <input
          id="tournament-name"
          name="name"
          required
          maxLength={60}
          defaultValue={state.values?.name}
          placeholder="e.g. Sunday showdown"
          className={field}
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <WindowAndLeague idPrefix="gt" />
      </div>
      <button type="submit" disabled={pending} className={button}>{pending ? "Creating..." : "Create tournament"}</button>
      <p role="alert" className="min-h-5 text-sm text-red-400">{state.error}</p>
    </form>
  );
}

function useAction(fn: (id: string) => Promise<{ error: string } | void>, id: string) {
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  const run = () =>
    start(async () => {
      const res = await fn(id);
      if (res && "error" in res) setError(res.error);
    });
  return { error, pending, run };
}

export function AcceptButton({ id }: { id: string }) {
  const a = useAction(acceptDuelAction, id);
  return (
    <span className="inline-flex flex-col items-end">
      <button type="button" disabled={a.pending} onClick={a.run} className={button}>{a.pending ? "Accepting..." : "Accept"}</button>
      {a.error && <span role="alert" className="mt-1 text-xs text-red-400">{a.error}</span>}
    </span>
  );
}

export function DeclineButton({ id, label = "Decline" }: { id: string; label?: string }) {
  const a = useAction(declineDuelAction, id);
  return (
    <span className="inline-flex flex-col items-end">
      <button type="button" disabled={a.pending} onClick={a.run} className={ghost}>{a.pending ? "..." : label}</button>
      {a.error && <span role="alert" className="mt-1 text-xs text-red-400">{a.error}</span>}
    </span>
  );
}

export function JoinContestButton({ id }: { id: string }) {
  const a = useAction(joinContestAction, id);
  return (
    <span className="inline-flex flex-col items-end">
      <button type="button" disabled={a.pending} onClick={a.run} className={button}>{a.pending ? "Joining..." : "Join (free)"}</button>
      {a.error && <span role="alert" className="mt-1 text-xs text-red-400">{a.error}</span>}
    </span>
  );
}

/** Switches the bet slip to this contest's wallet and goes to the board. */
export function BetInContestButton({ id }: { id: string }) {
  const { setTarget, setMobileOpen } = useSlip();
  const router = useRouter();
  return (
    <button
      type="button"
      className={button}
      onClick={() => {
        setTarget(id);
        setMobileOpen(false);
        router.push("/");
      }}
    >
      Bet in this contest
    </button>
  );
}
