import Link from "next/link";
import { notFound } from "next/navigation";
import { coins, statusText } from "@/components/contest-cards";
import { AcceptButton, BetInContestButton, DeclineButton, JoinContestButton } from "@/components/contest-forms";
import { getContestPage } from "@/lib/data";
import { formatOdds } from "@/lib/odds-math";
import type { ContestBetView } from "@/lib/types";

export const dynamic = "force-dynamic";
export const metadata = { title: "Contest" };

const RESULT_TEXT = { won: "Won", lost: "Lost", push: "Push", void: "Void", open: "Open" } as const;

function BetItem({ b }: { b: ContestBetView }) {
  const allHidden = b.legs.every((l) => l.hidden);
  return (
    <li className="rounded-panel border-3 border-line bg-surface shadow-btn p-3 text-sm">
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-bold">{b.isSelf ? "You" : b.displayName}</span>
        <span className="text-xs text-muted tabular-nums">
          {RESULT_TEXT[b.status]} &middot; stake {b.stake.toLocaleString("en-US")}
          {b.status !== "open" && b.payout !== null ? ` · returned ${b.payout.toLocaleString("en-US")}` : ""}
          {b.isSelf && b.status === "open" && b.potentialPayout !== null ? ` · to win ${b.potentialPayout.toLocaleString("en-US")}` : ""}
        </span>
      </div>
      <ul className="mt-2 space-y-1">
        {b.legs.map((l, i) =>
          l.hidden ? (
            <li key={i} className="text-xs text-muted">Pick hidden until the game starts</li>
          ) : (
            <li key={i} className="flex items-baseline justify-between gap-2">
              <span>
                {l.pickLabel} <span className="text-xs text-muted">{l.marketLabel} &middot; {l.eventLabel}</span>
              </span>
              <span className="text-xs text-muted tabular-nums">{l.americanOdds !== null ? formatOdds(l.americanOdds) : ""}</span>
            </li>
          ),
        )}
      </ul>
      {allHidden && b.legs.length > 1 && <p className="mt-1 text-xs text-muted">{b.legs.length}-leg parlay</p>}
    </li>
  );
}

export default async function ContestPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const c = await getContestPage(id);
  if (!c) notFound();
  const isDuel = c.kind === "duel";
  const back = isDuel ? { href: "/contests/duels", label: "Duels" } : { href: "/contests", label: "Tournaments" };
  const [first, second] = c.standings;

  return (
    <div className="space-y-6">
      <header>
        <p className="text-xs text-muted"><Link href={back.href} className="hover:text-ink hover:underline">&larr; {back.label}</Link></p>
        <h1 className="mt-1 text-3xl">{c.name}</h1>
        <p className="mt-1 text-sm text-muted">
          {c.leaguesLabel} &middot; {c.windowLabel} &middot; {c.visibilityLabel}
          {c.groupName ? ` · ${c.groupName}` : ""}
        </p>
        <p className="text-sm text-muted" data-testid="contest-status">
          {statusText(c.status)} &middot; {c.endsLabel} &middot; {coins(c.bankroll)} each
        </p>
      </header>

      <div className="flex flex-wrap items-center gap-2">
        {c.viewer.canAccept && <AcceptButton id={c.id} />}
        {c.viewer.canDecline && <DeclineButton id={c.id} label={c.createdByName && c.viewer.entered ? "Withdraw" : "Decline"} />}
        {c.viewer.canJoin && <JoinContestButton id={c.id} />}
        {c.viewer.canBet && <BetInContestButton id={c.id} />}
        {!c.viewer.signedIn && (
          <Link href={`/sign-in?next=${encodeURIComponent(`/contests/${c.id}`)}`} className="text-sm text-accent underline">Sign in to take part</Link>
        )}
      </div>

      {c.status === "pending" && (
        <p className="text-sm text-muted">
          {c.invitedName ? `Waiting for ${c.invitedName} to accept.` : "Waiting for someone to accept this open challenge."} It expires if nobody accepts before it starts.
        </p>
      )}
      {c.result && (
        <p className="rounded-panel border-3 border-line bg-surface shadow-btn p-3 text-sm" data-testid="duel-result">
          {c.result.winnerName ? `${c.result.winnerName} won this duel.` : "This duel ended in a draw."}
        </p>
      )}

      {isDuel && first && second ? (
        <section aria-labelledby="h2h" className="grid grid-cols-2 gap-3">
          <h2 id="h2h" className="sr-only">Head to head</h2>
          {[first, second].map((s) => (
            <div key={s.userId} className="rounded-panel border-3 border-line bg-surface shadow-btn p-4">
              <div className="text-xs text-muted">{s.isSelf ? "You" : s.displayName}</div>
              <div className="mt-1 text-lg font-semibold tabular-nums">{coins(s.score)}</div>
              <div className="mt-1 text-xs text-muted tabular-nums">
                {coins(s.balance)} cash &middot; {coins(s.openStakes)} in open bets &middot; {s.betCount} {s.betCount === 1 ? "bet" : "bets"}
              </div>
              {s.ratingBefore !== null && s.ratingAfter !== null && (
                <div className="mt-1 text-xs text-muted tabular-nums">Rating {s.ratingBefore} &rarr; {s.ratingAfter}</div>
              )}
            </div>
          ))}
        </section>
      ) : (
        <section aria-labelledby="standings">
          <h2 id="standings" className="mb-2 text-xl">Standings</h2>
          {c.standings.length === 0 ? (
            <p className="text-sm text-muted">No entrants yet.</p>
          ) : (
            <div className="overflow-x-auto rounded-panel border-3 border-line">
              <table className="w-full text-left text-sm">
                <caption className="sr-only">Standings for {c.name}</caption>
                <thead className="border-b-3 border-line text-xs text-muted">
                  <tr>
                    <th scope="col" className="px-3 py-2 font-normal">Rank</th>
                    <th scope="col" className="px-3 py-2 font-normal">Player</th>
                    <th scope="col" className="px-3 py-2 text-right font-normal">Bankroll</th>
                    <th scope="col" className="px-3 py-2 text-right font-normal">Bets</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {c.standings.map((s) => (
                    <tr key={s.userId} className={s.isSelf ? "bg-surface-2" : ""}>
                      <td className="px-3 py-2 tabular-nums">{s.rank ?? "-"}</td>
                      <td className="px-3 py-2">
                        <Link href={`/u/${encodeURIComponent(s.displayName)}`} className="hover:text-accent hover:underline">{s.displayName}</Link>
                        {s.rank === null && <span className="ml-2 text-xs text-muted">did not play</span>}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">{s.score.toLocaleString("en-US")}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{s.betCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="mt-2 text-xs text-muted">Bankroll counts open bets at their stake. Players who place no bet are listed last as &quot;did not play&quot;.</p>
        </section>
      )}

      {c.status !== "pending" && c.status !== "cancelled" && (
        <section aria-labelledby="bets">
          <h2 id="bets" className="mb-2 text-xl">Bets</h2>
          <p className="mb-2 text-xs text-muted">Other players&apos; picks stay hidden until their games start. Yours are always visible to you.</p>
          {c.bets.length === 0 ? (
            <p className="text-sm text-muted">No bets placed yet.</p>
          ) : (
            <ul className="space-y-2">{c.bets.map((b) => <BetItem key={b.id} b={b} />)}</ul>
          )}
        </section>
      )}
    </div>
  );
}
