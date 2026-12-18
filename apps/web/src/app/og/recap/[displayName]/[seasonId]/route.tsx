import { getRecap } from "@/lib/data";
import { getRecapExtras } from "@/lib/share-data";
import { shapeRecapCard } from "@/lib/share-cards";
import { RecapImage } from "@/server/og/cards";
import { BrandCard, renderCard } from "@/server/og/kit";

export const dynamic = "force-dynamic";

/** "Wrapped" style season card: profit, rank, best hit, biggest parlay, favourite team. */
export async function GET(_req: Request, { params }: { params: Promise<{ displayName: string; seasonId: string }> }) {
  const { displayName, seasonId } = await params;
  const name = decodeURIComponent(displayName);
  const r = await getRecap(name, seasonId);
  if (!r) return renderCard(<BrandCard headline="Season recap" sub="Play a season on Aidan & Lucas Gaming to get yours." />, { cache: "public" });
  const extras = await getRecapExtras(r.displayName, seasonId);
  const data = shapeRecapCard({
    profit: r.profit,
    rank: r.rank,
    rankedOf: r.rankedOf,
    biggestHit: r.biggestHit,
    biggestParlay: extras?.biggestParlay ?? null,
    favouriteTeam: extras?.favouriteTeam ?? null,
    record: r.record,
  });
  return renderCard(<RecapImage name={r.displayName} flair={extras?.flair ?? null} seasonLabel={r.seasonLabel} live={r.isCurrentSeason} r={data} />, { cache: "public" });
}
