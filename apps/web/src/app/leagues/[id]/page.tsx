import Link from "next/link";
import { notFound } from "next/navigation";
import { LEAGUE_PLAYOFF_MIN_MEMBERS } from "@alg/core";
import { JoinLeagueButton, LeaveLeagueButton } from "@/components/competition-forms";
import { Chip } from "@/components/ui";
import { getLeaguePage, type LeagueMatchView, type MatchSideView } from "@/lib/bracket-data";

export const dynamic = "force-dynamic";
export const metadata = { title: "League" };

function SideText({ s }: { s: MatchSideView | null }) {
  if (!s) return <span className="italic text-muted">To be decided</span>;
  return (
    <span className={s.won ? "font-extrabold" : ""}>
      {s.isSelf ? `${s.name} (you)` : s.name}
      {s.seed !== null && <span className="ml-1 text-xs text-muted">#{s.seed}</span>}
      {s.score !== null && <span className="ml-1 text-xs tabular-nums text-muted">{s.score.toLocaleString("en-US")}</span>}
      {s.won && <span className="sr-only"> won</span>}
    </span>
  );
}

function MatchRow({ m }: { m: LeagueMatchView }) {
  return (
    <li className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-2.5 text-sm ${m.mine ? "bg-yellow/40" : ""}`} data-testid="league-match">
      <span className="min-w-0">
        {m.isBye ? (
          <>
            <SideText s={m.a} /> <span className="text-muted">has a bye</span>
          </>
        ) : (
          <>
            <SideText s={m.a} /> <span className="text-muted">vs</span> <SideText s={m.b} />
          </>
        )}
      </span>
      <span className="flex items-center gap-2 text-xs font-bold text-muted">
        {m.stateLabel}
        {m.href && (
          <Link href={m.href} className="underline hover:text-accent">
            Duel<span className="sr-only"> details</span>
          </Link>
        )}
      </span>
    </li>
  );
}

export default async function LeaguePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const l = await getLeaguePage(id);
  if (!l) notFound();

  return (
    <div className="space-y-6">
      <header>
        <Link href={`/groups/${l.groupId}`} className="inline-flex min-h-11 items-center text-sm font-bold text-accent hover:underline">&larr; {l.groupName}</Link>
        <h1 className="text-3xl leading-tight">{l.name}</h1>
        <div className="mt-2 flex flex-wrap gap-1.5">
          <Chip tone="teal">Group league</Chip>
          <Chip tone="yellow">{l.filterLabel}</Chip>
          <Chip tone="outline">{l.monthLabel} · {l.weeks} weeks</Chip>
        </div>
        <p className="mt-2 text-sm font-bold text-muted" data-testid="league-status">
          {l.status === "open" ? `Open to join until ${l.startsLabel} · ${l.members.length} ${l.members.length === 1 ? "member" : "members"}` : l.statusLabel}
        </p>
      </header>

      <div className="flex flex-wrap items-start gap-3">
        {l.viewer.canJoin && <JoinLeagueButton id={l.id} />}
        {l.viewer.canLeave && <LeaveLeagueButton id={l.id} />}
      </div>

      {l.status === "final" && l.champion && (
        <p className="card !bg-yellow p-3 font-display text-lg font-semibold" data-testid="league-champion">
          {l.champion} is the league champion.
        </p>
      )}
      {l.status === "cancelled" && <p className="card !bg-surface-2 p-3 text-sm font-bold text-muted">This league was cancelled: it needs at least two members when the first week begins.</p>}
      {l.status === "open" && (
        <p className="card !bg-surface-2 p-3 text-sm font-bold text-muted">
          The roster locks on {l.startsLabel}. Everyone is then paired against a different member each week (Monday to Sunday, New York time).
          {l.members.length >= LEAGUE_PLAYOFF_MIN_MEMBERS ? " With four or more players the last week is playoffs." : ` The last week becomes playoffs once ${LEAGUE_PLAYOFF_MIN_MEMBERS} players have joined.`}
        </p>
      )}

      {l.thisWeek && (
        <section aria-labelledby="this-week">
          <h2 id="this-week" className="mb-2 text-xl">Your matchup</h2>
          <div className="card overflow-hidden !bg-yellow/40 !p-0" data-testid="league-this-week">
            <p className="px-4 pt-3 text-xs font-extrabold uppercase tracking-wide text-muted">{l.thisWeek.label}</p>
            <ul className="mt-1">
              <MatchRow m={l.thisWeek.match} />
            </ul>
          </div>
        </section>
      )}

      <section aria-labelledby="standings">
        <h2 id="standings" className="mb-2 text-xl">Standings</h2>
        <div className="card overflow-x-auto !p-0">
          <table className="w-full text-left text-sm" data-testid="league-standings">
            <caption className="sr-only">Standings for {l.name}</caption>
            <thead className="border-b-3 border-line bg-surface-2 text-xs font-extrabold uppercase tracking-wide text-muted">
              <tr>
                <th scope="col" className="px-3 py-3">#</th>
                <th scope="col" className="px-3 py-3">Player</th>
                <th scope="col" className="px-3 py-3 text-right"><abbr title="Wins">W</abbr></th>
                <th scope="col" className="px-3 py-3 text-right"><abbr title="Losses">L</abbr></th>
                <th scope="col" className="px-3 py-3 text-right"><abbr title="Draws">D</abbr></th>
                <th scope="col" className="px-3 py-3 text-right">Profit</th>
              </tr>
            </thead>
            <tbody className="divide-y-2 divide-line/15">
              {l.standings.map((s) => (
                <tr key={s.name} className={s.isSelf ? "bg-yellow/40" : ""}>
                  <td className="px-3 py-2.5 font-display font-bold tabular-nums">{s.rank}</td>
                  <td className="px-3 py-2.5">
                    <Link href={`/u/${encodeURIComponent(s.name)}`} className="font-bold hover:text-accent hover:underline">{s.name}</Link>
                    {s.playoffSpot && <span className="ml-2 chip">Playoffs</span>}
                  </td>
                  <td className="px-3 py-2.5 text-right font-bold tabular-nums">{s.wins}</td>
                  <td className="px-3 py-2.5 text-right font-bold tabular-nums">{s.losses}</td>
                  <td className="px-3 py-2.5 text-right font-bold tabular-nums">{s.draws}</td>
                  <td className="px-3 py-2.5 text-right font-bold tabular-nums">{s.profit > 0 ? "+" : ""}{s.profit.toLocaleString("en-US")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs font-bold text-muted">Ranked by wins, then fewer losses, then draws, then total contest profit (coins won or lost across your league duels). Byes count for nothing.</p>
      </section>

      <section aria-labelledby="schedule">
        <h2 id="schedule" className="mb-2 text-xl">Schedule</h2>
        {l.status === "open" ? (
          <p className="text-sm font-bold text-muted">The schedule is drawn when the roster locks.</p>
        ) : (
          <ol className="space-y-4">
            {l.schedule.map((w) => (
              <li key={w.label} aria-current={w.current ? "step" : undefined}>
                <h3 className="mb-1.5 flex flex-wrap items-baseline gap-x-2 text-lg">
                  {w.label}
                  <span className="text-xs font-bold text-muted">{w.windowLabel}</span>
                  {w.current && <span className="chip !bg-yellow !text-ink">This week</span>}
                </h3>
                {w.matches.length === 0 ? (
                  <p className="text-sm font-bold text-muted">
                    {w.stage === "playoffs" ? "Top four by standings: semifinals Monday to Wednesday, the final Thursday to Sunday." : "No matchups."}
                  </p>
                ) : (
                  <ul className="card divide-y-2 divide-line/15 overflow-hidden !p-0">
                    {w.matches.map((m) => <MatchRow key={m.id} m={m} />)}
                  </ul>
                )}
              </li>
            ))}
          </ol>
        )}
      </section>

      <section aria-labelledby="roster">
        <h2 id="roster" className="mb-2 text-xl">Members</h2>
        <ul className="card divide-y-2 divide-line/15 overflow-hidden !p-0 text-sm">
          {l.members.map((m) => (
            <li key={m.name} className={`flex min-h-11 items-center px-4 py-2 ${m.isSelf ? "bg-yellow/40" : ""}`}>
              <Link href={`/u/${encodeURIComponent(m.name)}`} className="font-bold hover:text-accent hover:underline">{m.isSelf ? `${m.name} (you)` : m.name}</Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
