import Link from "next/link";
import { CONTEST_BANKROLL } from "@alg/core";
import { formatCoins } from "@/lib/coins";
import { ContestTabs, TournamentCard } from "@/components/contest-cards";
import { getTournamentLobby } from "@/lib/data";

export const metadata = { title: "Tournaments" };
export const dynamic = "force-dynamic";

export default async function TournamentsPage() {
  const lobby = await getTournamentLobby();
  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-xl font-semibold">Contests</h1>
        <p className="mt-1 text-sm text-muted">
          Free to enter, with a separate {formatCoins(CONTEST_BANKROLL)}-coin bankroll for each contest. Your season wallet is never touched.
        </p>
      </header>
      <ContestTabs active="tournaments" />

      <section aria-labelledby="featured">
        <h2 id="featured" className="mb-2 text-sm font-semibold">Featured tournaments</h2>
        {lobby.featured.length === 0 ? (
          <p className="text-sm text-muted">No featured tournaments are scheduled right now.</p>
        ) : (
          <ul className="space-y-2">{lobby.featured.map((c) => <TournamentCard key={c.id} c={c} signedIn={lobby.signedIn} />)}</ul>
        )}
      </section>

      <section aria-labelledby="groups">
        <h2 id="groups" className="mb-2 text-sm font-semibold">Group tournaments</h2>
        {lobby.group.length === 0 ? (
          <p className="text-sm text-muted">
            None yet. Start one from a <Link href="/groups" className="text-accent underline">group</Link> page.
          </p>
        ) : (
          <ul className="space-y-2">{lobby.group.map((c) => <TournamentCard key={c.id} c={c} signedIn={lobby.signedIn} />)}</ul>
        )}
      </section>

      <section aria-labelledby="mine">
        <h2 id="mine" className="mb-2 text-sm font-semibold">My tournaments</h2>
        {!lobby.signedIn ? (
          <p className="text-sm text-muted">
            <Link href="/sign-in?next=%2Fcontests" className="text-accent underline">Sign in</Link> to join tournaments.
          </p>
        ) : lobby.mine.length === 0 ? (
          <p className="text-sm text-muted">You haven&apos;t entered any tournaments yet.</p>
        ) : (
          <ul className="space-y-2">
            {lobby.mine.map((c) => <TournamentCard key={c.id} c={c} signedIn />)}
          </ul>
        )}
      </section>
    </div>
  );
}
