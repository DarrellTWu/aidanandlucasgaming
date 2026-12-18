"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";
import { withRef } from "@/lib/share-cards";

/** The signed-in viewer's display name: shared links carry `?ref=<name>` so friends who sign up credit them (recognition + a little XP only). */
const ShareRefContext = createContext<string | null>(null);
export const ShareRefProvider = ShareRefContext.Provider;

type Variant = "secondary" | "primary" | "yellow";
const VARIANT: Record<Variant, string> = { secondary: "btn btn-secondary btn-sm", primary: "btn btn-primary btn-sm", yellow: "btn btn-yellow btn-sm" };

/**
 * Natively shares (Web Share API, where available) or copies a link to a path on this site, with a toast.
 * Pass `refName` to override the viewer's name from context. Use `variant` for celebratory moments.
 */
export function ShareButton({
  path,
  title,
  text,
  label = "Share",
  variant = "secondary",
  refName,
  className = "",
}: {
  path: string;
  title: string;
  text?: string;
  label?: string;
  variant?: Variant;
  refName?: string | null;
  className?: string;
}) {
  const viewer = useContext(ShareRefContext);
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  async function onClick() {
    const url = new URL(withRef(path, refName === undefined ? viewer : refName), window.location.origin).toString();
    try {
      if (typeof navigator.share === "function") {
        await navigator.share({ title, text, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setState("copied");
    } catch (e) {
      if ((e as Error)?.name === "AbortError") return; // user dismissed the share sheet
      setState("failed");
    }
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setState("idle"), 2200);
  }
  return (
    <>
      <button type="button" onClick={onClick} className={`${VARIANT[variant]} ${className}`} data-testid="share-button">
        {state === "copied" ? "Link copied" : state === "failed" ? "Copy failed" : label}
      </button>
      {/* Toast: the live region is always mounted so screen readers announce the change. */}
      <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-24 z-50 flex justify-center lg:bottom-8">
        {state !== "idle" && (
          <span data-testid="share-toast" className="rounded-chip border-3 border-line bg-ink px-4 py-2 font-display text-sm font-bold text-white shadow-btn">
            {state === "copied" ? "Link copied. Paste it anywhere." : "Could not copy the link."}
          </span>
        )}
      </div>
    </>
  );
}
