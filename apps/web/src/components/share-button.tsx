"use client";

import { useState } from "react";

const btn = "rounded-md border border-line px-2.5 py-1 text-xs text-muted hover:bg-surface-2 hover:text-ink";

/** Copies (or natively shares, where available) a link to a path on this site. */
export function ShareButton({ path, title, label = "Share" }: { path: string; title: string; label?: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  async function onClick() {
    const url = new URL(path, window.location.origin).toString();
    try {
      if (typeof navigator.share === "function") {
        await navigator.share({ title, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setState("copied");
    } catch (e) {
      if ((e as Error)?.name === "AbortError") return; // user dismissed the share sheet
      setState("failed");
    }
    setTimeout(() => setState("idle"), 2000);
  }
  return (
    <button type="button" onClick={onClick} className={btn}>
      <span aria-live="polite">{state === "copied" ? "Link copied" : state === "failed" ? "Copy failed" : label}</span>
    </button>
  );
}
