import type { Metadata } from "next";
import Link from "next/link";
import { LEADERBOARD_MIN_SETTLED_BETS } from "@alg/core";
import { notFound } from "next/navigation";
import { BadgeGrid } from "@/components/profile-parts";
import { Card, Chip } from "@/components/ui";
import { profitText } from "@/components/leaderboard-table";
import { ShareButton } from "@/components/share-button";
import { getRecap } from "@/lib/data";
import { shareMetadata } from "@/lib/share-data";
import type { RecapView } from "@/lib/types";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ displayName: string; seasonId: string }> };

const coins = (n: number) => `${n.toLocaleString("en-US")} coins`;

function summary(r: RecapView) {
  const { won, lost, push } = r.record;
  const parts = [
    r.profit === null ? null : `${profitText(r.profit)} coins profit`,
    r.rank === null ? "unranked" : `rank #${r.rank} of ${r.rankedOf}`,
    `record ${won}-${lost}-${push}`,
    r.biggestHit ? `biggest hit +${r.biggestHit.profit.toLocaleString("en-US")} coins` : null,
    r.achievements.length > 0 ? `${r.achievements.length} badge${r.achievements.length === 1 ? "" : "s"} earned` : null,
  ].filter(Boolean);
  return {
    title: `${r.displayName}'s ${r.seasonLabel} recap`,
    description: `${r.displayName}'s ${r.seasonLabel} season: ${parts.join(", ")}. Play money only.`,
  };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { displayName, seasonId } = await params;
  const recap = await getRecap(decodeURIComponent(displayName), seasonId);
  if (!recap) return { title: "Season recap", robots: { index: false } };
  const { title, description } = summary(recap);
  const enc = encodeURIComponent(recap.displayName);
  return shareMetadata({ title, description, ogPath: `/og/recap/${enc}/${recap.seasonId}`, path: `/u/${enc}/recap/${recap.seasonId}` });
}

export default async function RecapPage({ params }: Props) {
  const { displayName, seasonId } = await params;
  const r = await getRecap(decodeURIComponent(displayName), seasonId);
  if (!r) notFound();
  const { won, lost, push } = r.record;
  const duelTotal = r.duels.won + r.duels.lost + r.duels.draw;
  const profile = `/u/${encodeURIComponent(r.displayName)}`;
  return (
    <div className="mx-auto max-w-lg space-y-5">
      <header>
        <Chip tone="yellow">{r.seasonLabel} season recap{r.isCurrentSeason ? " (so far)" : ""}</Chip>
        <h1 className="mt-2 break-words text-3xl">
          <Link href={profile} className="hover:text-accent hover:underline">{r.displayName}</Link>
        </h1>
      </header>

      <section aria-label="Headline" className="grid grid-cols-2 gap-3 text-sm">
        <Big label="Profit" value={r.profit === null ? "-" : `${profitText(r.profit)}`} sub="coins" tone={r.profit !== null && r.profit > 0 ? "good" : undefined} />
        <Big label="Rank" value={r.rank === null ? "Unranked" : `#${r.rank}`} sub={r.rank === null ? `needs ${LEADERBOARD_MIN_SETTLED_BETS} settled bets` : `of ${r.rankedOf} ranked`} />
        <Big label="Record (W-L-P)" value={`${won}-${lost}-${push}`} />
        <Big label="Duels (W-L-D)" value={duelTotal === 0 ? "None" : `${r.duels.won}-${r.duels.lost}-${r.duels.draw}`} />
      </section>

      <dl className="space-y-2 text-sm">
        <Row label="Biggest hit">
          {r.biggestHit ? (
            <Link href={`/bet/${r.biggestHit.betId}`} className="hover:text-accent hover:underline">
              +{coins(r.biggestHit.profit)} on {r.biggestHit.pickLabel}
            </Link>
          ) : (
            <span className="text-muted">No winning bets yet</span>
          )}
        </Row>
        <Row label="Best sport">
          {r.bestSport ? <span>{r.bestSport.league} (+{coins(r.bestSport.profit)})</span> : <span className="text-muted">No profitable sport yet</span>}
        </Row>
      </dl>

      <section aria-labelledby="recap-badges" className="space-y-2">
        <h2 id="recap-badges" className="text-xl">Badges earned</h2>
        {r.achievements.length === 0 ? (
          <p className="text-sm font-bold text-muted">None this season.</p>
        ) : (
          <BadgeGrid achievements={r.achievements.map((a) => ({ ...a, earned: true }))} />
        )}
      </section>

      <div className="flex items-center justify-between">
        <Link href={profile} className="inline-flex min-h-11 items-center text-sm font-bold text-accent underline">View profile</Link>
        <ShareButton path={`${profile}/recap/${r.seasonId}`} title={`${r.displayName}'s ${r.seasonLabel} recap`} text="My season recap" label="Share my recap" variant="yellow" />
      </div>
      <p className="text-xs font-bold text-muted">Play money only. Coins have no cash value.</p>
    </div>
  );
}

function Big({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "good" }) {
  return (
    <Card>
      <div className="text-xs font-extrabold uppercase tracking-wide text-muted">{label}</div>
      <div className={`mt-1 font-display text-3xl font-bold tabular-nums ${tone === "good" ? "text-accent" : ""}`}>{value}</div>
      {sub && <div className="text-xs font-bold text-muted">{sub}</div>}
    </Card>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="panel flex items-center justify-between gap-3 px-4 py-3">
      <dt className="font-bold text-muted">{label}</dt>
      <dd className="text-right font-bold">{children}</dd>
    </div>
  );
}
