"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export function MobileTabLinks({ links }: { links: { href: string; label: string }[] }) {
  const pathname = usePathname();
  return (
    <ul className="grid h-14 grid-flow-col auto-cols-fr text-sm">
      {links.map((l) => {
        const active = l.href === "/" ? pathname === "/" : pathname === l.href || pathname.startsWith(`${l.href}/`);
        return (
          <li key={l.href} className="flex">
            <Link
              href={l.href}
              aria-current={active ? "page" : undefined}
              className={`flex flex-1 items-center justify-center whitespace-nowrap px-0.5 text-[11px] hover:text-ink sm:px-2 sm:text-sm ${
                active ? "font-semibold text-accent" : "text-muted"
              }`}
            >
              {l.label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
