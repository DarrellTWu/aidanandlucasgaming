import { DAILY_ALLOWANCE } from "@alg/core";
import Link from "next/link";

const links = [
  { href: "/", label: "Board" },
  { href: "/bets", label: "My Bets" },
  { href: "/leaderboard", label: "Leaderboard" },
];

export function NavBar({ balance }: { balance: number }) {
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-bg/95 backdrop-blur">
      <nav aria-label="Main" className="mx-auto flex max-w-6xl items-center gap-4 px-4 py-3">
        <Link href="/" className="shrink-0 text-sm font-semibold tracking-tight text-ink">
          <span className="sm:hidden">A&amp;L</span><span className="hidden sm:inline">Aidan &amp; Lucas <span className="text-accent">Gaming</span></span>
        </Link>
        <ul className="flex flex-1 items-center gap-1 overflow-x-auto text-sm">
          {links.map((l) => (
            <li key={l.href}>
              <Link href={l.href} className="whitespace-nowrap rounded-md px-2 py-1.5 text-muted hover:bg-surface hover:text-ink">
                {l.label}
              </Link>
            </li>
          ))}
        </ul>
        <div className="shrink-0 text-right">
          <div
            className="rounded-full border border-line bg-surface px-3 py-1 text-sm tabular-nums"
            aria-label={`Balance: ${balance.toLocaleString("en-US")} coins`}
          >
            {balance.toLocaleString("en-US")} <span className="text-muted">coins</span>
          </div>
          <p className="mt-0.5 text-[11px] text-muted">+{DAILY_ALLOWANCE.toLocaleString("en-US")} coins every day</p>
        </div>
      </nav>
    </header>
  );
}
