import Link from "next/link";
import { ChallengeCard, ContestTabs, DuelCard } from "@/components/contest-cards";
import { ChallengeForm } from "@/components/contest-forms";
import { getDuelsHub } from "@/lib/data";

export const metadata = { title: "Duels" };
export const dynamic = "force-dynamic";

export default async function DuelsPage() {
  const hub = await getDuelsHub();
  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-xl font-semibold">Contests</h1>
        <p className="mt-1 text-sm text-muted">
          Head-to-head: same 1,000 contest coins each, best final bankroll wins. Free to play, separate from your season wallet.
        </p>
      </header>
      <ContestTabs active="duels" />

      {!hub ? (
        <p className="text-sm text-muted">
          <Link href="/sign-in?next=%2Fcontests%2Fduels" className="text-accent underline">Sign in</Link> to challenge a friend or take an open challenge.
        </p>
      ) : (
        <>
          <section aria-labelledby="rating" className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
            <div className="rounded-lg border border-line bg-surface p-3">
              <div className="text-xs text-muted">Duel rating</div>
              <div className="mt-0.5 font-medium tabular-nums" data-testid="duel-rating">{hub.rating} &middot; {hub.tier}</div>
            </div>
            <div className="rounded-lg border border-line bg-surface p-3">
              <div className="text-xs text-muted">Record (W-L-D)</div>
              <div className="mt-0.5 font-medium tabular-nums">{hub.record.wins}-{hub.record.losses}-{hub.record.draws}</div>
            </div>
          </section>

          {hub.incoming.length > 0 && (
            <section aria-labelledby="incoming">
              <h2 id="incoming" className="mb-2 text-sm font-semibold">Challenges for you</h2>
              <ul className="space-y-2">{hub.incoming.map((c) => <ChallengeCard key={c.id} c={c} mode="incoming" />)}</ul>
            </section>
          )}

          <section aria-labelledby="active">
            <h2 id="active" className="mb-2 text-sm font-semibold">Active duels</h2>
            {hub.active.length === 0 ? (
              <p className="text-sm text-muted">No active duels.</p>
            ) : (
              <ul className="space-y-2">{hub.active.map((d) => <DuelCard key={d.id} d={d} />)}</ul>
            )}
          </section>

          {hub.waiting.length > 0 && (
            <section aria-labelledby="waiting">
              <h2 id="waiting" className="mb-2 text-sm font-semibold">Waiting for an answer</h2>
              <ul className="space-y-2">{hub.waiting.map((c) => <ChallengeCard key={c.id} c={c} mode="waiting" />)}</ul>
            </section>
          )}

          <section aria-labelledby="open">
            <h2 id="open" className="mb-2 text-sm font-semibold">Open challenges</h2>
            <p className="mb-2 text-xs text-muted">Closest rating to yours first.</p>
            {hub.open.length === 0 ? (
              <p className="text-sm text-muted">No open challenges right now.</p>
            ) : (
              <ul className="space-y-2">{hub.open.map((c) => <ChallengeCard key={c.id} c={c} mode="open" />)}</ul>
            )}
          </section>

          <section aria-labelledby="challenge" className="rounded-lg border border-line bg-surface p-4">
            <h2 id="challenge" className="mb-3 text-sm font-semibold">Challenge someone</h2>
            <ChallengeForm />
          </section>

          {hub.recent.length > 0 && (
            <section aria-labelledby="recent">
              <h2 id="recent" className="mb-2 text-sm font-semibold">Recent results</h2>
              <ul className="space-y-2">{hub.recent.map((d) => <DuelCard key={d.id} d={d} />)}</ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}
