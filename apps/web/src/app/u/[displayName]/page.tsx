import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BetCard } from "@/components/bet-card";
import { SharedPicks } from "@/components/feed";
import { FollowButton } from "@/components/follow-button";
import { BadgeGrid, Stat, TrophyCase } from "@/components/profile-parts";
import { SharePicksToggle } from "@/components/share-picks-toggle";
import { profitText } from "@/components/leaderboard-table";
import { getProfile } from "@/lib/data";
import { FandomBadge, LevelChip, MainChip, PlayerAvatar } from "@/components/player-flair";
import { AchievementIcon } from "@/components/icons";
import { TierBadge } from "@/components/ui";
import { getFlair } from "@/lib/progress-data";
import { shareMetadata } from "@/lib/share-data";
import { ShareButton } from "@/components/share-button";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ displayName: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { displayName } = await params;
  const name = decodeURIComponent(displayName);
  const p = await getProfile(name);
  if (!p) return { title: `${name} (profile)` };
  const flair = (await getFlair([p.userId])).get(p.userId) ?? null;
  const bits = [
    flair ? `Level ${flair.level}` : null,
    flair?.title ?? null,
    flair?.main ? `main: ${flair.main}` : null,
    p.rank === null ? null : `${p.seasonLabel} rank #${p.rank}`,
    p.showcase.length > 0 ? `${p.showcase.length} showcase badge${p.showcase.length === 1 ? "" : "s"}` : null,
  ].filter(Boolean);
  const enc = encodeURIComponent(p.displayName);
  return shareMetadata({
    title: `${p.displayName} (player card)`,
    description: `${p.displayName} on Aidan & Lucas Gaming${bits.length ? `: ${bits.join(", ")}` : ""}. Play money only.`,
    ogPath: `/og/profile/${enc}`,
    path: `/u/${enc}`,
  });
}

