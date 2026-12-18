import Link from "next/link";
import { CONTEST_BANKROLL, GROUP_BOARD_PREVIEW_SIZE, SEASON_START_BANKROLL } from "@alg/core";
import { ButtonLink } from "@/components/ui";
import { formatCoins } from "@/lib/coins";
import { notFound } from "next/navigation";
import { InviteLink } from "@/components/invite-link";
import { LeaveGroupButton } from "@/components/group-forms";
import { TournamentCard } from "@/components/contest-cards";
import { GroupTournamentForm } from "@/components/contest-forms";
import { CompetitionCard } from "@/components/competition-cards";
import { BracketForm, LeagueForm } from "@/components/competition-forms";
import { getBracketFormOptions, getGroupCompetitions, getLeagueFormOptions } from "@/lib/bracket-data";
import { LeaderboardTable } from "@/components/leaderboard-table";
import { PoolCard } from "@/components/pool-cards";
import { GroupPoolForm } from "@/components/pool-forms";
import { leaderboardHref } from "@/lib/leaderboard-params";
import { getGroupPools } from "@/lib/pool-data";
import { SharedPicks } from "@/components/feed";
import { getGroupPage, getGroupSharedPicks } from "@/lib/data";

export const dynamic = "force-dynamic";
export const metadata = { title: "Group" };

export default async function GroupPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ welcome?: string | string[] }> }) {
  const { id } = await params;
  const { welcome } = await searchParams;
  const group = await getGroupPage(id);
  if (!group) notFound();
  const lb = group.leaderboard;
  const pools = await getGroupPools(group.id);
  const sharedPicks = await getGroupSharedPicks(group.id);
  const competitions = await getGroupCompetitions(group.id, group.viewerId);
  const bracketOptions = getBracketFormOptions();
  const leagueMonths = getLeagueFormOptions();
  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="text-3xl leading-tight">{group.name}</h1>
          <p className="mt-1 text-sm font-bold text-muted">{lb.periodLabel} season &middot; {group.members.length} {group.members.length === 1 ? "member" : "members"}</p>
        </div>
        <LeaveGroupButton groupId={group.id} />
      </header>

      {welcome === "1" && (
        <aside aria-label="Welcome" data-testid="group-welcome" className="panel flex flex-wrap items-center gap-3 !bg-surface-2 p-3 shadow-btn">
          <p className="min-w-0 flex-1 text-[15px] font-bold">
            Welcome! You&apos;re in {group.name} with {formatCoins(SEASON_START_BANKROLL)} coins for the season. New to odds?
          </p>
          <ButtonLink href="/learn/odds" variant="yellow" className="btn-sm">How odds work (60 sec)</ButtonLink>
        </aside>
      )}

      <section aria-labelledby="invite" className="card !bg-surface-2 p-4">
        <h2 id="invite" className="mb-3 text-xl">Invite friends</h2>
        <InviteLink code={group.inviteCode} />
        <p className="mt-2 text-xs text-muted">Anyone with this link can join. Up to 500 members.</p>
      </section>

      <SharedPicks picks={sharedPicks} signedIn heading="Open picks shared in this group" />

      <section aria-labelledby="ranked">
        <div className="mb-1 flex items-center justify-between gap-2">
          <h2 id="ranked" className="text-xl">Top of the leaderboard</h2>
          <Link
            href={leaderboardHref({ scope: { kind: "group", groupId: group.id } })}
            className="inline-flex min-h-11 items-center text-sm font-bold text-accent underline"
          >
            Full leaderboards
          </Link>
        </div>
        <LeaderboardTable
          podium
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
        <h2 id="tournaments" className="mb-3 text-xl">Tournaments</h2>
        {group.tournaments.length === 0 ? (
          <p className="mb-3 text-sm font-bold text-muted">No tournaments yet. Members can enter for free with a separate {formatCoins(CONTEST_BANKROLL)}-coin bankroll.</p>
        ) : (
          <ul className="mb-3 space-y-2">
            {group.tournaments.map((t) => (
              <TournamentCard key={t.id} c={t} signedIn />
            ))}
          </ul>
        )}
        <div className="card p-4">
          <h3 className="mb-3 text-lg">Create a tournament</h3>
          <GroupTournamentForm groupId={group.id} />
        </div>
      </section>

      <section aria-labelledby="brackets">
        <h2 id="brackets" className="mb-3 text-xl">Knockout brackets</h2>
        {competitions.brackets.length === 0 ? (
          <p className="mb-3 text-sm font-bold text-muted">No brackets yet. Four to sixteen members face off in daily (NBA) or weekly (NFL) duels; winners advance to a champion.</p>
        ) : (
          <ul className="mb-3 space-y-2">
            {competitions.brackets.map((c) => (
              <CompetitionCard key={c.id} c={c} />
            ))}
          </ul>
        )}
        <div className="card p-4">
          <h3 className="mb-3 text-lg">Create a bracket</h3>
          <BracketForm groupId={group.id} options={bracketOptions} idPrefix="gb" />
        </div>
      </section>

      <section aria-labelledby="leagues">
        <h2 id="leagues" className="mb-3 text-xl">Leagues</h2>
        {competitions.leagues.length === 0 ? (
          <p className="mb-3 text-sm font-bold text-muted">No leagues yet. A league runs a month of weekly duels between members, with standings and playoffs.</p>
        ) : (
          <ul className="mb-3 space-y-2">
            {competitions.leagues.map((c) => (
              <CompetitionCard key={c.id} c={c} />
            ))}
          </ul>
        )}
        {competitions.leagues.some((c) => c.status === "open" || c.status === "live") ? null : (
          <div className="card p-4">
            <h3 className="mb-3 text-lg">Start a league</h3>
            <LeagueForm groupId={group.id} months={leagueMonths} />
          </div>
        )}
      </section>

      <section aria-labelledby="pools">
        <h2 id="pools" className="mb-3 text-xl">Pools</h2>
        {pools.length === 0 ? (
          <p className="mb-3 text-sm font-bold text-muted">No pools yet. Survivor, pick&apos;em and prop pick&apos;em are free to enter, with no coins at stake.</p>
        ) : (
          <ul className="mb-3 space-y-2">
            {pools.map((p) => (
              <PoolCard key={p.id} p={p} signedIn />
            ))}
          </ul>
        )}
        <div className="card p-4">
          <h3 className="mb-3 text-lg">Create a pool</h3>
          <GroupPoolForm groupId={group.id} />
        </div>
      </section>

      <section aria-labelledby="members">
        <h2 id="members" className="mb-3 text-xl">Members</h2>
        <ul className="card divide-y-2 divide-line/15 overflow-hidden !p-0 text-sm">
          {group.members.map((m) => (
            <li key={m.userId} className="flex min-h-11 items-center justify-between px-4 py-2">
              <Link href={`/u/${encodeURIComponent(m.displayName)}`} className="font-bold hover:text-accent hover:underline">
                {m.displayName}
              </Link>
              {m.isOwner && <span className="chip">Owner</span>}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
