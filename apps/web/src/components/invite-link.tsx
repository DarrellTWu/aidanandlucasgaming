"use client";

import { useState, useSyncExternalStore } from "react";

const origin = () => window.location.origin;
const subscribe = () => () => {};

export function InviteLink({ code }: { code: string }) {
  const base = useSyncExternalStore(subscribe, origin, () => "");
  const url = `${base}/join/${code}`;
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setState("copied");
    } catch {
      setState("failed");
    }
    setTimeout(() => setState("idle"), 2000);
  }
  return (
    <div className="flex items-center gap-2">
      <input
        readOnly
        aria-label="Invite link"
        value={url}
        onFocus={(e) => e.currentTarget.select()}
        className="min-w-0 flex-1 rounded-md border border-line bg-bg px-3 py-2 text-sm"
      />
      <button type="button" onClick={copy} className="shrink-0 rounded-md bg-accent px-3 py-2 text-sm font-semibold text-bg">
        <span aria-live="polite">{state === "copied" ? "Copied" : state === "failed" ? "Copy failed" : "Copy link"}</span>
      </button>
    </div>
  );
}