export default async function ProfilePage({ params }: Props) {
  const { displayName } = await params;
  const p = await getProfile(decodeURIComponent(displayName));
  if (!p) notFound();
  const flair = (await getFlair([p.userId])).get(p.userId) ?? null;
  const { won, lost, push } = p.record;
  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 max-w-full items-start gap-3">
          <PlayerAvatar avatar={flair?.avatar ?? null} frame={flair?.frame} size={56} name={p.displayName} />
          <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="break-words text-2xl sm:text-3xl">{p.displayName}</h1>
            {flair && <LevelChip level={flair.level} />}
            {flair?.fandom.map((f) => <FandomBadge key={f.league} name={f.name} teamId={f.teamId} />)}
            {flair?.main && <MainChip league={flair.main} />}
          </div>
          {flair?.title && <p className="text-sm font-extrabold text-muted" data-testid="profile-title">{flair.title}</p>}
          <p className="mt-1 text-sm text-muted tabular-nums" data-testid="follow-counts">
            <span data-testid="followers">{p.followers}</span> {p.followers === 1 ? "follower" : "followers"} &middot;{" "}
            <span data-testid="following">{p.following}</span> following
          </p>
          {p.isSelf && <p className="mt-1 text-sm text-muted">This is how other players see you. Open bets stay private unless you share them below.</p>}
          </div>
        </div>
        <ShareButton path={`/u/${encodeURIComponent(p.displayName)}`} title={`${p.displayName} on Aidan & Lucas Gaming`} text={p.isSelf ? "Check out my player card" : `Check out ${p.displayName}'s player card`} label={p.isSelf ? "Share my card" : "Share"} variant={p.isSelf ? "yellow" : "secondary"} />
        {!p.isSelf && p.signedIn && <FollowButton userId={p.userId} displayName={p.displayName} initialFollowing={p.isFollowing} />}
        {!p.isSelf && !p.signedIn && (
          <Link href={`/sign-in?next=${encodeURIComponent(`/u/${p.displayName}`)}`} className="btn btn-secondary btn-sm">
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

      <section aria-labelledby="showcase" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="showcase" className="text-xl">Showcase</h2>
          {p.isSelf && <Link href="/me/achievements" className="text-sm font-extrabold text-accent underline">Choose what to pin</Link>}
        </div>
        {p.showcase.length === 0 ? (
          <p className="text-sm text-muted" data-testid="showcase-empty">
            {p.isSelf ? "Pin up to 3 of your best achievements here." : "Nothing pinned yet."}
          </p>
        ) : (
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-3" data-testid="showcase">
            {p.showcase.map((a) => (
              <li key={a.id} data-testid="showcase-item" data-achievement={a.id} className="flex items-center gap-3 rounded-panel border-3 border-line bg-surface p-3 shadow-btn">
                <AchievementIcon id={a.id} tier={a.tier} className="h-12 w-12 shrink-0" />
                <div className="min-w-0">
                  <div className="font-display text-base font-semibold leading-tight">{a.name}</div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs font-bold text-muted">
                    <TierBadge tier={a.tier} />
                    <span>{a.rarity}</span>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <TrophyCase trophies={p.trophies} isSelf={p.isSelf} />

      <section aria-labelledby="badges" className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="badges" className="text-xl">
            Badges ({p.achievements.filter((a) => a.earned).length} of {p.achievements.length})
          </h2>
          {p.isSelf && <Link href="/me/achievements" className="text-sm font-extrabold text-accent underline">See all achievements</Link>}
        </div>
        {p.achievements.some((a) => a.earned) ? (
          <BadgeGrid achievements={p.achievements.filter((a) => a.earned)} />
        ) : (
          <p className="text-sm text-muted">No badges yet.</p>
        )}
      </section>

      {p.recapSeasons.length > 0 && (
        <section aria-labelledby="recaps" className="space-y-2">
          <h2 id="recaps" className="text-xl">Season recaps</h2>
          <ul className="flex flex-wrap gap-2">
            {p.recapSeasons.map((r) => (
              <li key={r.id}>
                <Link
                  href={`/u/${encodeURIComponent(p.displayName)}/recap/${r.id}`}
                  className="inline-flex min-h-11 items-center rounded-full border-3 border-line bg-surface px-4 text-sm font-bold hover:bg-surface-2"
                >
                  {r.label}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="duels" className="space-y-3">
        <h2 id="duels" className="text-xl">Contests</h2>
        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          <Stat label="Duel rating" value={`${p.duel.rating} \u00b7 ${p.duel.tier}`} />
          <Stat label="Duel record (W-L-D)" value={`${p.duel.wins}-${p.duel.losses}-${p.duel.draws}`} />
        </dl>
        {p.tournamentFinishes.length > 0 && (
          <ul className="divide-y-3 divide-line rounded-panel border-3 border-line bg-surface shadow-btn text-sm">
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
        <p className="rounded-panel border-3 border-line bg-surface shadow-btn p-4 text-sm">
          Friends you&apos;ve brought in: <strong className="tabular-nums">{p.friendsBroughtIn}</strong>
          <span className="block text-xs text-muted">
            Thanks for growing the circle. Invite friends from any of your <Link href="/groups" className="text-accent underline">groups</Link>.
          </span>
        </p>
      )}

      {!p.isSelf && p.signedIn && (
        <section aria-labelledby="common">
          <h2 id="common" className="mb-2 text-xl">Groups in common</h2>
          {p.commonGroups.length === 0 ? (
            <p className="text-sm text-muted">None yet.</p>
          ) : (
            <ul className="flex flex-wrap gap-2">
              {p.commonGroups.map((g) => (
                <li key={g.id}>
                  <Link href={`/groups/${g.id}`} className="inline-flex min-h-11 items-center rounded-full border-3 border-line bg-surface px-4 text-sm font-bold hover:bg-surface-2">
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
        <h2 id="recent" className="mb-2 text-xl">Recent settled bets</h2>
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
