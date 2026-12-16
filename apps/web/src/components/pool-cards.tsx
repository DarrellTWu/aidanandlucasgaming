import Link from "next/link";
import type { PoolCardView } from "@/lib/pool-data";

export function PoolCard({ p, signedIn }: { p: PoolCardView; signedIn: boolean }) {
  const canJoin = (p.status === "open" || p.status === "live") && !p.entered;
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-surface p-4">
      <div className="min-w-0">
        <Link href={`/pools/${p.id}`} className="font-medium hover:text-accent hover:underline">{p.name}</Link>
        <p className="mt-0.5 text-xs text-muted">
          {p.groupName ? `${p.groupName} · ` : ""}{p.kindLabel} &middot; {p.league} &middot; {p.windowLabel}
        </p>
        <p className="text-xs text-muted">
          {p.statusLabel} &middot; {p.entrants} {p.entrants === 1 ? "entrant" : "entrants"}
        </p>
      </div>
      {p.entered || (canJoin && signedIn) ? (
        <Link href={`/pools/${p.id}`} className="rounded-md border border-line px-3 py-2 text-sm text-muted hover:bg-surface-2 hover:text-ink">
          {p.entered ? "Entered" : "View"}
        </Link>
      ) : null}
    </li>
  );
}
