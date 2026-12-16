import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BetCard } from "@/components/bet-card";
import { SharedPicks } from "@/components/feed";
import { FollowButton } from "@/components/follow-button";
import { AchievementIcon } from "@/components/icons";
import { SharePicksToggle } from "@/components/share-picks-toggle";
import { profitText } from "@/components/leaderboard-table";
import { getProfile } from "@/lib/data";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ displayName: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { displayName } = await params;
  return { title: `${decodeURIComponent(displayName)} (profile)` };
}

export default async function ProfilePage({ params }: Props) {
  const { displayName } = await params;
  const p = await getProfile(decodeURIComponent(displayName));
  if (!p) notFound();
  const { won, lost, push } = p.record;
  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">{p.displayName}</h1>
          <p className="mt-1 text-sm text-muted tabular-nums" data-testid="follow-counts">
            <span data-testid="followers">{p.followers}</span> {p.followers === 1 ? "follower" : "followers"} &middot;{" "}
            <span data-testid="following">{p.following}</span> following
          </p>
          {p.isSelf && <p className="mt-1 text-sm text-muted">This is how other players see you. Open bets stay private unless you share them below.</p>}
        </div>
        {!p.isSelf && p.signedIn && <FollowButton userId={p.userId} displayName={p.displayName} initialFollowing={p.isFollowing} />}
        {!p.isSelf && !p.signedIn && (
          <Link href={`/sign-in?next=${encodeURIComponent(`/u/${p.displayName}`)}`} className="rounded-md border border-line px-3 py-1.5 text-sm text-muted hover:text-ink">
            Sign in to follow
          </Link>
        )}
      </header>

      {p.isSelf && p.shareOpenPicks !== null && <SharePicksToggle initial={p.shareOpenPicks} />}

      <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        <Stat label={`${p.seasonLabel} profit`} value={p.profit === null ? "—" : `${profitText(p.profit)} coins`} />
        <Stat label="Season rank" value={p.rank === null ? "Unranked" : `#${p.rank}`} />
        <Stat label="Record (W-L-P)" value={`${won}-${lost}-${push}`} />
        <Stat label="Settled this season" value={String(p.seasonSettledBets)} />
      </dl>

      <section aria-labelledby="badges" className="space-y-3">
        <h2 id="badges" className="text-sm font-semibold">
          Badges{p.isSelf ? ` (${p.achievements.filter((a) => a.earned).length} of ${p.achievements.length})` : ""}
        </h2>
        {p.achievements.length === 0 ? (
          <p className="text-sm text-muted">No badges yet.</p>
        ) : (
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {p.achievements.map((a) => (
              <li
                key={a.id}
                data-testid={a.earned ? "badge-earned" : "badge-locked"}
                className={`flex items-center gap-3 rounded-lg border border-line bg-surface p-3 ${a.earned ? "" : "opacity-60"}`}
              >
                <AchievementIcon id={a.id} tier={a.tier} earned={a.earned} />
                <div className="min-w-0">
                  <div className="text-sm font-medium">
                    {a.name} <span className="text-xs capitalize text-muted">{a.tier}</span>
                  </div>
                  <div className="text-xs text-muted">{a.description}</div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {p.recapSeasons.length > 0 && (
        <section aria-labelledby="recaps" className="space-y-2">
          <h2 id="recaps" className="text-sm font-semibold">Season recaps</h2>
          <ul className="flex flex-wrap gap-2">
            {p.recapSeasons.map((r) => (
              <li key={r.id}>
                <Link
                  href={`/u/${encodeURIComponent(p.displayName)}/recap/${r.id}`}
                  className="rounded-full border border-line bg-surface px-3 py-1 text-sm hover:bg-surface-2"
                >
                  {r.label}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="duels" className="space-y-3">
        <h2 id="duels" className="text-sm font-semibold">Contests</h2>
        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          <Stat label="Duel rating" value={`${p.duel.rating} \u00b7 ${p.duel.tier}`} />
          <Stat label="Duel record (W-L-D)" value={`${p.duel.wins}-${p.duel.losses}-${p.duel.draws}`} />
        </dl>
        {p.tournamentFinishes.length > 0 && (
          <ul className="divide-y divide-line rounded-lg border border-line bg-surface text-sm">
            {p.tournamentFinishes.map((f) => (
              <li key={f.contestId} className="flex items-center justify-between px-4 py-2">
                <Link href={`/contests/${f.contestId}`} className="hover:text-accent hover:underline">{f.name}</Link>
                <span className="text-xs text-muted tabular-nums">
                  {f.finalRank === null ? "Did not play" : `Finished #${f.finalRank} of ${f.entrants}`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {p.isSelf && p.friendsBroughtIn !== null && (
        <p className="rounded-lg border border-line bg-surface p-4 text-sm">
          Friends you&apos;ve brought in: <strong className="tabular-nums">{p.friendsBroughtIn}</strong>
          <span className="block text-xs text-muted">
            Thanks for growing the circle. Invite friends from any of your <Link href="/groups" className="text-accent underline">groups</Link>.
          </span>
        </p>
      )}

      {!p.isSelf && p.signedIn && (
        <section aria-labelledby="common">
          <h2 id="common" className="mb-2 text-sm font-semibold">Groups in common</h2>
          {p.commonGroups.length === 0 ? (
            <p className="text-sm text-muted">None yet.</p>
          ) : (
            <ul className="flex flex-wrap gap-2">
              {p.commonGroups.map((g) => (
                <li key={g.id}>
                  <Link href={`/groups/${g.id}`} className="rounded-full border border-line bg-surface px-3 py-1 text-sm hover:bg-surface-2">
                    {g.name}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <SharedPicks picks={p.sharedPicks} signedIn={p.signedIn} heading={`${p.displayName}'s open picks (shared with your groups)`} />

      <section aria-labelledby="recent">
        <h2 id="recent" className="mb-2 text-sm font-semibold">Recent settled bets</h2>
        {p.recent.length === 0 ? (
          <p className="text-sm text-muted">No settled bets yet.</p>
        ) : (
          <ul className="space-y-3">
            {p.recent.map((b) => (
              <BetCard key={b.id} bet={b} signedIn={p.signedIn} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-line bg-surface p-3">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="mt-0.5 font-medium tabular-nums">{value}</dd>
    </div>
  );
}
