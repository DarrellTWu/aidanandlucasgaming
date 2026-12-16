import type { BetView } from "@/lib/types";
import { formatOdds } from "@/lib/odds-math";
import { ReactionBar } from "./reaction-bar";
import { ShareButton } from "./share-button";
import { TailButtons } from "./tail-buttons";

const badge: Record<string, string> = {
  open: "bg-surface-2 text-ink",
  won: "bg-teal text-ink",
  lost: "bg-pink text-ink",
  push: "bg-yellow text-ink",
  void: "bg-surface-2 text-ink",
};

export function StatusBadge({ status }: { status: string }) {
  return (
    <span className={`rounded-full border-2 border-line px-2.5 py-0.5 font-display text-xs font-semibold capitalize ${badge[status] ?? badge.open}`}>{status}</span>
  );
}

const fmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });

export function BetCard({ bet, bettorName, signedIn = false }: { bet: BetView; /** Needed to offer Tail / Fade */ bettorName?: string; signedIn?: boolean }) {
  const isParlay = bet.legs.length > 1;
  return (
    <li className="card !rounded-panel p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="font-display text-base font-semibold">{isParlay ? `Parlay (${bet.legs.length} legs)` : "Single"}</div>
        <div className="flex items-center gap-2">
          {/* Open bets are private (404 for everyone else), so only offer sharing once settled. */}
          {bet.status !== "open" && (
            <ShareButton path={`/bet/${bet.id}`} title={isParlay ? "Check out my parlay" : "Check out my bet"} />
          )}
          <StatusBadge status={bet.status} />
        </div>
      </div>
      <div className="mt-0.5 text-xs text-muted">Placed {fmt.format(bet.placedAt)} ET</div>
      {bet.tailedFrom && (
        <p className="mt-1 text-xs font-bold text-accent" data-testid="tailed-from">
          {bet.tailedFrom.mode === "tail" ? "Tailed" : "Faded"} {bet.tailedFrom.bettorName}
        </p>
      )}
      <ul className="mt-3 space-y-2">
        {bet.legs.map((l, i) => (
          <li key={i} className="flex items-start justify-between gap-3 text-sm">
            <div className="min-w-0">
              <div>{l.pickLabel}</div>
              <div className="text-xs text-muted">
                {l.marketLabel} &middot; {l.eventLabel}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <span className="tabular-nums">{formatOdds(l.americanOdds)}</span>
              {isParlay && <StatusBadge status={l.result} />}
            </div>
          </li>
        ))}
      </ul>
      <dl className="mt-3 flex justify-between border-t-2 border-line pt-3 text-sm">
        <div>
          <dt className="text-xs text-muted">Stake</dt>
          <dd className="tabular-nums">{bet.stake.toLocaleString("en-US")} coins</dd>
        </div>
        <div className="text-right">
          <dt className="text-xs text-muted">{bet.status === "open" ? "Potential payout" : "Payout"}</dt>
          <dd className="tabular-nums">
            {(bet.status === "open" ? bet.potentialPayout : (bet.payout ?? 0)).toLocaleString("en-US")} coins
          </dd>
        </div>
      </dl>
      {bet.tailCounts && (bet.tailCounts.tailed > 0 || bet.tailCounts.faded > 0) && (
        <p className="mt-3 text-xs text-muted tabular-nums" data-testid="tail-counts">
          {bet.tailCounts.tailed} tailed &middot; {bet.tailCounts.faded} faded
        </p>
      )}
      {bet.canTail && bettorName && <TailButtons betId={bet.id} bettorName={bettorName} />}
      {bet.reactions && (
        <div className="mt-3 border-t-2 border-line pt-3">
          <ReactionBar targetType="bet" targetId={bet.id} summary={bet.reactions} signedIn={signedIn} />
        </div>
      )}
    </li>
  );
}
