import { getProfile } from "@/lib/data";
import { getFlair } from "@/lib/progress-data";
import { signedCoins } from "@/lib/share-cards";
import { ProfileImage } from "@/server/og/cards";
import { BrandCard, renderCard } from "@/server/og/kit";

export const dynamic = "force-dynamic";

/** Player card: level, avatar and frame, main, fandom, season rank and the pinned showcase. Public data only (no balances, no open picks). */
export async function GET(_req: Request, { params }: { params: Promise<{ displayName: string }> }) {
  const { displayName } = await params;
  const p = await getProfile(decodeURIComponent(displayName));
  if (!p) return renderCard(<BrandCard headline="Aidan & Lucas Gaming" sub="Play-money sportsbook. Build your player card." />, { cache: "public" });
  const flair = (await getFlair([p.userId])).get(p.userId) ?? null;
  return renderCard(
    <ProfileImage
      p={{
        name: p.displayName,
        flair,
        seasonLabel: p.seasonLabel,
        rank: p.rank === null ? "Unranked" : `#${p.rank}`,
        profit: p.profit === null ? null : signedCoins(p.profit),
        record: `${p.record.won}-${p.record.lost}-${p.record.push}`,
        fandom: (flair?.fandom ?? []).map((f) => f.name),
        showcase: p.showcase.map((a) => ({ id: a.id, name: a.name, tier: a.tier })),
      }}
    />,
    { cache: "public" },
  );
}
