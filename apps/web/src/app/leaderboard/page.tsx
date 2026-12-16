import { getLeaderboard } from "@/lib/data";
import { LeaderboardTable as Table } from "@/components/leaderboard-table";

export const dynamic = "force-dynamic";

export default async function LeaderboardPage() {
  const lb = await getLeaderboard();
  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-xl font-semibold">Leaderboard</h1>
        <p className="mt-1 text-sm text-muted">{lb.seasonLabel} season</p>
      </header>
      <p className="rounded-lg border border-line bg-surface p-4 text-sm text-muted">
        Profit = balance + open stakes &minus; coins granted. Coins granted include the 10,000 you start the month with and
        the 1,000 added each day, so everyone is measured against the same allowance and daily coins never count as
        winnings. You need at least {lb.minSettledBets} settled bets to be ranked. Every month is a fresh start.
      </p>
      <section aria-labelledby="ranked">
        <h2 id="ranked" className="mb-2 text-sm font-semibold">Ranked</h2>
        <Table rows={lb.ranked} ranked caption="Ranked players this season" />
      </section>
      {lb.unranked.length > 0 && (
        <section aria-labelledby="unranked">
          <h2 id="unranked" className="mb-2 text-sm font-semibold">
            Unranked (fewer than {lb.minSettledBets} settled bets)
          </h2>
          <Table rows={lb.unranked} ranked={false} caption="Unranked players this season" />
        </section>
      )}
    </div>
  );
}
