"use client";

import { useActionState } from "react";
import { signInAction, signUpAction, type AuthFormState } from "@/app/actions";
import { Field } from "./auth-form";

const initial: AuthFormState = {};
const button =
  "w-full btn btn-primary";

function ErrorText({ error }: { error?: string }) {
  return (
    <p role="alert" className="min-h-5 empty:hidden text-sm text-danger">
      {error}
    </p>
  );
}

export function SignUpForm({ invite, gated = false, betaCode }: { invite?: string; gated?: boolean; betaCode?: string }) {
  const [state, action, pending] = useActionState(signUpAction, initial);
  return (
    <form action={action} className="space-y-4">
      {invite && <input type="hidden" name="invite" value={invite} />}
      {gated && (
        <Field
          id="betaCode"
          label="Invite code"
          defaultValue={state.values?.betaCode ?? betaCode}
          required={!invite}
          uppercase
          autoComplete="off"
          maxLength={40}
          help={invite ? "Optional: your friend's group invite already gets you in." : "From the beta invite you were sent, e.g. ABCD-EFGH."}
        />
      )}
      <Field id="displayName" defaultValue={state.values?.displayName} label="Display name" autoComplete="nickname" minLength={3} maxLength={20} pattern="[A-Za-z0-9_]{3,20}" help="3-20 letters, numbers or underscores. Shown on the leaderboard." />
      <Field id="email" defaultValue={state.values?.email} label="Email" type="email" autoComplete="email" />
      <Field id="password" label="Password" type="password" autoComplete="new-password" minLength={8} />
      <div className="flex items-start gap-2">
        <input id="age" name="age" type="checkbox" required defaultChecked={state.values?.age} className="mt-1 size-4" />
        <label htmlFor="age" className="text-sm">I am 18 or older</label>
      </div>
      <ErrorText error={state.error} />
      <button type="submit" disabled={pending} className={button}>
        {pending ? "Creating..." : "Create account"}
      </button>
    </form>
  );
}

export function SignInForm({ next }: { next?: string }) {
  const [state, action, pending] = useActionState(signInAction, initial);
  return (
    <form action={action} className="space-y-4">
      {next && <input type="hidden" name="next" value={next} />}
      <Field id="email" defaultValue={state.values?.email} label="Email" type="email" autoComplete="email" />
      <Field id="password" label="Password" type="password" autoComplete="current-password" />
      <ErrorText error={state.error} />
      <button type="submit" disabled={pending} className={button}>
        {pending ? "Signing in..." : "Sign in"}
      </button>
    </form>
  );
}
