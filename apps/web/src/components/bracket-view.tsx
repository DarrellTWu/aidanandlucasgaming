import Link from "next/link";
import type { MatchSideView, MatchView, RoundView } from "@/lib/bracket-data";

function Side({ s, empty }: { s: MatchSideView | null; empty: string }) {
  if (!s) {
    return (
      <div className="bracket-side text-muted" data-testid="bracket-side">
        <span aria-hidden="true" className="bracket-seed">-</span>
        <span className="min-w-0 flex-1 truncate text-sm italic">{empty}</span>
      </div>
    );
  }
  return (
    <div className="bracket-side" data-won={s.won} data-self={s.isSelf} data-testid="bracket-side">
      <span className="bracket-seed" title="Seed">
        <span className="sr-only">Seed </span>
        {s.seed ?? "-"}
      </span>
      <span className="min-w-0 flex-1 truncate text-sm">
        {s.isSelf ? `${s.name} (you)` : s.name}
        {s.won && <span className="sr-only"> advances</span>}
      </span>
      {s.score !== null && <span className="font-display text-sm font-bold tabular-nums">{s.score.toLocaleString("en-US")}</span>}
    </div>
  );
}

function Match({ m, round }: { m: MatchView; round: number }) {
  const empty = m.isBye ? "Bye" : round === 0 ? "Open spot" : "To be decided";
  return (
    <div className="bracket-match">
      <Side s={m.a} empty={empty} />
      <Side s={m.b} empty={m.isBye ? "Bye" : empty} />
      <div className="bracket-foot">
        <span>{m.stateLabel}</span>
        {m.href && (
          <Link href={m.href} className="underline hover:text-accent">
            Duel<span className="sr-only"> details</span>
          </Link>
        )}
      </div>
    </div>
  );
}

/**
 * The bracket as nested ordered lists (rounds > matches), so it reads in order for screen readers.
 * Visually it is a tree of columns that scrolls sideways on small screens.
 */
export function BracketTree({ rounds, name }: { rounds: RoundView[]; name: string }) {
  return (
    <div className="bracket-scroll" role="region" aria-label={`${name} bracket, scrolls sideways`} tabIndex={0}>
      <ol className="contents">
        {rounds.map((r, i) => (
          <li key={r.index} className={`bracket-round ${i < rounds.length - 1 ? "bracket-has-next" : ""} ${i > 0 ? "bracket-has-prev" : ""}`}>
            <h3 className="mb-2 text-base">
              {r.name}
              <span className="block text-xs font-bold text-muted">{r.windowLabel}</span>
            </h3>
            <ol aria-label={`${r.name} matches`}>
              {r.matches.map((m) => (
                <li key={m.id} className="bracket-cell" data-testid="bracket-match">
                  <Match m={m} round={r.index} />
                </li>
              ))}
            </ol>
          </li>
        ))}
      </ol>
    </div>
  );
}
