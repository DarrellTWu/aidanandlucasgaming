import { DAILY_ALLOWANCE } from "@alg/core";
import Link from "next/link";
import { NavLinks } from "./nav-links";
import { XpBar } from "./xp-bar";
import type { LevelProgress } from "@alg/core";
import { signOutAction } from "@/app/actions";
import type { Viewer } from "@/lib/data";

function CoinIcon() {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 16 16" className="shrink-0">
      <circle cx="8" cy="8" r="6.5" fill="none" stroke="#1b1340" strokeWidth="1.6" />
      <circle cx="8" cy="8" r="2.4" fill="#1b1340" />
    </svg>
  );
}

/** Bell with the unread count. Server-rendered: the count refreshes whenever the layout does (navigation, actions). */
export function NotificationBell({ unread }: { unread: number }) {
  const label = unread > 0 ? `Notifications, ${unread} unread` : "Notifications";
  return (
    <Link
      href="/notifications"
      aria-label={label}
      data-testid="notification-bell"
      className="relative inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white hover:bg-white/15"
    >
      <svg viewBox="0 0 24 24" className="h-6 w-6" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        <path d="M6 17V11a6 6 0 0 1 12 0v6l2 2H4zM10 21a2 2 0 0 0 4 0" />
      </svg>
      {unread > 0 && (
        <span
          data-testid="notification-count"
          aria-hidden="true"
          className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full border-2 border-line bg-pink px-1 text-[11px] font-bold leading-none text-ink tabular-nums"
        >
          {unread > 9 ? "9+" : unread}
        </span>
      )}
    </Link>
  );
}

export function NavBar({ viewer, balance, unread = 0, progress = null }: { viewer: Viewer | null; balance: number | null; unread?: number; progress?: LevelProgress | null }) {
  const meHref = viewer ? `/u/${encodeURIComponent(viewer.displayName)}` : undefined;
  return (
    <header className="on-purple sticky top-0 z-30 border-b-3 border-line bg-purple">
      <div className="mx-auto flex max-w-[1380px] flex-wrap items-center gap-x-5 gap-y-1 px-4 py-2 sm:px-8">
        <Link href="/" className="flex shrink-0 items-center gap-2.5 font-display text-xl font-bold text-white">
          <span aria-hidden="true" className="inline-flex h-9 w-9 items-center justify-center rounded-[30%] border-3 border-line bg-yellow text-xs tracking-tight text-ink">A&amp;L</span>
          <span className="hidden sm:inline">Aidan &amp; Lucas Gaming</span>
          <span className="sr-only sm:hidden">Aidan &amp; Lucas Gaming home</span>
        </Link>
        <nav aria-label="Main" className="hidden sm:block">
          <NavLinks variant="top" meHref={meHref} />
        </nav>
        {viewer && balance !== null ? (
          <div className="ml-auto flex items-center gap-1.5 sm:gap-3">
            {progress && <XpBar progress={progress} />}
            <NotificationBell unread={unread} />
            <span className="hidden -rotate-2 rounded-[10px] border-3 border-line bg-pink px-3 py-1 text-[13px] font-bold text-ink lg:inline-block">
              +{DAILY_ALLOWANCE.toLocaleString("en-US")} coins every day
            </span>
            <span
              className="flex h-[46px] items-center gap-2 rounded-full border-3 border-line bg-surface px-3.5 font-display text-lg font-bold text-ink"
              role="status"
              aria-label={`Balance: ${balance.toLocaleString("en-US")} coins`}
            >
              <CoinIcon />
              <span className="tabular-nums">{balance.toLocaleString("en-US")}</span>
              <span className="sr-only"> coins</span>
            </span>
            <form action={signOutAction} className="hidden sm:block">
              <button type="submit" className="inline-flex min-h-11 items-center rounded-full px-3 text-sm font-bold text-white underline-offset-2 hover:underline">
                Sign out
              </button>
            </form>
          </div>
        ) : (
          <div className="ml-auto flex items-center gap-2">
            <Link href="/sign-in" className="inline-flex min-h-11 items-center rounded-full px-3 text-sm font-bold text-white underline-offset-2 hover:underline">
              Sign in
            </Link>
            <Link href="/sign-up" className="btn btn-yellow btn-sm">
              Sign up
            </Link>
          </div>
        )}
      </div>
    </header>
  );
}

/** Fixed bottom bar for small screens (the same five destinations as the top nav). */
export function MobileTabBar({ viewer }: { viewer: Viewer | null }) {
  const meHref = viewer ? `/u/${encodeURIComponent(viewer.displayName)}` : undefined;
  return (
    <nav
      aria-label="Sections"
      className="fixed inset-x-0 bottom-0 z-40 border-t-3 border-line bg-surface pb-[env(safe-area-inset-bottom)] sm:hidden"
    >
      <NavLinks variant="bottom" meHref={meHref} />
    </nav>
  );
}
