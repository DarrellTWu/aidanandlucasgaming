import { getUpcomingBoard } from "@/lib/data";
import { GameRow } from "@/components/game-row";

export default async function BoardPage() {
  const board = await getUpcomingBoard();
  return (
    <div className="space-y-10">
      <header>
        <h1 className="text-xl font-semibold">Board</h1>
        <p className="mt-1 text-sm text-muted">Tap odds to add or remove a pick. One pick per game.</p>
      </header>
      {board.map((league) => (
        <section key={league.league} aria-labelledby={`league-${league.league}`}>
          <h2 id={`league-${league.league}`} className="mb-4 border-b border-line pb-2 text-lg font-semibold">
            {league.league}
          </h2>
          <div className="space-y-6">
            {league.days.map((day) => (
              <div key={day.dateLabel}>
                <h3 className="mb-2 text-sm font-medium text-muted">{day.dateLabel}</h3>
                <div className="space-y-3">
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
