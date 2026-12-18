import { getFlair } from "@/lib/progress-data";
import { getSharedBet } from "@/lib/data";
import { shapeBetCard } from "@/lib/share-cards";
import { BetImage } from "@/server/og/cards";
import { BrandCard, renderCard } from "@/server/og/kit";

export const dynamic = "force-dynamic";

/** Share card for one bet. Open bets render only for people allowed to see them (owner, or opted-in group co-members); crawlers get the generic card. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const shared = await getSharedBet(id);
  if (!shared) return renderCard(<BrandCard headline="A pick on A&L" sub="Play-money sportsbook. Make yours." />);
  const { bet } = shared;
  const flair = (await getFlair([shared.bettorId])).get(shared.bettorId) ?? null;
  return renderCard(<BetImage name={shared.bettorName} flair={flair} bet={shapeBetCard(bet)} />, { cache: bet.status === "open" ? "private" : "public" });
}
