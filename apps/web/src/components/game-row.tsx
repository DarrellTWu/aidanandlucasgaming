import type { Market, Selection } from "@alg/core";
import type { BoardGame } from "@/lib/types";
import { formatLine } from "@/lib/odds-math";
import { OddsButton } from "./odds-button";
import { PlayerProps } from "./player-props";
import { ContestNote } from "./contest-note";
import type { SlipSelection } from "./slip-context";

const timeFmt = new Intl.DateTimeFormat("en-US", {
  hour: "numeric",
  minute: "2-digit",
  timeZone: "America/New_York",
  timeZoneName: "short",
});

function find(markets: Market[], type: Market["type"]) {
  return markets.find((m) => m.type === type);
}
function pick(m: Market | undefined, side: Selection["side"]) {
  return m?.selections.find((s) => s.side === side);
}

export function GameRow({ game }: { game: BoardGame }) {
  const { event, markets } = game;
  const matchLabel = `${event.awayTeam} @ ${event.homeTeam}`;
  const spread = find(markets, "spread");
  const total = find(markets, "total");
  const ml = find(markets, "moneyline");

  const toSlip = (
    m: Market,
    s: Selection,
    marketLabel: string,
    pickLabel: string,
  ): SlipSelection => ({
    selectionId: s.id,
    eventId: m.eventId,
    matchLabel,
    marketLabel,
    pickLabel,
    americanOdds: s.americanOdds,
    line: s.line,
    league: event.league,
    startsAtMs: event.startsAt.getTime(),
  });

  const teams = [
    { side: "away" as const, name: event.awayTeam },
    { side: "home" as const, name: event.homeTeam },
  ];

  return (
    <article className="rounded-lg border border-line bg-surface p-3 sm:p-4" aria-label={matchLabel}>
      <div className="mb-2 text-xs text-muted">
        {timeFmt.format(event.startsAt)}
        <ContestNote league={event.league} startsAtMs={event.startsAt.getTime()} />
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_repeat(3,minmax(0,4.6rem))] items-center gap-x-2 gap-y-2 sm:grid-cols-[minmax(0,1fr)_repeat(3,minmax(0,7.5rem))]">
        <div />
        <div className="text-center text-[11px] uppercase tracking-wide text-muted">Spread</div>
        <div className="text-center text-[11px] uppercase tracking-wide text-muted">Total</div>
        <div className="text-center text-[11px] uppercase tracking-wide text-muted">Money</div>
        {teams.map(({ side, name }) => {
          const sp = pick(spread, side);
          const tot = pick(total, side === "away" ? "over" : "under");
          const m = pick(ml, side);
          return (
            <Row key={side}>
              <div className="text-sm font-medium leading-tight">{name}</div>
              {spread && sp && sp.line !== null ? (
                <OddsButton
                  selection={toSlip(spread, sp, "Spread", `${name} ${formatLine(sp.line, true)}`)}
                  topLabel={formatLine(sp.line, true)}
                />
              ) : (
                <Unavailable />
              )}
              {total && tot && tot.line !== null ? (
                <OddsButton
                  selection={toSlip(
                    total,
                    tot,
                    "Total",
                    `${side === "away" ? "Over" : "Under"} ${tot.line}`,
                  )}
                  topLabel={`${side === "away" ? "O" : "U"} ${tot.line}`}
                />
              ) : (
                <Unavailable />
              )}
              {ml && m ? (
                <OddsButton selection={toSlip(ml, m, "Moneyline", name)} />
              ) : (
                <Unavailable />
              )}
            </Row>
          );
        })}
      </div>
      <PlayerProps
        matchLabel={matchLabel}
        markets={markets.filter((m) => m.type === "player_prop")}
        league={event.league}
        startsAtMs={event.startsAt.getTime()}
      />
    </article>
  );
}

function Row({ children }: { children: React.ReactNode }) {
  return <div className="contents">{children}</div>;
}

function Unavailable() {
  return <div className="text-center text-sm text-muted">N/A</div>;
}
