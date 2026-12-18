import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ButtonLink, Card, TierBadge } from "@/components/ui";
import { AchievementIcon } from "@/components/icons";
import { PlayerName } from "@/components/player-flair";
import { ShareButton } from "@/components/share-button";
import { getViewer } from "@/lib/data";
import { rarityLine } from "@/lib/share-cards";
import { getAchievementShare, shareMetadata } from "@/lib/share-data";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ displayName: string; id: string }> };

const dateFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/New_York" });

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { displayName, id } = await params;
  const s = await getAchievementShare(decodeURIComponent(displayName), id);
  if (!s) return { title: "Achievement", robots: { index: false } };
  const a = s.achievement;
  const enc = encodeURIComponent(s.displayName);
  return shareMetadata({
    title: `${s.displayName} unlocked ${a.name}`,
    description: `${a.name} (${a.tier}): ${a.description} ${rarityLine(a.rarity)}. Play money only.`,
    ogPath: `/og/achievement/${enc}/${a.id}`,
    path: `/u/${enc}/achievements/${a.id}`,
  });
}

export default async function AchievementSharePage({ params }: Props) {
  const { displayName, id } = await params;
  const s = await getAchievementShare(decodeURIComponent(displayName), id);
  if (!s) notFound();
  const viewer = await getViewer();
  const a = s.achievement;
  const enc = encodeURIComponent(s.displayName);
  return (
    <div className="mx-auto max-w-lg space-y-5">
      <Card className="flex flex-col items-center gap-3 p-6 text-center">
        <p className="text-xs font-extrabold uppercase tracking-wide text-accent">Achievement unlocked</p>
        <AchievementIcon id={a.id} tier={a.tier} className="h-32 w-32" />
        <h1 className="text-4xl leading-tight">{a.name}</h1>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <TierBadge tier={a.tier} />
          <span className="chip">+{a.xp} XP</span>
        </div>
        <p className="text-sm font-bold text-muted">{a.description}</p>
        <p data-testid="achievement-rarity" className="rounded-chip border-3 border-line bg-pink px-3 py-1 font-display text-base font-bold">{rarityLine(a.rarity)}</p>
        <div className="mt-1 flex flex-wrap items-center justify-center gap-2 text-sm font-bold text-muted">
          <PlayerName name={s.displayName} flair={s.flair} size={32} />
          {a.earnedAt && <span>Earned {dateFmt.format(a.earnedAt)}</span>}
        </div>
      </Card>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href={`/u/${enc}`} className="inline-flex min-h-11 items-center text-sm font-bold text-accent underline">View profile</Link>
        <div className="flex flex-wrap gap-2">
          {!viewer && <ButtonLink href="/sign-up" variant="primary" className="btn-sm">Play free</ButtonLink>}
          <ShareButton path={`/u/${enc}/achievements/${a.id}`} title={`${s.displayName} unlocked ${a.name}`} text={rarityLine(a.rarity)} variant="yellow" />
        </div>
      </div>
      <p className="text-xs font-bold text-muted">Play money only. Coins have no cash value.</p>
    </div>
  );
}
