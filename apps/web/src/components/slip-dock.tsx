"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

/** Pages where nobody builds a bet: the desktop slip column is dropped so the page gets the full width. */
const NO_SLIP = ["/me", "/u", "/notifications", "/learn", "/welcome"];
const hidesSlip = (path: string) => NO_SLIP.some((p) => path === p || path.startsWith(`${p}/`));

/** The desktop bet-slip column (hidden below lg by CSS; not rendered at all on non-betting pages). */
export function SlipDock({ children }: { children: ReactNode }) {
  const path = usePathname();
  if (hidesSlip(path ?? "")) return null;
  return (
    <aside className="hidden w-[380px] shrink-0 self-stretch lg:block" aria-label="Bet slip">
      {children}
    </aside>
  );
}
