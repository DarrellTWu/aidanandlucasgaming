import Link from "next/link";
import type { PoolCardView } from "@/lib/pool-data";

export function PoolCard({ p, signedIn }: { p: PoolCardView; signedIn: boolean }) {
  const canJoin = (p.status === "open" || p.status === "live") && !p.entered;
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 rounded-panel border-3 border-line bg-surface shadow-btn p-4">
      <div className="min-w-0">
        <Link href={`/pools/${p.id}`} className="font-bold hover:text-accent hover:underline">{p.name}</Link>
        <p className="mt-0.5 text-xs text-muted">
          {p.groupName ? `${p.groupName} · ` : ""}{p.kindLabel} &middot; {p.league} &middot; {p.windowLabel}
        </p>
        <p className="text-xs text-muted">
          {p.statusLabel} &middot; {p.entrants} {p.entrants === 1 ? "entrant" : "entrants"}
        </p>
      </div>
      {p.entered || (canJoin && signedIn) ? (
        <Link href={`/pools/${p.id}`} className="btn btn-secondary btn-sm">
          {p.entered ? "Entered" : "View"}
        </Link>
      ) : null}
    </li>
  );
}
