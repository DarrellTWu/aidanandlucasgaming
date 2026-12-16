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
const AVATAR_COLORS = ["#3fa37a", "#3b9bd0", "#e08a35", "#9aa6ba", "#d9644e"];
function avatarColor(name: string) {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}
function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
}
function code(name: string) {
  return name.replace(/[^A-Za-z ]/g, "").split(/\s+/).filter(Boolean).map((w) => w[0]).join("").slice(0, 3).toUpperCase();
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
    <article className="card flex flex-col gap-3.5 p-4" aria-label={matchLabel}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="chip">{event.league}</span>
        <span className="text-[13px] font-bold text-muted">{timeFmt.format(event.startsAt)}</span>
        <ContestNote league={event.league} startsAtMs={event.startsAt.getTime()} />
      </div>
      <div className="flex items-center gap-2.5">
        {teams.map(({ side, name }, idx) => (
          <div key={side} className="contents">
            {idx === 1 && <span className="font-display text-sm font-bold text-muted">VS</span>}
            <div className="flex flex-1 flex-col items-center gap-1.5 text-center">
              <span
                aria-hidden="true"
                className="inline-flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-[30%] border-3 border-line font-display text-[17px] font-bold text-ink"
                style={{ background: avatarColor(name) }}
              >
                {initials(name)}
              </span>
              <span className="font-display text-[15px] font-semibold leading-tight">{name}</span>
            </div>
          </div>
        ))}
      </div>
      {spread && (
        <MarketBlock title="Spread">
          {teams.map(({ side, name }) => {
            const sp = pick(spread, side);
            return sp && sp.line !== null ? (
              <OddsButton key={side} label={code(name)} selection={toSlip(spread, sp, "Spread", `${name} ${formatLine(sp.line, true)}`)} topLabel={formatLine(sp.line, true)} />
            ) : (
              <Unavailable key={side} />
            );
          })}
        </MarketBlock>
      )}
      {total && (
        <MarketBlock title="Total">
          {(["over", "under"] as const).map((side) => {
            const t = pick(total, side);
            const word = side === "over" ? "Over" : "Under";
            return t && t.line !== null ? (
              <OddsButton key={side} label={word} selection={toSlip(total, t, "Total", `${word} ${t.line}`)} topLabel={String(t.line)} />
            ) : (
              <Unavailable key={side} />
            );
          })}
        </MarketBlock>
      )}
      {ml && (
        <MarketBlock title="Moneyline">
          {teams.map(({ side, name }) => {
            const m = pick(ml, side);
            return m ? <OddsButton key={side} label={code(name)} selection={toSlip(ml, m, "Moneyline", name)} /> : <Unavailable key={side} />;
          })}
        </MarketBlock>
      )}
      <PlayerProps
        matchLabel={matchLabel}
        markets={markets.filter((m) => m.type === "player_prop")}
        league={event.league}
        startsAtMs={event.startsAt.getTime()}
      />
    </article>
  );
}

function Unavailable() {
  return <div className="flex min-h-[52px] items-center justify-center rounded-row border-3 border-dashed border-muted bg-surface-2 text-sm font-bold text-muted">N/A</div>;
}

function MarketBlock({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-1.5 ml-1 text-xs font-extrabold uppercase tracking-[0.08em] text-muted">{title}</div>
      <div className="grid grid-cols-2 gap-2.5 pb-1">{children}</div>
    </div>
  );
}
