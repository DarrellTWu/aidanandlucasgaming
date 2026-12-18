"use client";

import { useActionState } from "react";
import {
  createBetaCodeAction,
  joinWaitlistAction,
  type BetaFormState,
} from "@/app/beta-actions";

const initial: BetaFormState = {};

function Msg({ state }: { state: BetaFormState }) {
  return (
    <>
      <p role="alert" className="min-h-5 empty:hidden text-sm text-danger">{state.error}</p>
      <p role="status" className="min-h-5 empty:hidden text-sm font-bold text-ink">{state.ok}</p>
    </>
  );
}

export function WaitlistForm() {
  const [state, action, pending] = useActionState(joinWaitlistAction, initial);
  return (
    <form action={action} className="space-y-3" aria-label="Join the waitlist">
      <div>
        <label htmlFor="wl-email" className="mb-1 block text-sm font-bold">Your email</label>
        <input id="wl-email" name="email" type="email" required autoComplete="email" maxLength={254} className="w-full field" />
      </div>
      <div>
        <label htmlFor="wl-note" className="mb-1 block text-sm font-bold">Anything we should know? <span className="font-normal text-muted">(optional)</span></label>
        <input id="wl-note" name="note" maxLength={280} placeholder="Who sent you, favorite sport..." className="w-full field" />
      </div>
      <Msg state={state} />
      <button type="submit" disabled={pending} className="btn btn-secondary w-full">{pending ? "Joining..." : "Join the waitlist"}</button>
    </form>
  );
}

export function CreateBetaCodeForm() {
  const [state, action, pending] = useActionState(createBetaCodeAction, initial);
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-2" aria-label="Create a code">
      <div className="sm:col-span-2">
        <label htmlFor="bc-label" className="mb-1 block text-sm font-bold">Label</label>
        <input id="bc-label" name="label" maxLength={80} placeholder="e.g. Sunday crew" className="w-full field" />
      </div>
      <div>
        <label htmlFor="bc-max" className="mb-1 block text-sm font-bold">Max uses</label>
        <input id="bc-max" name="maxUses" type="number" min={1} max={10000} step={1} placeholder="Unlimited" className="w-full field" />
      </div>
      <div>
        <label htmlFor="bc-exp" className="mb-1 block text-sm font-bold">Expires (end of day, UTC)</label>
        <input id="bc-exp" name="expiresAt" type="date" className="w-full field" />
      </div>
      <div className="sm:col-span-2 space-y-2">
        <Msg state={state} />
        <button type="submit" disabled={pending} className="btn btn-primary">{pending ? "Creating..." : "Create code"}</button>
      </div>
    </form>
  );
}
