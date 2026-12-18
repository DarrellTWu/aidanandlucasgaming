import Link from "next/link";
import { formatCoins } from "@/lib/coins";
import type { SeasonStandingView } from "@/lib/data";

const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${formatCoins(Math.abs(n))}`;

/** "Your standing" on the season profit board. Plain, calm text: no countdown styling. */
export function StandingCard({ standing, className = "" }: { standing: SeasonStandingView; className?: string }) {
  const { rank, fieldSize, profit, settledBets, minRequired, next, daysLeft } = standing;
  const need = Math.max(0, minRequired - settledBets);
  const lineName = (n: number) => (n === 1 ? "#1" : `top ${n}`);
  return (
    <section aria-label="Your standing" className={`card flex flex-col justify-between gap-2 p-3.5 sm:p-5 ${className}`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-extrabold uppercase tracking-wide text-accent">Your standing</p>
          {rank !== null ? (
            <p className="font-display text-3xl leading-tight sm:text-4xl">
              #{rank.toLocaleString("en-US")} <span className="text-base font-bold text-muted">of {fieldSize.toLocaleString("en-US")}</span>
            </p>
          ) : (
            <p className="font-display text-xl leading-tight">Unranked</p>
          )}
        </div>
        <div className="text-right">
          <p className="text-xs font-extrabold uppercase tracking-wide text-muted">Season profit</p>
          <p className={`font-display text-xl font-bold tabular-nums ${profit >= 0 ? "text-accent" : "text-danger"}`}>{signed(profit)}</p>
        </div>
      </div>
      <p className="text-sm font-bold">
        {rank === null
          ? `Settle ${need} more ${need === 1 ? "bet" : "bets"} to get ranked.`
          : rank === 1
            ? "You lead the season. Keep it up!"
            : next
              ? next.gap === 0
                ? `Tied with the ${lineName(next.line)} line. One more win moves you up.`
                : `${formatCoins(next.gap)} coins to ${lineName(next.line)}.`
              : ""}
      </p>
      <div className="flex items-center justify-between gap-2 text-sm font-bold text-muted">
        <span>{daysLeft === 1 ? "Last day of the season" : `${daysLeft} days left in the season`}</span>
        <Link href="/leaderboard" className="font-extrabold text-accent underline underline-offset-2">Leaderboards</Link>
      </div>
    </section>
  );
}
