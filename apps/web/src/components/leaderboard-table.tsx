import Link from "next/link";
import type { ScoreRow, SkillRowView } from "@/lib/types";

export const profitText = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n).toLocaleString("en-US")}`;

export const sharpnessText = (z: number) => {
  const r = Math.round(z * 10) / 10 + 0;
  return `${r > 0 ? "+" : r < 0 ? "\u2212" : ""}${Math.abs(r).toFixed(1)}`;
};
const pct = (x: number) => `${Math.round(x * 100)}%`;

const rowClass = (mine: boolean) => `border-b border-line last:border-0${mine ? " bg-accent/10" : ""}`;
const YouTag = () => <span className="ml-2 text-xs text-muted">(you)</span>;

export function LeaderboardTable({
  rows,
  ranked,
  caption,
  viewerId,
}: {
  rows: ScoreRow[];
  ranked: boolean;
  caption: string;
  viewerId?: string | null;
}) {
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
            <tr key={r.userId} className={rowClass(r.userId === viewerId)} aria-current={r.userId === viewerId ? "true" : undefined}>
              <td className="px-4 py-2 tabular-nums text-muted">{r.rank ?? "—"}</td>
              <td className="px-4 py-2">
                <Link href={`/u/${encodeURIComponent(r.displayName)}`} className="hover:text-accent hover:underline">
                  {r.displayName}
                </Link>
                {r.userId === viewerId && <YouTag />}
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

export function SkillTable({
  rows,
  ranked,
  caption,
  viewerId,
}: {
  rows: SkillRowView[];
  ranked: boolean;
  caption: string;
  viewerId?: string | null;
}) {
  return (
    <div className="overflow-x-auto rounded-lg border border-line bg-surface">
      <table className="w-full text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="text-left text-xs text-muted">
          <tr className="border-b border-line">
            <th scope="col" className="px-4 py-2 w-16">{ranked ? "Rank" : ""}</th>
            <th scope="col" className="px-4 py-2">Player</th>
            <th scope="col" className="px-4 py-2 text-right">Sharpness</th>
            <th scope="col" className="px-4 py-2 text-right">Hit rate vs market</th>
            <th scope="col" className="px-4 py-2 text-right">Graded legs</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr>
              <td colSpan={5} className="px-4 py-4 text-center text-muted">No players here yet.</td>
            </tr>
          )}
          {rows.map((r) => (
            <tr key={r.userId} className={rowClass(r.userId === viewerId)} aria-current={r.userId === viewerId ? "true" : undefined}>
              <td className="px-4 py-2 tabular-nums text-muted">{r.rank ?? "—"}</td>
              <td className="px-4 py-2">
                <Link href={`/u/${encodeURIComponent(r.displayName)}`} className="hover:text-accent hover:underline">
                  {r.displayName}
                </Link>
                {r.userId === viewerId && <YouTag />}
              </td>
              <td className={`px-4 py-2 text-right tabular-nums ${r.z >= 0 ? "text-accent" : "text-red-300"}`}>
                {r.n === 0 ? "—" : sharpnessText(r.z)}
              </td>
              <td className="px-4 py-2 text-right tabular-nums">
                {r.n === 0 ? "—" : `Hit rate ${pct(r.hitRate)} vs market ${pct(r.marketRate)}`}
              </td>
              <td className="px-4 py-2 text-right tabular-nums">{r.n}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
