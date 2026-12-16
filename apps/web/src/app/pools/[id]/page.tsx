import Link from "next/link";
import { notFound } from "next/navigation";
import { PROP_ENTRY_MAX, PROP_ENTRY_MIN } from "@alg/core";
import { Card, Chip } from "@/components/ui";
import { JoinPoolButton, PickemForm, PropsForm, SurvivorPicker } from "@/components/pool-forms";
import { getPoolPage, resultWord, type PickHistoryView, type PoolPageView, type StandingRowView } from "@/lib/pool-data";

export const dynamic = "force-dynamic";
export const metadata = { title: "Pool" };

function Standings({ rows, caption }: { rows: StandingRowView[]; caption: string }) {
  if (rows.length === 0) return <p className="text-sm font-bold text-muted">No entrants yet.</p>;
  return (
    <div className="card overflow-x-auto !p-0">
      <table className="w-full text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="border-b-3 border-line bg-surface-2 text-left text-xs font-extrabold uppercase tracking-wide text-muted">
          <tr><th scope="col" className="px-4 py-3">#</th><th scope="col" className="px-4 py-3">Player</th><th scope="col" className="px-4 py-3 text-right">Points</th><th scope="col" className="hidden px-4 py-3 sm:table-cell">Detail</th></tr>
        </thead>
        <tbody className="divide-y-2 divide-line/15">
          {rows.map((r) => (
            <tr key={r.userId} className={r.isSelf ? "bg-yellow/40" : undefined}>
              <td className="px-4 py-2.5 font-display font-bold tabular-nums">{r.rank}</td>
              <td className="px-4 py-2.5 font-bold">{r.displayName}{r.isSelf && <> <Chip tone="teal" className="!min-h-0 !py-0 !text-[11px]">You</Chip></>}</td>
              <td className="px-4 py-2.5 text-right font-display text-base font-bold tabular-nums">{r.score}</td>
              <td className="hidden px-4 py-2.5 text-muted sm:table-cell">{r.detail}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function History({ rows }: { rows: PickHistoryView[] }) {
  if (rows.length === 0) return <p className="text-sm font-bold text-muted">No picks yet. Other entrants&apos; picks appear here once their game starts.</p>;
  return (
    <ul className="space-y-3">
      {rows.map((h) => (
        <li key={h.userId} className="card !shadow-btn p-3 text-sm">
          <p className="mb-1.5 font-display text-base font-semibold">{h.isSelf ? "You" : h.displayName}</p>
          <ul className="space-y-1">
            {h.picks.map((p, i) => (
              <li key={i} className="flex items-baseline justify-between gap-2 border-t-2 border-line/10 pt-1 font-bold first:border-0 first:pt-0">
                {p.label === null ? (
                  <span className="text-xs text-muted">Pick hidden until the game starts</span>
                ) : (
                  <span>{p.label} <span className="text-xs text-muted">{p.context}</span></span>
                )}
                <span className="text-xs text-muted">{p.label === null ? "" : resultWord(p.result)}</span>
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}

function RoundTabs({ pool }: { pool: PoolPageView }) {
  if (pool.rounds.length <= 1) return null;
  return (
    <nav aria-label="Rounds" className="no-scrollbar -mx-1 mb-3 flex gap-1.5 overflow-x-auto px-1 pb-1">
      {pool.rounds.map((r) => (
        <Link
          key={r.key}
          href={`/pools/${pool.id}?round=${r.key}`}
          aria-current={r.selected ? "page" : undefined}
          className="pill !min-h-11 !px-4 !text-sm"
        >
          {r.label}
        </Link>
      ))}
    </nav>
  );
}

export default async function PoolPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ round?: string }> }) {
  const { id } = await params;
  const { round } = await searchParams;
  const pool = await getPoolPage(id, round);
  if (!pool) notFound();
  const sv = pool.survivor;
  const live = pool.status === "open" || pool.status === "live";

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link href="/pools" className="inline-flex min-h-11 items-center text-sm font-bold text-accent hover:underline">&larr; Pools</Link>
          <h1 className="text-3xl leading-tight">{pool.name}</h1>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <Chip tone="yellow">{pool.kindLabel}</Chip>
            <Chip tone="outline">{pool.league}</Chip>
            <Chip tone="outline">{pool.windowLabel}</Chip>
            <Chip>{pool.visibilityLabel}{pool.groupName ? ` · ${pool.groupName}` : ""}</Chip>
            <Chip tone="teal">{pool.statusLabel}</Chip>
          </div>
        </div>
        {!pool.entered && pool.signedIn && live && !pool.joinBlocked && <JoinPoolButton id={pool.id} />}
        {pool.entered && <Chip tone="teal" className="!min-h-9 !border-3 !border-line !text-sm">You&apos;re in</Chip>}
      </header>

      {!pool.signedIn && (
        <p className="text-sm font-bold text-muted">
          <Link href={`/sign-in?next=%2Fpools%2F${pool.id}`} className="text-accent underline">Sign in</Link> to join this pool.
        </p>
      )}
      {pool.signedIn && !pool.entered && pool.joinBlocked && <p className="text-sm text-muted">{pool.joinBlocked}</p>}
      {pool.status === "final" && pool.winnerNames.length > 0 && (
        <p className="card !bg-yellow p-3 text-sm font-bold">
          {pool.winnerNames.length === 1 ? "Winner" : "Co-winners"}: <strong>{pool.winnerNames.join(", ")}</strong>
        </p>
      )}

      <Card aria-labelledby="rules">
        <h2 id="rules" className="mb-2 text-xl">How it works</h2>
        <ul className="list-disc space-y-1 pl-5 text-sm font-bold text-muted">
          {pool.rules.map((r) => <li key={r}>{r}</li>)}
        </ul>
        {pool.kind === "survivor" && pool.deadlineLabel && !pool.entered && !pool.joinBlocked && (
          <p className="mt-2 text-xs text-muted">Entry closes at the first kickoff: {pool.deadlineLabel}.</p>
        )}
        {pool.kind === "prop_pickem" && (
          <table className="mt-3 rounded-row border-3 border-line text-xs">
            <caption className="mb-1 text-left text-muted">Points when every pick hits</caption>
            <tbody>
              <tr>{pool.propPayouts.map((p) => <th key={p.picks} scope="col" className="px-3 py-1 text-left font-normal text-muted">{p.picks} picks</th>)}</tr>
              <tr>{pool.propPayouts.map((p) => <td key={p.picks} className="px-3 py-1 tabular-nums">{p.points} pts</td>)}</tr>
            </tbody>
          </table>
        )}
      </Card>

      {pool.rounds.length > 0 && <RoundTabs pool={pool} />}

      {/* ---- picks ---- */}
      {pool.entered && live && pool.selectedRound && (
        <section aria-labelledby="picks">
          <h2 id="picks" className="mb-2 text-xl">{pool.kind === "survivor" ? `Choose one team for ${pool.selectedRound.label}` : `Your picks · ${pool.selectedRound.label}`}</h2>
          {pool.kind === "survivor" && sv && (
            sv.canPick && sv.activeRoundKey === pool.selectedRound.key ? (
              <>
                <p className="mb-3 text-sm font-bold text-muted">
                  Pick one team to win. Each team can be used once per season. Change your pick any time before that game kicks off
                  {sv.firstKickoffLabel ? `. No pick by the first kickoff (${sv.firstKickoffLabel}) means you are out` : ""}.
                </p>
                <SurvivorPicker poolId={pool.id} games={pool.games} usedTeams={sv.usedTeams} usedRounds={sv.usedRounds} />
              </>
            ) : sv.myStatus === "eliminated" ? (
              <p className="text-sm font-bold text-muted">You&apos;re out: {sv.myEliminationNote}. You can still follow the standings below.</p>
            ) : sv.myStatus === "winner" ? (
              <p className="text-sm">You won this pool.</p>
            ) : sv.activeRoundLabel ? (
              <p className="text-sm text-muted">Picks are being made for {sv.activeRoundLabel}.{" "}
                <Link href={`/pools/${pool.id}?round=${sv.activeRoundKey}`} className="text-accent underline">Go there</Link>
              </p>
            ) : (
              <p className="text-sm text-muted">No round is open for picks right now.</p>
            )
          )}
          {pool.kind === "pickem" && (
            pool.games.length === 0 ? <p className="text-sm text-muted">No games in this round yet.</p> : (
              <PickemForm key={pool.selectedRound.key} poolId={pool.id} roundKey={pool.selectedRound.key} games={pool.games} confidence={pool.confidence} />
            )
          )}
          {pool.kind === "prop_pickem" && (
            pool.propGames.length === 0 ? <p className="text-sm text-muted">No games in this round yet.</p> : (
              <PropsForm
                key={pool.selectedRound.key}
                poolId={pool.id}
                roundKey={pool.selectedRound.key}
                games={pool.propGames}
                initial={pool.myPropPicks}
                locked={pool.propLocked}
                max={PROP_ENTRY_MAX}
                min={PROP_ENTRY_MIN}
              />
            )
          )}
        </section>
      )}

      {pool.kind === "survivor" && !pool.entered && pool.games.length > 0 && pool.selectedRound && (
        <section aria-labelledby="slate">
          <h2 id="slate" className="mb-2 text-xl">{pool.selectedRound.label}</h2>
          <ul className="card space-y-1 !shadow-btn p-3 text-sm font-bold text-muted">
            {pool.games.map((g) => <li key={g.eventId}>{g.label} &middot; {g.statusText}</li>)}
          </ul>
        </section>
      )}

      {/* ---- standings ---- */}
      <section aria-labelledby="standings">
        <h2 id="standings" className="mb-2 text-xl">{pool.kind === "survivor" ? "Alive and eliminated" : "Standings"}</h2>
        {sv ? (
          sv.rows.length === 0 ? <p className="text-sm font-bold text-muted">No entrants yet.</p> : (
            <>
            <p className="mb-3 flex items-baseline gap-2">
              <span className="font-display text-3xl font-bold tabular-nums">{sv.rows.filter((r) => r.status !== "eliminated").length}</span>
              <span className="text-sm font-bold text-muted">alive</span>
              <span className="ml-3 font-display text-3xl font-bold tabular-nums">{sv.rows.filter((r) => r.status === "eliminated").length}</span>
              <span className="text-sm font-bold text-muted">eliminated</span>
            </p>
            <ul className="card divide-y-2 divide-line/15 overflow-hidden !p-0 text-sm">
              {sv.rows.map((r) => (
                <li key={r.userId} className={`px-4 py-2.5 ${r.isSelf ? "bg-yellow/40" : ""}`}>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-bold">{r.displayName}{r.isSelf && <> <Chip tone="teal" className="!min-h-0 !py-0 !text-[11px]">You</Chip></>}</span>
                    <span className={`text-xs font-extrabold ${r.status === "eliminated" ? "text-muted" : "text-accent"}`}>{r.note}</span>
                  </div>
                  {r.rounds.length > 0 && (
                    <p className="mt-1 text-xs font-bold text-muted">
                      {r.rounds.map((x) => `${x.label}: ${x.text}${x.outcome === "survived" ? " ✓" : x.outcome === "eliminated" ? " ✗" : x.outcome === "cancelled" ? " (cancelled, survived)" : ""}`).join(" · ")}
                    </p>
                  )}
                </li>
              ))}
            </ul>
            </>
          )
        ) : (
          <div className="space-y-4">
            <div>
              <h3 className="mb-1.5 text-base">Cumulative</h3>
              <Standings rows={pool.standings} caption={`Standings for ${pool.name}`} />
            </div>
            {pool.kind === "pickem" && pool.selectedRound && (
              <div>
                <h3 className="mb-1.5 text-base">{pool.selectedRound.label}</h3>
                <Standings rows={pool.roundStandings} caption={`Round standings for ${pool.name}`} />
              </div>
            )}
          </div>
        )}
      </section>

      <section aria-labelledby="history">
        <h2 id="history" className="mb-2 text-xl">Pick history{pool.kind !== "survivor" && pool.selectedRound ? ` · ${pool.selectedRound.label}` : ""}</h2>
        <p className="mb-2 text-xs font-bold text-muted">Other players&apos; picks stay hidden until their game starts.</p>
        <History rows={pool.history} />
      </section>
    </div>
  );
}
