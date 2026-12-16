import Link from "next/link";
import { SocialTabs } from "@/components/social-tabs";
import { PageHeader } from "@/components/ui";
import { getMyFollowing, getViewer } from "@/lib/data";

export const metadata = { title: "Following" };
export const dynamic = "force-dynamic";

export default async function FollowingPage() {
  const viewer = await getViewer();
  const people = viewer ? await getMyFollowing() : [];
  return (
    <div>
      <PageHeader title="Social" sub="People you follow. Their settled results show up in your feed." />
      <SocialTabs active="following" />
      {!viewer ? (
        <p className="text-sm font-bold text-muted">
          <Link href="/sign-in?next=%2Fsocial%2Ffollowing" className="text-accent underline">Sign in</Link> to follow players.
        </p>
      ) : people.length === 0 ? (
        <p className="panel p-4 text-sm font-bold text-muted">You aren&apos;t following anyone yet. Open a player&apos;s profile from the leaderboard and tap Follow.</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {people.map((p) => (
            <li key={p.userId}>
              <Link href={`/u/${encodeURIComponent(p.displayName)}`} className="panel flex min-h-14 items-center gap-3 p-3 font-display text-lg font-semibold shadow-btn hover:bg-surface-2">
                <span aria-hidden="true" className="inline-flex h-10 w-10 items-center justify-center rounded-[30%] border-3 border-line bg-teal text-sm">
                  {p.displayName.slice(0, 2).toUpperCase()}
                </span>
                {p.displayName}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
