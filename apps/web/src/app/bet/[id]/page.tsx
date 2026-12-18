import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BetCard } from "@/components/bet-card";
import { WinMoment } from "@/components/win-moment";
import { getSharedBet } from "@/lib/data";
import { shareMetadata } from "@/lib/share-data";
import { statusLabel } from "@/lib/bet-status";
import type { BetView } from "@/lib/types";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }> };

const coins = (n: number) => `${n.toLocaleString("en-US")} coins`;
const kind = (b: BetView) =>
  b.kind === "sgp" ? "same-game parlay" : b.kind === "teaser" ? "teaser" : b.kind === "future" ? "futures bet" : b.legs.length > 1 ? `${b.legs.length}-leg parlay` : "single";

function summary(name: string, b: BetView) {
  const picks = b.legs.map((l) => `${l.pickLabel} (${l.eventLabel})`).join("; ");
  const result =
    b.status === "open"
      ? `Open, to pay ${coins(b.potentialPayout)}`
      : b.status === "won"
        ? `Won ${coins(b.payout ?? 0)}`
        : b.status === "lost"
          ? "Lost"
          : b.status === "push"
            ? `Push, ${coins(b.payout ?? b.stake)} returned`
            : b.status === "closed"
              ? `${statusLabel("closed", b.stake, b.payout)}: closed early for ${coins(b.payout ?? 0)}`
              : "Void, stake refunded";
  return { title: `${name}'s ${kind(b)}: ${b.status === "closed" ? "closed early" : b.status}`, description: `${name} staked ${coins(b.stake)} on ${picks}. ${result}. Play money only.` };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const shared = await getSharedBet(id);
  if (!shared) return { title: "Bet", robots: { index: false } };
  const { title, description } = summary(shared.bettorName, shared.bet);
  return shareMetadata({ title, description, ogPath: `/og/bet/${shared.bet.id}`, path: `/bet/${shared.bet.id}`, noindex: shared.bet.status === "open" });
}

export default async function BetPage({ params }: Props) {
  const { id } = await params;
  const shared = await getSharedBet(id);
  if (!shared) notFound();
  return (
    <div className="mx-auto max-w-lg space-y-4">
      <header>
        <h1 className="text-3xl">
          <Link href={`/u/${encodeURIComponent(shared.bettorName)}`} className="hover:text-accent hover:underline">
            {shared.bettorName}
          </Link>
          &apos;s bet
        </h1>
        {shared.bet.status === "open" && (
          <p className="mt-1 text-sm text-muted">
            {shared.isOwner
              ? "Only you (and group members, if you turned on sharing in your profile) can see this while it's open. It becomes public once it settles."
              : `${shared.bettorName} shared this open pick with their groups. It becomes public once it settles.`}
          </p>
        )}
      </header>
      {shared.bet.status === "won" && (
        <WinMoment
          headline={shared.bet.legs.length > 1 ? "PARLAY HIT!" : "BET HIT!"}
          net={(shared.bet.payout ?? 0) - shared.bet.stake}
          sub={shared.bet.legs.length > 1 ? `coins won \u00b7 all ${shared.bet.legs.length} legs came in` : "coins won"}
          sharePath={`/bet/${shared.bet.id}`}
          shareTitle="Check out my bet"
        />
      )}
      <ul>
        <BetCard bet={shared.bet} bettorName={shared.bettorName} signedIn={shared.signedIn} />
      </ul>
      <p className="text-xs font-bold text-muted">Play money only. Coins have no cash value.</p>
    </div>
  );
}
