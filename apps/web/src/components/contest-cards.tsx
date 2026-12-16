import Link from "next/link";
import type { ChallengeView, ContestSummaryView, DuelCardView } from "@/lib/types";
import { AcceptButton, DeclineButton, JoinContestButton } from "./contest-forms";

export const coins = (n: number) => `${n.toLocaleString("en-US")} coins`;

export function ContestTabs({ active }: { active: "duels" | "tournaments" }) {
  const tab = (href: string, label: string, on: boolean) => (
    <Link
      href={href}
      aria-current={on ? "page" : undefined}
      className={`rounded-md px-3 py-1.5 text-sm ${on ? "bg-surface-2 text-ink" : "text-muted hover:bg-surface hover:text-ink"}`}
    >
      {label}
    </Link>
  );
  return (
    <nav aria-label="Contest types" className="flex gap-1 border-b border-line pb-2">
      {tab("/contests/duels", "Duels", active === "duels")}
      {tab("/contests", "Tournaments", active === "tournaments")}
    </nav>
  );
}

const STATUS_TEXT: Record<string, string> = {
  pending: "Waiting for an answer",
  open: "Open for entry",
  live: "Under way",
  final: "Final",
  cancelled: "Cancelled",
};
export const statusText = (s: string) => STATUS_TEXT[s] ?? s;

export function TournamentCard({ c, signedIn }: { c: ContestSummaryView; signedIn: boolean }) {
  const canJoin = (c.status === "open" || c.status === "live") && !c.joined;
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-surface p-4">
      <div className="min-w-0">
        <Link href={`/contests/${c.id}`} className="font-medium hover:text-accent hover:underline">{c.name}</Link>
        <p className="mt-0.5 text-xs text-muted">
          {c.groupName ? `${c.groupName} · ` : ""}{c.leaguesLabel} &middot; {c.windowLabel}
        </p>
        <p className="text-xs text-muted">
          {statusText(c.status)} &middot; {c.endsLabel} &middot; {c.entrants} {c.entrants === 1 ? "entrant" : "entrants"}
        </p>
      </div>
      {c.joined ? (
        <Link href={`/contests/${c.id}`} className="rounded-md border border-line px-3 py-2 text-sm text-muted hover:bg-surface-2 hover:text-ink">Entered</Link>
      ) : canJoin && signedIn ? (
        <JoinContestButton id={c.id} />
      ) : null}
    </li>
  );
}

export function ChallengeCard({ c, mode }: { c: ChallengeView; mode: "incoming" | "open" | "waiting" }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-surface p-4">
      <div className="min-w-0">
        <Link href={`/contests/${c.id}`} className="font-medium hover:text-accent hover:underline">
          {mode === "waiting"
            ? c.invitedName ? `You challenged ${c.invitedName}` : "Your open challenge"
            : `${c.challengerName} (${c.challengerTier}, ${c.challengerRating})`}
        </Link>
        <p className="mt-0.5 text-xs text-muted">{c.name} &middot; {c.leaguesLabel} &middot; starts {c.windowLabel.split(" – ")[0]}</p>
      </div>
      <div className="flex items-center gap-2">
        {mode === "incoming" && (<><AcceptButton id={c.id} /><DeclineButton id={c.id} /></>)}
        {mode === "open" && <AcceptButton id={c.id} />}
        {mode === "waiting" && <DeclineButton id={c.id} label="Withdraw" />}
      </div>
    </li>
  );
}

export function DuelCard({ d }: { d: DuelCardView }) {
  const lead = d.opponent ? d.me.score - d.opponent.score : 0;
  return (
    <li>
      <Link href={`/contests/${d.id}`} className="block rounded-lg border border-line bg-surface p-4 hover:bg-surface-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="font-medium">
            You vs {d.opponent?.displayName ?? "..."}
          </span>
          <span className="text-xs text-muted">
            {d.outcome ? `${d.outcome}${d.ratingChange !== null ? ` (${d.ratingChange >= 0 ? "+" : ""}${d.ratingChange})` : ""}` : statusText(d.status)}
          </span>
        </div>
        {d.opponent && (
          <div className="mt-2 grid grid-cols-2 gap-2 text-sm tabular-nums">
            <div className="rounded-md bg-surface-2 p-2">
              <div className="text-xs text-muted">You</div>
              <div>{coins(d.me.score)}</div>
            </div>
            <div className="rounded-md bg-surface-2 p-2">
              <div className="text-xs text-muted">{d.opponent.displayName}</div>
              <div>{coins(d.opponent.score)}</div>
            </div>
          </div>
        )}
        <p className="mt-2 text-xs text-muted">
          {d.leaguesLabel} &middot; {d.windowLabel} &middot; {d.endsLabel}
          {d.opponent && !d.outcome && lead !== 0 ? ` · ${lead > 0 ? "you lead" : "you trail"} by ${Math.abs(lead).toLocaleString("en-US")}` : ""}
        </p>
      </Link>
    </li>
  );
}
