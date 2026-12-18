import Link from "next/link";
import type { LevelProgress } from "@alg/core";

/** Level + XP bar for the nav. Compact on mobile (level chip and a short bar); the numbers show from `sm`. Links to the Locker. */
export function XpBar({ progress }: { progress: LevelProgress }) {
  const { level, into, needed, fraction } = progress;
  const pct = Math.round(fraction * 100);
  const label = `Level ${level}, ${into} of ${needed} XP to level ${level + 1}`;
  return (
    <Link
      href="/me/locker"
      data-testid="xp-bar"
      aria-label={label}
      className="flex h-[46px] shrink-0 items-center gap-1.5 rounded-full border-3 border-line bg-surface px-2 text-ink no-underline sm:gap-2 sm:px-3"
    >
      <span data-testid="xp-level" className="grid size-7 place-items-center rounded-full border-2 border-line bg-yellow font-display text-sm font-bold leading-none">{level}</span>
      <span className="flex w-9 flex-col gap-0.5 sm:w-24">
        <span className="xp-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="XP to next level">
          <span className="xp-fill block" data-empty={pct === 0} style={{ width: `${pct}%` }} />
        </span>
        <span className="sr-only text-[10px] font-extrabold leading-none sm:not-sr-only sm:text-[11px]" data-testid="xp-text">
          {`${into} / ${needed} XP`}
        </span>
      </span>
    </Link>
  );
}
