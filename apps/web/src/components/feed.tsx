import { achievementById } from "@alg/core";
import Link from "next/link";
import type { FeedItemView, SharedPickView } from "@/lib/types";
import { BetCard } from "./bet-card";
import { AchievementIcon } from "./icons";
import { ReactionBar } from "./reaction-bar";

export function FeedItemRow({ item, signedIn }: { item: FeedItemView; signedIn: boolean }) {
  const def = item.achievementId ? achievementById(item.achievementId) : undefined;
  return (
    <li className="rounded-lg border border-line bg-surface p-4" data-testid="feed-item">
      <div className="flex items-start gap-3">
        {def && item.achievementId && <AchievementIcon id={item.achievementId} tier={def.tier} />}
        <div className="min-w-0 flex-1">
          <p className="text-sm">
            <Link href={`/u/${encodeURIComponent(item.actorName)}`} className="font-medium hover:text-accent hover:underline">
              {item.actorName}
            </Link>{" "}
            {item.href ? (
              <Link href={item.href} className="hover:text-accent hover:underline">
                {item.headline}
              </Link>
            ) : (
              item.headline
            )}
          </p>
          {def && <p className="mt-0.5 text-xs text-muted">{def.description}</p>}
          <p className="mt-0.5 text-xs text-muted">{item.whenLabel} ET</p>
          <div className="mt-2">
            <ReactionBar targetType="activity" targetId={item.id} summary={item.reactions} signedIn={signedIn} />
          </div>
        </div>
      </div>
    </li>
  );
}

/** Open picks that people in your groups chose to share. Tail or fade them before the games start. */
export function SharedPicks({ picks, signedIn, heading = "Shared open picks" }: { picks: SharedPickView[]; signedIn: boolean; heading?: string }) {
  if (picks.length === 0) return null;
  return (
    <section aria-labelledby="shared-picks" className="space-y-3">
      <h2 id="shared-picks" className="text-sm font-semibold">
        {heading}
      </h2>
      <ul className="space-y-3">
        {picks.map((p) => (
          <div key={p.bet.id}>
            <p className="mb-1 text-xs text-muted">
              <Link href={`/u/${encodeURIComponent(p.bettorName)}`} className="hover:text-accent hover:underline">
                {p.bettorName}
              </Link>
              &apos;s open pick
            </p>
            <BetCard bet={p.bet} bettorName={p.bettorName} signedIn={signedIn} />
          </div>
        ))}
      </ul>
    </section>
  );
}
