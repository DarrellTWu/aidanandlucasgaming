import { getFeedPreview, getSeasonStanding, getUpcomingBoard } from "@/lib/data";
import { SeasonPrizeBanner } from "@/components/season-prize-banner";
import { StandingCard } from "@/components/standing-card";
import { FeedPanel } from "@/components/feed-panel";
import { GameRow } from "@/components/game-row";
import { BoardTabs } from "@/components/board-tabs";
import { LiveBoard } from "@/components/live-board";
import { getViewer } from "@/lib/data";
import { getProvider } from "@/server/provider";
import { listLiveBoard } from "@/server/bet-services";
import { RookieQuestsCard } from "@/components/rookie-quests";
import { getQuestCard, getTodayView } from "@/lib/progress-data";
import { MISSION_SLOTS } from "@alg/core";
import { ProgressStrip } from "@/components/progress-strip";
import { TodayPanel } from "@/components/today-panel";
import { RealityCheckCard } from "@/components/health-panels";

export const dynamic = "force-dynamic";

export default async function BoardPage() {
  const [board, feed, viewer] = await Promise.all([getUpcomingBoard(), getFeedPreview(), getViewer()]);
  const live = await listLiveBoard(getProvider(), new Date());
  const standing = await getSeasonStanding();
  const quests = await getQuestCard();
  const today = await getTodayView();
  return (
    <div className="space-y-6 sm:space-y-10">
      <header>
        <h1 className="text-3xl sm:text-4xl">Today&apos;s matchups</h1>
        <p className="mt-1 text-[15px] font-bold text-muted">Tap an odds button to build your parlay: one pick per game, or switch the slip to Same game to stack picks from one game.</p>
      </header>
      <div className={`grid items-stretch gap-3 sm:gap-4 ${standing ? "lg:grid-cols-2" : ""}`}>
        <SeasonPrizeBanner compact={standing !== null} linkToBoard />
        {standing && <StandingCard standing={standing} />}
      </div>
      <RealityCheckCard />
      {(quests || today) && (
        <ProgressStrip
          summary={
            <>
              {quests && <span className="chip chip-outline">Quests {quests.doneCount}/{quests.total}</span>}
              {today && <span className="chip !bg-yellow !text-ink">{today.streak.current}d streak</span>}
              {today && <span className="chip chip-outline">{today.missions.length}/{MISSION_SLOTS} missions</span>}
            </>
          }
        >
          {quests && <RookieQuestsCard line={quests} />}
          {today && <TodayPanel view={today} compact />}
        </ProgressStrip>
      )}
      <BoardTabs active="games" />
      <LiveBoard initial={live} signedIn={viewer !== null} />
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
