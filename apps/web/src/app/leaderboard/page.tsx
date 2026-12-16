import { getLeaderboard } from "@/lib/data";
import type { LeaderboardRow } from "@/lib/types";

const profitText = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n).toLocaleString("en-US")}`;

function Table({ rows, ranked, caption }: { rows: LeaderboardRow[]; ranked: boolean; caption: string }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-line bg-surface">
      <table className="w-full text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="text-left text-xs text-muted">
          <tr className="border-b border-line">
            <th scope="col" className="px-4 py-2 w-16">{ranked ? "Rank" : ""}</th>
            <th scope="col" className="px-4 py-2">Player</th>
            <th scope="col" className="px-4 py-2 text-right">Profit (coins)</th>
            <th scope="col" className="px-4 py-2 text-right">Settled bets</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr>
              <td colSpan={4} className="px-4 py-4 text-center text-muted">No players here yet.</td>
            </tr>
          )}
          {rows.map((r) => (
            <tr key={r.userId} className="border-b border-line last:border-0">
              <td className="px-4 py-2 tabular-nums text-muted">{r.rank ?? "—"}</td>
              <td className="px-4 py-2">{r.displayName}</td>
              <td className={`px-4 py-2 text-right tabular-nums ${r.profit >= 0 ? "text-accent" : "text-red-300"}`}>
                {profitText(r.profit)}
              </td>
              <td className="px-4 py-2 text-right tabular-nums">{r.settledBets}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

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
