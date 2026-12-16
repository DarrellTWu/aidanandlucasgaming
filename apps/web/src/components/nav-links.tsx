"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { NAV_ITEMS, isNavActive, type NavIcon } from "@/lib/nav";

function Icon({ name }: { name: NavIcon }) {
  const p = { fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  return (
    <svg viewBox="0 0 24 24" className="h-6 w-6" aria-hidden="true" focusable="false" {...p}>
      {name === "board" && <path d="M4 5h16v14H4zM4 10h16M9 10v9" />}
      {name === "play" && <path d="M8 5l11 7-11 7z" />}
      {name === "leaders" && <path d="M7 4h10v5a5 5 0 0 1-10 0zM7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3M12 14v4M8.5 20h7" />}
      {name === "social" && <path d="M4 6h16v10H9l-5 4zM8 10h8" />}
      {name === "me" && <path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20a7.5 7.5 0 0 1 15 0" />}
    </svg>
  );
}

/** Desktop top-nav pills (variant "top") or mobile bottom-bar items (variant "bottom"). */
export function NavLinks({ variant, meHref }: { variant: "top" | "bottom"; meHref?: string }) {
  const pathname = usePathname();
  if (variant === "top") {
    return (
      <ul className="flex flex-wrap gap-1.5">
        {NAV_ITEMS.map((n) => {
          const active = isNavActive(n.id, pathname, meHref);
          return (
            <li key={n.id}>
              <Link
                href={n.href}
                aria-current={active ? "page" : undefined}
                className={`inline-flex min-h-11 items-center rounded-full px-4 font-display text-[15px] font-semibold ${
                  active ? "bg-yellow text-ink" : "text-white hover:bg-white/15"
                }`}
              >
                {n.label}
              </Link>
            </li>
          );
        })}
      </ul>
    );
  }
  return (
    <ul className="grid h-16 grid-cols-5 gap-1 px-1.5 py-1">
      {NAV_ITEMS.map((n) => {
        const active = isNavActive(n.id, pathname, meHref);
        return (
          <li key={n.id} className="flex">
            <Link
              href={n.href}
              aria-current={active ? "page" : undefined}
              className={`flex flex-1 flex-col items-center justify-center gap-0.5 rounded-row font-display text-[11px] font-semibold ${
                active ? "border-3 border-line bg-yellow text-ink" : "border-3 border-transparent text-ink"
              }`}
            >
              <Icon name={n.icon} />
              {n.mobileLabel}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
