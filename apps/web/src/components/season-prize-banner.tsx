import Link from "next/link";
import { SEASON_PRIZE } from "@alg/core";

/** Celebratory season-prize banner (Arcade style). The ticket is CSS shapes plus a decorative emoji. */
export function SeasonPrizeBanner({ compact = false, linkToBoard = false, className = "" }: { compact?: boolean; linkToBoard?: boolean; className?: string }) {
  return (
    <section
      aria-label="Season prize"
      className={`on-purple relative overflow-hidden rounded-card border-3 border-line bg-purple text-white shadow-card ${compact ? "p-3.5" : "p-4 sm:p-5"} ${className}`}
    >
      <span aria-hidden="true" className="absolute -right-7 -top-7 h-16 w-16 rounded-full border-3 border-line bg-pink" />
      <span aria-hidden="true" className="absolute -bottom-7 right-8 h-12 w-12 rotate-12 border-3 border-line bg-teal" />
      <div className="relative flex items-center gap-3.5">
        {/* ticket */}
        <div aria-hidden="true" className={`relative flex shrink-0 -rotate-6 items-center justify-center border-3 border-line bg-yellow text-ink ${compact ? "h-14 w-[76px]" : "h-16 w-24"} rounded-[12px]`}>
          <span className="absolute -left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 rounded-full border-3 border-line bg-purple" />
          <span className="absolute -right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 rounded-full border-3 border-line bg-purple" />
          <span className="absolute inset-y-1.5 left-[62%] border-l-2 border-dashed border-line/60" />
          <span className="-ml-3 text-2xl">🏆</span>
        </div>
        <div className="min-w-0 pr-6">
          <p className="text-xs font-extrabold uppercase tracking-wide text-yellow">Season prize</p>
          <h2 className={`font-display leading-tight text-white ${compact ? "text-lg" : "text-2xl"}`}>
            {SEASON_PRIZE.headline}
          </h2>
          <p className="mt-0.5 text-xs font-bold text-white/90">{SEASON_PRIZE.fine}</p>
          {linkToBoard && (
            <Link href="/leaderboard" className="mt-1 inline-block text-sm font-extrabold text-yellow underline underline-offset-2">
              See the season race
            </Link>
          )}
        </div>
      </div>
    </section>
  );
}
