import Link from "next/link";
import { FeedItemRow, SharedPicks } from "@/components/feed";
import { SocialTabs } from "@/components/social-tabs";
import { getFeed } from "@/lib/data";

export const dynamic = "force-dynamic";
export const metadata = { title: "Feed" };

export default async function FeedPage({ searchParams }: { searchParams: Promise<{ cursor?: string }> }) {
  const { cursor } = await searchParams;
  const feed = await getFeed(typeof cursor === "string" ? cursor : undefined);
  if (!feed) {
    return (
      <div className="space-y-3">
        <h1 className="text-3xl">Social</h1>
        <SocialTabs active="feed" />
        <p className="text-sm text-muted">
          <Link href="/sign-in?next=%2Ffeed" className="text-accent underline">Sign in</Link> to see results from people you follow and your groups.
        </p>
      </div>
    );
  }
  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-3xl">Social</h1>
        <p className="mt-1 text-sm text-muted">
          Settled results from people you follow and the members of your groups. Open picks stay private unless a friend chooses to share them.
        </p>
      </header>
      <SocialTabs active="feed" />

      <SharedPicks picks={feed.sharedPicks} signedIn />

      <section aria-labelledby="recent-activity" className="space-y-3">
        <h2 id="recent-activity" className="text-xl">
          Recent activity
        </h2>
        {feed.items.length === 0 ? (
          <p className="rounded-panel border-3 border-line bg-surface shadow-btn p-4 text-sm text-muted">
            Nothing here yet. Follow players from their profile page, or <Link href="/groups" className="text-accent underline">join a group</Link>.
            Big wins, duel results, tournament finishes, badges and new members show up as they happen.
          </p>
        ) : (
          <ul className="space-y-3">
            {feed.items.map((item) => (
              <FeedItemRow key={item.id} item={item} signedIn />
            ))}
          </ul>
        )}
        {feed.nextCursor && (
          <Link href={`/feed?cursor=${encodeURIComponent(feed.nextCursor)}`} className="inline-block btn btn-secondary btn-sm">
            Older activity
          </Link>
        )}
        {cursor && (
          <Link href="/feed" className="ml-3 text-sm text-accent hover:underline">
            Back to newest
          </Link>
        )}
      </section>
    </div>
  );
}
