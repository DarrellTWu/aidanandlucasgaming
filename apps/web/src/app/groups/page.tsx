import Link from "next/link";
import { CreateGroupForm } from "@/components/group-forms";
import { SocialTabs } from "@/components/social-tabs";
import { getMyGroups, getViewer } from "@/lib/data";

export const metadata = { title: "Groups" };
export const dynamic = "force-dynamic";

export default async function GroupsPage() {
  const viewer = await getViewer();
  if (!viewer) {
    return (
      <div>
        <h1 className="mb-4 text-3xl">Social</h1>
        <SocialTabs active="groups" />
        <p className="text-sm text-muted">
          <Link href="/sign-in?next=%2Fgroups" className="text-accent underline">Sign in</Link> to create or join a private group.
        </p>
      </div>
    );
  }
  const groups = await getMyGroups();
  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-3xl">Social</h1>
        <p className="mt-1 text-sm text-muted">
          Private leagues with their own leaderboard. Invite friends with a link and see who&apos;s best in your circle.
        </p>
      </header>
      <SocialTabs active="groups" />
      <section aria-labelledby="mine">
        <h2 id="mine" className="mb-2 text-xl">My groups ({groups.length})</h2>
        {groups.length === 0 ? (
          <p className="text-sm text-muted">You&apos;re not in any groups yet.</p>
        ) : (
          <ul className="space-y-2">
            {groups.map((g) => (
              <li key={g.id}>
                <Link href={`/groups/${g.id}`} className="flex items-center justify-between rounded-panel border-3 border-line bg-surface shadow-btn p-4 text-sm hover:bg-surface-2">
                  <span className="font-bold">{g.name}</span>
                  <span className="text-xs text-muted">{g.memberCount} {g.memberCount === 1 ? "member" : "members"}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-labelledby="create" className="rounded-panel border-3 border-line bg-surface shadow-btn p-4">
        <h2 id="create" className="mb-2 text-xl">Create a group</h2>
        <CreateGroupForm />
      </section>
    </div>
  );
}
