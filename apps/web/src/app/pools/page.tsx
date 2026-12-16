import Link from "next/link";
import { ContestTabs } from "@/components/contest-cards";
import { PoolCard } from "@/components/pool-cards";
import { getPoolLobby } from "@/lib/pool-data";

export const metadata = { title: "Pools" };
export const dynamic = "force-dynamic";

export default async function PoolsPage() {
  const lobby = await getPoolLobby();
  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-3xl">Pools</h1>
        <p className="mt-1 text-sm text-muted">
          Survivor, pick&apos;em and prop pick&apos;em. Free to enter, no coins at stake: just your picks against everyone else&apos;s.
        </p>
      </header>
      <ContestTabs active="pools" />

      <section aria-labelledby="featured">
        <h2 id="featured" className="mb-2 text-xl">Featured pools</h2>
        {lobby.featured.length === 0 ? (
          <p className="text-sm text-muted">No featured pools right now. They appear when the next games are on the board.</p>
        ) : (
          <ul className="space-y-2">{lobby.featured.map((p) => <PoolCard key={p.id} p={p} signedIn={lobby.signedIn} />)}</ul>
        )}
      </section>

      <section aria-labelledby="groups">
        <h2 id="groups" className="mb-2 text-xl">Group pools</h2>
        {lobby.group.length === 0 ? (
          <p className="text-sm text-muted">
            None yet. Start one from a <Link href="/groups" className="text-accent underline">group</Link> page.
          </p>
        ) : (
          <ul className="space-y-2">{lobby.group.map((p) => <PoolCard key={p.id} p={p} signedIn={lobby.signedIn} />)}</ul>
        )}
      </section>

      <section aria-labelledby="mine">
        <h2 id="mine" className="mb-2 text-xl">My pools</h2>
        {!lobby.signedIn ? (
          <p className="text-sm text-muted">
            <Link href="/sign-in?next=%2Fpools" className="text-accent underline">Sign in</Link> to join pools.
          </p>
        ) : lobby.mine.length === 0 ? (
          <p className="text-sm text-muted">You haven&apos;t joined any pools yet.</p>
        ) : (
          <ul className="space-y-2">{lobby.mine.map((p) => <PoolCard key={p.id} p={p} signedIn />)}</ul>
        )}
      </section>
    </div>
  );
}
