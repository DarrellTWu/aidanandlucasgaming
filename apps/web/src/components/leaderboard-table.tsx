import Link from "next/link";
import type { LeaderboardRow } from "@/lib/types";

export const profitText = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n).toLocaleString("en-US")}`;

export function LeaderboardTable({ rows, ranked, caption }: { rows: LeaderboardRow[]; ranked: boolean; caption: string }) {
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
              <td className="px-4 py-2">
                <Link href={`/u/${encodeURIComponent(r.displayName)}`} className="hover:text-accent hover:underline">
                  {r.displayName}
                </Link>
              </td>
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
