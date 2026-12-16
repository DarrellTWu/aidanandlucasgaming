// Healthy-play UI that renders on the server (ADR 0010): the "Your play" summary, the daily reminder
// banner and the one-time reality-check card. Copy is plain and calm: no guilt, no countdowns.
import Link from "next/link";
import { REALITY_CHECK_LOSS_COINS, minutesFromSeconds } from "@alg/core";
import type { PlayWeekSummary } from "@alg/db";
import { dismissRealityCheckAction, dismissReminderAction } from "@/app/health-actions";
import { formatCoins } from "@/lib/coins";
import { getRealityCheck, getReminder } from "@/lib/health-data";
import { profitText } from "./leaderboard-table";
import { Stat } from "./profile-parts";

/** "45 min", "1 h 20 min", "2 h". */
export function durationText(seconds: number): string {
  const m = minutesFromSeconds(seconds);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r === 0 ? `${h} h` : `${h} h ${r} min`;
}


export function PlaySummary({ summary }: { summary: PlayWeekSummary }) {
  return (
    <div className="space-y-3">
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <Stat label="Time on site (approx.)" value={durationText(summary.activeSeconds)} />
        <Stat label="Today (approx.)" value={durationText(summary.todaySeconds)} />
        <Stat label="Bets placed" value={formatCoins(summary.betsPlaced)} />
        <Stat label="Coins staked" value={formatCoins(summary.coinsStaked)} />
        <Stat label="Net, settled bets" value={`${profitText(summary.net)} coins`} />
      </dl>
      <p className="text-sm font-bold text-muted">
        This week so far (Monday to Sunday, New York time), on {summary.daysActive} {summary.daysActive === 1 ? "day" : "days"}. Time is estimated from
        our own page activity and bets are season bets; nothing is sent to third parties. These are just numbers for you to look at, whatever they say.
      </p>
    </div>
  );
}

/** Shown once per day after the player's own time reminder is reached; dismissible. */
export async function ReminderBanner() {
  const reminder = await getReminder();
  if (!reminder) return null;
  return (
    <aside
      role="status"
      aria-label="Time reminder"
      data-testid="time-reminder"
      className="mb-6 flex flex-wrap items-center gap-3 rounded-panel border-3 border-line bg-surface-2 p-3 shadow-btn"
    >
      <p className="min-w-0 flex-1 text-[15px] font-bold">
        You&apos;ve played about {reminder.minutes} minutes today. Want to take a break?
      </p>
      <div className="flex flex-wrap gap-2">
        <Link href="/me#limits" className="btn btn-yellow btn-sm">Take a break</Link>
        <form action={dismissReminderAction}>
          <button type="submit" className="btn btn-secondary btn-sm">Dismiss</button>
        </form>
      </div>
    </aside>
  );
}

/** One calm card after a hard day: the week so far and a link to limits. Never a prompt to bet again. */
export async function RealityCheckCard() {
  const check = await getRealityCheck();
  if (!check) return null;
  const { summary } = check;
  return (
    <section aria-labelledby="reality-check" data-testid="reality-check" className="card space-y-3 !bg-surface-2 p-4">
      <h2 id="reality-check" className="text-xl">A tougher day</h2>
      <p className="text-[15px] font-bold">
        Settled bets today are down by more than {formatCoins(REALITY_CHECK_LOSS_COINS)} coins. That happens to everyone, and it&apos;s all play money.
        Here is your week so far, if it helps to look at it.
      </p>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Time on site (approx.)" value={durationText(summary.activeSeconds)} />
        <Stat label="Bets placed" value={formatCoins(summary.betsPlaced)} />
        <Stat label="Coins staked" value={formatCoins(summary.coinsStaked)} />
        <Stat label="Net, settled bets" value={`${profitText(summary.net)} coins`} />
      </dl>
      <div className="flex flex-wrap gap-2">
        <Link href="/me#limits" className="btn btn-yellow btn-sm">Review my limits</Link>
        <form action={dismissRealityCheckAction}>
          <button type="submit" className="btn btn-secondary btn-sm">Got it</button>
        </form>
      </div>
    </section>
  );
}
