import { SEASON_PRIZE } from "@alg/core";
import { getLeaderboardHub } from "@/lib/data";
import { DEFAULT_LB } from "@/lib/leaderboard-params";
import { signedCoins } from "@/lib/share-cards";
import { LeaderboardImage } from "@/server/og/cards";
import { renderCard } from "@/server/og/kit";

export const dynamic = "force-dynamic";

/** Top three of the season profit board with the prize line. */
export async function GET() {
  const hub = await getLeaderboardHub(DEFAULT_LB);
  const board = hub.board;
  const top = board.metric === "profit" ? board.ranked.filter((r) => r.rank !== null && r.rank <= 3).slice(0, 3) : [];
  return renderCard(
    <LeaderboardImage
      title="Season leaderboard"
      periodLabel={board.periodLabel}
      prize={SEASON_PRIZE.headline}
      top={top.map((r) => ({ name: r.displayName, flair: r.flair ?? null, value: `${signedCoins(r.profit)} coins`, rank: r.rank! }))}
    />,
    { cache: "public" },
  );
}
