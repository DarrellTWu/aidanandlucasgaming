import Link from "next/link";
import { Chip } from "@/components/ui";
import { notFound } from "next/navigation";
import { coins, statusText } from "@/components/contest-cards";
import { AcceptButton, BetInContestButton, DeclineButton, JoinContestButton } from "@/components/contest-forms";
import { getContestPage } from "@/lib/data";
import { getContestParent } from "@/lib/bracket-data";
import { statusLabel } from "@/lib/bet-status";
import { formatOdds } from "@/lib/odds-math";
import type { ContestBetView } from "@/lib/types";

export const dynamic = "force-dynamic";
export const metadata = { title: "Contest" };


function BetItem({ b }: { b: ContestBetView }) {
  const allHidden = b.legs.every((l) => l.hidden);
  return (
    <li className="card !shadow-btn p-3 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2">
        <span className="font-display text-base font-semibold">{b.isSelf ? "You" : b.displayName}</span>
        <span className="text-xs font-bold text-muted tabular-nums">
          {statusLabel(b.status, b.stake, b.payout)} &middot; stake {b.stake.toLocaleString("en-US")}
          {b.status !== "open" && b.payout !== null ? ` · returned ${b.payout.toLocaleString("en-US")}` : ""}
          {b.isSelf && b.status === "open" && b.potentialPayout !== null ? ` · to win ${b.potentialPayout.toLocaleString("en-US")}` : ""}
        </span>
      </div>
      <ul className="mt-2 space-y-1">
        {b.legs.map((l, i) =>
          l.hidden ? (
            <li key={i} className="text-xs font-bold text-muted">Pick hidden until the game starts</li>
          ) : (
            <li key={i} className="flex items-baseline justify-between gap-2 font-bold">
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
  const parent = isDuel ? await getContestParent(c.id) : null;

  return (
    <div className="space-y-6">
      <header>
        <Link href={back.href} className="inline-flex min-h-11 items-center text-sm font-bold text-accent hover:underline">&larr; {back.label}</Link>
        {parent && (
          <p className="text-sm font-bold text-muted">
            Part of <Link href={parent.href} className="text-accent underline">{parent.label}</Link>
          </p>
        )}
        <h1 className="text-3xl leading-tight">{c.name}</h1>
        <div className="mt-2 flex flex-wrap gap-1.5">
          <Chip tone="yellow">{c.leaguesLabel}</Chip>
          <Chip tone="outline">{c.windowLabel}</Chip>
          <Chip>{c.visibilityLabel}{c.groupName ? ` · ${c.groupName}` : ""}</Chip>
        </div>
        <p className="mt-2 text-sm font-bold text-muted" data-testid="contest-status">
          {statusText(c.status)} &middot; {c.endsLabel} &middot; {coins(c.bankroll)} each
        </p>
      </header>

      <div className="flex flex-wrap items-center gap-2">
        {c.viewer.canAccept && <AcceptButton id={c.id} />}
        {c.viewer.canDecline && <DeclineButton id={c.id} label={c.createdByName && c.viewer.entered ? "Withdraw" : "Decline"} />}
        {c.viewer.canJoin && <JoinContestButton id={c.id} />}
        {c.viewer.canBet && <BetInContestButton id={c.id} />}
        {!c.viewer.signedIn && (
          <Link href={`/sign-in?next=${encodeURIComponent(`/contests/${c.id}`)}`} className="inline-flex min-h-11 items-center text-sm font-bold text-accent underline">Sign in to take part</Link>
        )}
      </div>

      {c.status === "pending" && (
        <p className="card !bg-surface-2 p-3 text-sm font-bold text-muted">
          {c.invitedName ? `Waiting for ${c.invitedName} to accept.` : "Waiting for someone to accept this open challenge."} It expires if nobody accepts before it starts.
        </p>
      )}
      {c.result && (
        <p className="card !bg-yellow p-3 font-display text-lg font-semibold" data-testid="duel-result">
          {c.result.winnerName ? `${c.result.winnerName} won this duel.` : "This duel ended in a draw."}
        </p>
      )}

      {isDuel && first && second ? (
        <section aria-labelledby="h2h" className="grid grid-cols-2 gap-3">
          <h2 id="h2h" className="sr-only">Head to head</h2>
          {[first, second].map((s) => (
            <div key={s.userId} className={`card p-4 ${s.isSelf ? "!bg-yellow/40" : ""}`}>
              <div className="text-xs font-extrabold uppercase tracking-wide text-muted">{s.isSelf ? "You" : s.displayName}</div>
              <div className="mt-1 font-display text-xl font-bold tabular-nums">{coins(s.score)}</div>
              <div className="mt-1 text-xs font-bold text-muted tabular-nums">
                {coins(s.balance)} cash &middot; {coins(s.openStakes)} in open bets &middot; {s.betCount} {s.betCount === 1 ? "bet" : "bets"}
              </div>
              {s.ratingBefore !== null && s.ratingAfter !== null && (
                <div className="mt-1 text-xs font-bold text-muted tabular-nums">Rating {s.ratingBefore} &rarr; {s.ratingAfter}</div>
              )}
            </div>
          ))}
        </section>
      ) : (
        <section aria-labelledby="standings">
          <h2 id="standings" className="mb-2 text-xl">Standings</h2>
          {c.standings.length === 0 ? (
            <p className="text-sm font-bold text-muted">No entrants yet.</p>
          ) : (
            <div className="card overflow-x-auto !p-0">
              <table className="w-full text-left text-sm">
                <caption className="sr-only">Standings for {c.name}</caption>
                <thead className="border-b-3 border-line bg-surface-2 text-xs font-extrabold uppercase tracking-wide text-muted">
                  <tr>
                    <th scope="col" className="px-3 py-3">Rank</th>
                    <th scope="col" className="px-3 py-3">Player</th>
                    <th scope="col" className="px-3 py-3 text-right">Bankroll</th>
                    <th scope="col" className="px-3 py-3 text-right">Bets</th>
                  </tr>
                </thead>
                <tbody className="divide-y-2 divide-line/15">
                  {c.standings.map((s) => (
                    <tr key={s.userId} className={s.isSelf ? "bg-yellow/40" : ""}>
                      <td className="px-3 py-2.5 font-display font-bold tabular-nums">{s.rank ?? "-"}</td>
                      <td className="px-3 py-2.5">
                        <Link href={`/u/${encodeURIComponent(s.displayName)}`} className="font-bold hover:text-accent hover:underline">{s.displayName}</Link>
                        {s.rank === null && <span className="ml-2 text-xs text-muted">did not play</span>}
                      </td>
                      <td className="px-3 py-2.5 text-right font-display font-bold tabular-nums">{s.score.toLocaleString("en-US")}</td>
                      <td className="px-3 py-2.5 text-right font-bold tabular-nums">{s.betCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="mt-2 text-xs font-bold text-muted">Bankroll counts open bets at their stake. Players who place no bet are listed last as &quot;did not play&quot;.</p>
        </section>
      )}

      {c.status !== "pending" && c.status !== "cancelled" && (
        <section aria-labelledby="bets">
          <h2 id="bets" className="mb-2 text-xl">Bets</h2>
          <p className="mb-2 text-xs font-bold text-muted">Other players&apos; picks stay hidden until their games start. Yours are always visible to you.</p>
          {c.bets.length === 0 ? (
            <p className="text-sm font-bold text-muted">No bets placed yet.</p>
          ) : (
            <ul className="space-y-2">{c.bets.map((b) => <BetItem key={b.id} b={b} />)}</ul>
          )}
        </section>
      )}
    </div>
  );
}
