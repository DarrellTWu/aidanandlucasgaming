"use client";

import { REACTION_KINDS, REACTION_LABEL, type ReactionKind, type ReactionTarget } from "@alg/core";
import { useState, useTransition } from "react";
import { reactAction } from "@/app/social-actions";
import type { ReactionSummaryView } from "@/lib/types";
import { ReactionIcon } from "./icons";

/** Fixed icon set (fire, clap, laugh, ice). One reaction per person; tap yours again to remove it. */
export function ReactionBar({
  targetType,
  targetId,
  summary,
  signedIn,
}: {
  targetType: ReactionTarget;
  targetId: string;
  summary: ReactionSummaryView;
  signedIn: boolean;
}) {
  const [state, setState] = useState(summary);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function pick(kind: ReactionKind) {
    if (!signedIn || pending) return;
    const prev = state;
    const counts = { ...prev.counts };
    if (prev.mine) counts[prev.mine]--;
    const mine = prev.mine === kind ? null : kind;
    if (mine) counts[mine]++;
    setState({ counts, mine });
    setError(null);
    startTransition(async () => {
      const res = await reactAction({ targetType, targetId, kind });
      if (!res.ok) {
        setState(prev);
        setError(res.error);
      }
    });
  }

  return (
    <div>
      <div role="group" aria-label="Reactions" className="flex flex-wrap items-center gap-1.5">
        {REACTION_KINDS.map((kind) => {
          const active = state.mine === kind;
          return (
            <button
              key={kind}
              type="button"
              onClick={() => pick(kind)}
              disabled={!signedIn}
              aria-pressed={active}
              aria-label={`${REACTION_LABEL[kind]}, ${state.counts[kind]}`}
              title={signedIn ? REACTION_LABEL[kind] : "Sign in to react"}
              className={`inline-flex min-h-8 items-center gap-1 rounded-full border px-2.5 py-1 text-xs tabular-nums transition-colors disabled:cursor-default ${
                active ? "border-accent bg-accent/15 text-accent" : "border-line bg-surface-2 text-muted hover:text-ink disabled:hover:text-muted"
              }`}
            >
              <ReactionIcon kind={kind} />
              <span>{state.counts[kind]}</span>
            </button>
          );
        })}
      </div>
      {error && (
        <p role="alert" className="mt-1 text-xs text-red-400">
          {error}
        </p>
      )}
    </div>
  );
}
