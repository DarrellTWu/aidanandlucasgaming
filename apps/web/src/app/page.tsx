import { getFeedPreview, getUpcomingBoard } from "@/lib/data";
import { FeedPanel } from "@/components/feed-panel";
import { GameRow } from "@/components/game-row";

export const dynamic = "force-dynamic";

export default async function BoardPage() {
  const [board, feed] = await Promise.all([getUpcomingBoard(), getFeedPreview()]);
  return (
    <div className="space-y-10">
      <header>
        <h1 className="text-4xl">Today&apos;s matchups</h1>
        <p className="mt-1 text-[15px] font-bold text-muted">Tap an odds button to build your parlay. One pick per game.</p>
      </header>
      {feed && <FeedPanel items={feed} />}
      {board.length === 0 && <p className="text-sm text-muted">No upcoming games right now. Check back soon.</p>}
      {board.map((league) => (
        <section key={league.league} aria-labelledby={`league-${league.league}`}>
          <h2 id={`league-${league.league}`} className="mb-4 inline-block rounded-full border-3 border-line bg-yellow px-4 py-1 text-xl">
            {league.league}
          </h2>
          <div className="space-y-6">
            {league.days.map((day) => (
              <div key={day.dateLabel}>
                <h3 className="mb-3 text-sm font-extrabold uppercase tracking-wide text-muted">{day.dateLabel}</h3>
                <div className="grid grid-cols-[repeat(auto-fill,minmax(min(340px,100%),1fr))] items-start gap-6">
                  {day.games.map((g) => (
                    <GameRow key={g.event.id} game={g} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
