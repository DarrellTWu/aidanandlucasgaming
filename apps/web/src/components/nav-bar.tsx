import { DAILY_ALLOWANCE } from "@alg/core";
import Link from "next/link";
import { signOutAction } from "@/app/actions";
import type { Viewer } from "@/lib/data";

// Single source of truth for page links. Rendered in the top bar on sm+ and in the
// bottom tab bar below sm, so adding a link here shows it in both places.
export const links = [
  { href: "/", label: "Board" },
  { href: "/bets", label: "My Bets" },
  { href: "/leaderboard", label: "Leaderboard" },
  { href: "/groups", label: "Groups" },
];

export function NavBar({ viewer, balance }: { viewer: Viewer | null; balance: number | null }) {
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-bg/95 backdrop-blur">
      <nav aria-label="Main" className="mx-auto flex max-w-6xl items-center gap-4 px-4 py-3">
        <Link href="/" className="shrink-0 text-sm font-semibold tracking-tight text-ink">
          <span className="sm:hidden">A&amp;L</span><span className="hidden sm:inline">Aidan &amp; Lucas <span className="text-accent">Gaming</span></span>
        </Link>
        <ul className="hidden flex-1 items-center gap-1 text-sm sm:flex">
          {links.map((l) => (
            <li key={l.href}>
              <Link href={l.href} className="whitespace-nowrap rounded-md px-2 py-1.5 text-muted hover:bg-surface hover:text-ink">
                {l.label}
              </Link>
            </li>
          ))}
        </ul>
        {viewer && balance !== null ? (
          <div className="ml-auto flex shrink-0 items-center gap-3">
            <div className="text-right">
              <div
                className="rounded-full border border-line bg-surface px-3 py-1 text-sm tabular-nums"
                aria-label={`Balance: ${balance.toLocaleString("en-US")} coins`}
              >
                {balance.toLocaleString("en-US")} <span className="text-muted">coins</span>
              </div>
              <p className="mt-0.5 text-[11px] text-muted">+{DAILY_ALLOWANCE.toLocaleString("en-US")} coins every day</p>
            </div>
            <form action={signOutAction} className="text-xs">
              <span className="mr-2 hidden text-muted sm:inline">{viewer.displayName}</span>
              <button type="submit" className="rounded-md px-2 py-1.5 text-muted hover:bg-surface hover:text-ink">
                Sign out
              </button>
            </form>
          </div>
        ) : (
          <div className="ml-auto flex shrink-0 items-center gap-2 text-sm">
            <Link href="/sign-in" className="rounded-md px-2 py-1.5 text-muted hover:bg-surface hover:text-ink">
              Sign in
            </Link>
            <Link href="/sign-up" className="rounded-md bg-accent px-3 py-1.5 font-semibold text-bg">
              Sign up
            </Link>
          </div>
        )}
      </nav>
    </header>
  );
}

/** Fixed bottom tab bar for small screens. Hidden from sm up, where the top bar shows the links. */
export function MobileTabBar() {
  return (
    <nav
      aria-label="Sections"
      className="fixed inset-x-0 bottom-0 z-40 h-14 border-t border-line bg-bg/95 backdrop-blur sm:hidden"
    >
      <ul className="grid h-full grid-flow-col auto-cols-fr text-sm">
        {links.map((l) => (
          <li key={l.href} className="flex">
            <Link
              href={l.href}
              className="flex flex-1 items-center justify-center whitespace-nowrap px-2 text-muted hover:text-ink"
            >
              {l.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
