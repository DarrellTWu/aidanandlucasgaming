"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { setSharePicksAction } from "@/app/social-actions";

export function SharePicksToggle({ initial }: { initial: boolean }) {
  const router = useRouter();
  const [on, setOn] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function change(next: boolean) {
    setOn(next);
    setError(null);
    startTransition(async () => {
      const res = await setSharePicksAction(next);
      if (!res.ok) {
        setOn(!next);
        setError(res.error ?? "Could not save.");
      } else {
        router.refresh();
      }
    });
  }

  return (
    <div className="rounded-panel border-3 border-line bg-surface shadow-btn p-4">
      <label className="flex items-start gap-3 text-sm">
        <input
          type="checkbox"
          checked={on}
          disabled={pending}
          onChange={(e) => change(e.target.checked)}
          className="mt-0.5 h-4 w-4 accent-accent"
        />
        <span>
          <span className="font-bold">Share my open picks with friends (group members)</span>
          <span className="mt-0.5 block text-xs text-muted">
            Off by default. When on, people you share a group with can see your open bets and tail or fade them. You can turn it off any time.
          </span>
        </span>
      </label>
      {error && (
        <p role="alert" className="mt-2 text-xs text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
