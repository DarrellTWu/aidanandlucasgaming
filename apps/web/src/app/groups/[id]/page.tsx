import Link from "next/link";
import { CONTEST_BANKROLL, GROUP_BOARD_PREVIEW_SIZE } from "@alg/core";
import { formatCoins } from "@/lib/coins";
import { notFound } from "next/navigation";
import { InviteLink } from "@/components/invite-link";
import { LeaveGroupButton } from "@/components/group-forms";
import { TournamentCard } from "@/components/contest-cards";
import { GroupTournamentForm } from "@/components/contest-forms";
import { LeaderboardTable } from "@/components/leaderboard-table";
import { PoolCard } from "@/components/pool-cards";
import { GroupPoolForm } from "@/components/pool-forms";
import { leaderboardHref } from "@/lib/leaderboard-params";
import { getGroupPools } from "@/lib/pool-data";
import { SharedPicks } from "@/components/feed";
import { getGroupPage, getGroupSharedPicks } from "@/lib/data";

export const dynamic = "force-dynamic";
export const metadata = { title: "Group" };

export default async function GroupPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const group = await getGroupPage(id);
  if (!group) notFound();
  const lb = group.leaderboard;
  const pools = await getGroupPools(group.id);
  const sharedPicks = await getGroupSharedPicks(group.id);
  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold">{group.name}</h1>
          <p className="mt-1 text-sm text-muted">{lb.periodLabel} season &middot; {group.members.length} {group.members.length === 1 ? "member" : "members"}</p>
        </div>
        <LeaveGroupButton groupId={group.id} />
      </header>

      <section aria-labelledby="invite" className="rounded-lg border border-line bg-surface p-4">
        <h2 id="invite" className="mb-2 text-sm font-semibold">Invite friends</h2>
        <InviteLink code={group.inviteCode} />
        <p className="mt-2 text-xs text-muted">Anyone with this link can join. Up to 500 members.</p>
      </section>

      <SharedPicks picks={sharedPicks} signedIn heading="Open picks shared in this group" />

      <section aria-labelledby="ranked">
        <div className="mb-2 flex items-baseline justify-between gap-2">
          <h2 id="ranked" className="text-sm font-semibold">Top of the leaderboard</h2>
          <Link
            href={leaderboardHref({ scope: { kind: "group", groupId: group.id } })}
            className="text-xs text-accent hover:underline"
          >
            Full leaderboards
          </Link>
        </div>
        <LeaderboardTable
          rows={lb.ranked.slice(0, GROUP_BOARD_PREVIEW_SIZE)}
          ranked
          caption={`Top ${GROUP_BOARD_PREVIEW_SIZE} members of ${group.name}`}
          viewerId={group.viewerId}
        />
        {lb.unranked.length > 0 && (
          <p className="mt-2 text-xs text-muted">
            {lb.unranked.length} {lb.unranked.length === 1 ? "member is" : "members are"} unranked (fewer than {lb.minRequired} settled bets).
          </p>
        )}
      </section>

      <section aria-labelledby="tournaments">
        <h2 id="tournaments" className="mb-2 text-sm font-semibold">Tournaments</h2>
        {group.tournaments.length === 0 ? (
          <p className="mb-3 text-sm text-muted">No tournaments yet. Members can enter for free with a separate {formatCoins(CONTEST_BANKROLL)}-coin bankroll.</p>
        ) : (
          <ul className="mb-3 space-y-2">
            {group.tournaments.map((t) => (
              <TournamentCard key={t.id} c={t} signedIn />
            ))}
          </ul>
        )}
        <div className="rounded-lg border border-line bg-surface p-4">
          <h3 className="mb-3 text-sm font-medium">Create a tournament</h3>
          <GroupTournamentForm groupId={group.id} />
        </div>
      </section>

      <section aria-labelledby="pools">
        <h2 id="pools" className="mb-2 text-sm font-semibold">Pools</h2>
        {pools.length === 0 ? (
          <p className="mb-3 text-sm text-muted">No pools yet. Survivor, pick&apos;em and prop pick&apos;em are free to enter, with no coins at stake.</p>
        ) : (
          <ul className="mb-3 space-y-2">
            {pools.map((p) => (
              <PoolCard key={p.id} p={p} signedIn />
            ))}
          </ul>
        )}
        <div className="rounded-lg border border-line bg-surface p-4">
          <h3 className="mb-3 text-sm font-medium">Create a pool</h3>
          <GroupPoolForm groupId={group.id} />
        </div>
      </section>

      <section aria-labelledby="members">
        <h2 id="members" className="mb-2 text-sm font-semibold">Members</h2>
        <ul className="divide-y divide-line rounded-lg border border-line bg-surface text-sm">
          {group.members.map((m) => (
            <li key={m.userId} className="flex items-center justify-between px-4 py-2">
              <Link href={`/u/${encodeURIComponent(m.displayName)}`} className="hover:text-accent hover:underline">
                {m.displayName}
              </Link>
              {m.isOwner && <span className="text-xs text-muted">Owner</span>}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
