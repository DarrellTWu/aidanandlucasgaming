"use client";

import { useActionState, useState, useTransition } from "react";
import { createGroupAction, joinGroupAction, leaveGroupAction, type GroupFormState } from "@/app/actions";

const button = "rounded-md bg-accent px-4 py-2 text-sm font-semibold text-bg disabled:opacity-50";

export function CreateGroupForm() {
  const [state, action, pending] = useActionState<GroupFormState, FormData>(createGroupAction, {});
  return (
    <form action={action} className="space-y-2">
      <label htmlFor="name" className="block text-sm">Group name</label>
      <div className="flex gap-2">
        <input
          id="name"
          name="name"
          required
          maxLength={40}
          defaultValue={state.values?.name}
          placeholder="e.g. Sunday crew"
          className="min-w-0 flex-1 rounded-md border border-line bg-bg px-3 py-2 text-sm"
        />
        <button type="submit" disabled={pending} className={button}>{pending ? "Creating..." : "Create group"}</button>
      </div>
      <p role="alert" className="min-h-5 text-sm text-red-400">{state.error}</p>
    </form>
  );
}

export function JoinGroupButton({ code }: { code: string }) {
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  return (
    <div>
      <button
        type="button"
        disabled={pending}
        className={button}
        onClick={() =>
          start(async () => {
            const res = await joinGroupAction(code);
            if (res && "error" in res) setError(res.error);
          })
        }
      >
        {pending ? "Joining..." : "Join group"}
      </button>
      <p role="alert" className="mt-2 min-h-5 text-sm text-red-400">{error}</p>
    </div>
  );
}

export function LeaveGroupButton({ groupId }: { groupId: string }) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => {
        if (window.confirm("Leave this group?")) start(() => leaveGroupAction(groupId));
      }}
      className="rounded-md border border-line px-3 py-1.5 text-sm text-muted hover:bg-surface-2 hover:text-ink disabled:opacity-50"
    >
      {pending ? "Leaving..." : "Leave group"}
    </button>
  );
}
