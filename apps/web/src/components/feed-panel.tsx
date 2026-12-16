import Link from "next/link";
import type { FeedItemView } from "@/lib/types";

/** Compact "what friends are doing" panel for the board. Settled info only. */
export function FeedPanel({ items }: { items: FeedItemView[] }) {
  return (
    <section aria-labelledby="feed-panel" className="rounded-lg border border-line bg-surface p-4">
      <div className="mb-2 flex items-center justify-between">
        <h2 id="feed-panel" className="text-sm font-semibold">
          Friends&apos; activity
        </h2>
        <Link href="/feed" className="text-xs text-accent hover:underline">
          Open feed
        </Link>
      </div>
      {items.length === 0 ? (
        <p className="text-sm text-muted">
          Nothing yet. Follow players from their profiles or <Link href="/groups" className="text-accent underline">join a group</Link> to see results here.
        </p>
      ) : (
        <ul className="divide-y divide-line text-sm">
          {items.map((i) => (
            <li key={i.id} className="py-1.5">
              <Link href={`/u/${encodeURIComponent(i.actorName)}`} className="font-medium hover:text-accent hover:underline">
                {i.actorName}
              </Link>{" "}
              <span className="text-muted">{i.headline}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
