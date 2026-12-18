import { getAchievementShare } from "@/lib/share-data";
import { rarityLine } from "@/lib/share-cards";
import { AchievementImage } from "@/server/og/cards";
import { BrandCard, renderCard } from "@/server/og/kit";

export const dynamic = "force-dynamic";

const dateFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/New_York" });

export async function GET(_req: Request, { params }: { params: Promise<{ displayName: string; id: string }> }) {
  const { displayName, id } = await params;
  const s = await getAchievementShare(decodeURIComponent(displayName), id);
  if (!s) return renderCard(<BrandCard headline="Achievement unlocked" sub="Earn badges on Aidan & Lucas Gaming." />, { cache: "public" });
  const a = s.achievement;
  return renderCard(
    <AchievementImage
      a={{
        id: a.id,
        name: a.name,
        tier: a.tier,
        description: a.description,
        xp: a.xp,
        rarityLine: rarityLine(a.rarity),
        playerName: s.displayName,
        flair: s.flair,
        earnedOn: a.earnedAt ? `Earned ${dateFmt.format(a.earnedAt)}` : "",
      }}
    />,
    { cache: "public" },
  );
}
