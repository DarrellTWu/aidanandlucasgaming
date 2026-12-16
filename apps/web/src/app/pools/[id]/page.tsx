import Link from "next/link";
import { notFound } from "next/navigation";
import { PROP_ENTRY_MAX, PROP_ENTRY_MIN } from "@alg/core";
import { JoinPoolButton, PickemForm, PropsForm, SurvivorPicker } from "@/components/pool-forms";
import { getPoolPage, resultWord, type PickHistoryView, type PoolPageView, type StandingRowView } from "@/lib/pool-data";

export const dynamic = "force-dynamic";
export const metadata = { title: "Pool" };

function Standings({ rows, caption }: { rows: StandingRowView[]; caption: string }) {
  if (rows.length === 0) return <p className="text-sm text-muted">No entrants yet.</p>;
  return (
    <div className="overflow-x-auto rounded-lg border border-line bg-surface">
      <table className="w-full text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="text-left text-xs text-muted">
          <tr><th scope="col" className="px-4 py-2">#</th><th scope="col" className="px-4 py-2">Player</th><th scope="col" className="px-4 py-2 text-right">Points</th><th scope="col" className="hidden px-4 py-2 sm:table-cell">Detail</th></tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((r) => (
            <tr key={r.userId} className={r.isSelf ? "bg-surface-2" : undefined}>
              <td className="px-4 py-2 tabular-nums">{r.rank}</td>
              <td className="px-4 py-2">{r.displayName}{r.isSelf ? " (you)" : ""}</td>
              <td className="px-4 py-2 text-right tabular-nums">{r.score}</td>
              <td className="hidden px-4 py-2 text-muted sm:table-cell">{r.detail}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function History({ rows }: { rows: PickHistoryView[] }) {
  if (rows.length === 0) return <p className="text-sm text-muted">No picks yet. Other entrants&apos; picks appear here once their game starts.</p>;
  return (
    <ul className="space-y-3">
      {rows.map((h) => (
        <li key={h.userId} className="rounded-lg border border-line bg-surface p-3 text-sm">
          <p className="mb-1 font-medium">{h.isSelf ? "You" : h.displayName}</p>
          <ul className="space-y-1">
            {h.picks.map((p, i) => (
              <li key={i} className="flex items-baseline justify-between gap-2">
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
    <nav aria-label="Rounds" className="mb-3 flex flex-wrap gap-1">
      {pool.rounds.map((r) => (
        <Link
          key={r.key}
          href={`/pools/${pool.id}?round=${r.key}`}
          aria-current={r.selected ? "page" : undefined}
          className={`rounded-md px-3 py-1.5 text-xs ${r.selected ? "bg-surface-2 text-ink" : "text-muted hover:bg-surface hover:text-ink"}`}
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
          <p className="text-xs text-muted"><Link href="/pools" className="hover:text-ink hover:underline">&larr; Pools</Link></p>
          <h1 className="mt-1 text-xl font-semibold">{pool.name}</h1>
          <p className="mt-1 text-sm text-muted">
            {pool.kindLabel} &middot; {pool.league} &middot; {pool.windowLabel} &middot; {pool.visibilityLabel}
            {pool.groupName ? ` · ${pool.groupName}` : ""} &middot; {pool.statusLabel}
          </p>
        </div>
        {!pool.entered && pool.signedIn && live && !pool.joinBlocked && <JoinPoolButton id={pool.id} />}
        {pool.entered && <span className="rounded-full border border-line px-3 py-1 text-xs text-muted">You&apos;re in</span>}
      </header>

      {!pool.signedIn && (
        <p className="text-sm text-muted">
          <Link href={`/sign-in?next=%2Fpools%2F${pool.id}`} className="text-accent underline">Sign in</Link> to join this pool.
        </p>
      )}
      {pool.signedIn && !pool.entered && pool.joinBlocked && <p className="text-sm text-muted">{pool.joinBlocked}</p>}
      {pool.status === "final" && pool.winnerNames.length > 0 && (
        <p className="rounded-lg border border-accent/40 bg-accent/10 p-3 text-sm">
          {pool.winnerNames.length === 1 ? "Winner" : "Co-winners"}: <strong>{pool.winnerNames.join(", ")}</strong>
        </p>
      )}

      <section aria-labelledby="rules" className="rounded-lg border border-line bg-surface p-4">
        <h2 id="rules" className="mb-2 text-sm font-semibold">How it works</h2>
        <ul className="list-disc space-y-1 pl-5 text-sm text-muted">
          {pool.rules.map((r) => <li key={r}>{r}</li>)}
        </ul>
        {pool.kind === "survivor" && pool.deadlineLabel && !pool.entered && !pool.joinBlocked && (
          <p className="mt-2 text-xs text-muted">Entry closes at the first kickoff: {pool.deadlineLabel}.</p>
        )}
        {pool.kind === "prop_pickem" && (
          <table className="mt-3 text-xs">
            <caption className="mb-1 text-left text-muted">Points when every pick hits</caption>
            <tbody>
              <tr>{pool.propPayouts.map((p) => <th key={p.picks} scope="col" className="px-3 py-1 text-left font-normal text-muted">{p.picks} picks</th>)}</tr>
              <tr>{pool.propPayouts.map((p) => <td key={p.picks} className="px-3 py-1 tabular-nums">{p.points} pts</td>)}</tr>
            </tbody>
          </table>
        )}
      </section>

      {pool.rounds.length > 0 && <RoundTabs pool={pool} />}

      {/* ---- picks ---- */}
      {pool.entered && live && pool.selectedRound && (
        <section aria-labelledby="picks">
          <h2 id="picks" className="mb-2 text-sm font-semibold">Your picks &middot; {pool.selectedRound.label}</h2>
          {pool.kind === "survivor" && sv && (
            sv.canPick && sv.activeRoundKey === pool.selectedRound.key ? (
              <>
                <p className="mb-3 text-sm text-muted">
                  Pick one team to win. Rule: a pick must be in before the round&apos;s first kickoff{sv.firstKickoffLabel ? ` (${sv.firstKickoffLabel})` : ""}; each pick locks when its own game starts.
                  {sv.usedTeams.length > 0 && <> Already used: {sv.usedTeams.join(", ")}.</>}
                </p>
                <SurvivorPicker poolId={pool.id} games={pool.games} usedTeams={sv.usedTeams} />
              </>
            ) : sv.myStatus === "eliminated" ? (
              <p className="text-sm text-muted">You&apos;re out: {sv.myEliminationNote}. You can still follow the standings below.</p>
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
          <h2 id="slate" className="mb-2 text-sm font-semibold">{pool.selectedRound.label}</h2>
          <ul className="space-y-1 text-sm text-muted">
            {pool.games.map((g) => <li key={g.eventId}>{g.label} &middot; {g.statusText}</li>)}
          </ul>
        </section>
      )}

      {/* ---- standings ---- */}
      <section aria-labelledby="standings">
        <h2 id="standings" className="mb-2 text-sm font-semibold">{pool.kind === "survivor" ? "Alive and eliminated" : "Standings"}</h2>
        {sv ? (
          sv.rows.length === 0 ? <p className="text-sm text-muted">No entrants yet.</p> : (
            <ul className="divide-y divide-line rounded-lg border border-line bg-surface text-sm">
              {sv.rows.map((r) => (
                <li key={r.userId} className={`px-4 py-2 ${r.isSelf ? "bg-surface-2" : ""}`}>
                  <div className="flex items-baseline justify-between gap-2">
                    <span>{r.displayName}{r.isSelf ? " (you)" : ""}</span>
                    <span className={`text-xs ${r.status === "eliminated" ? "text-muted" : "text-accent"}`}>{r.note}</span>
                  </div>
                  {r.rounds.length > 0 && (
                    <p className="mt-1 text-xs text-muted">
                      {r.rounds.map((x) => `${x.label}: ${x.text}${x.outcome === "survived" ? " ✓" : x.outcome === "eliminated" ? " ✗" : x.outcome === "cancelled" ? " (cancelled, survived)" : ""}`).join(" · ")}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )
        ) : (
          <div className="space-y-4">
            <div>
              <h3 className="mb-1 text-xs text-muted">Cumulative</h3>
              <Standings rows={pool.standings} caption={`Standings for ${pool.name}`} />
            </div>
            {pool.kind === "pickem" && pool.selectedRound && (
              <div>
                <h3 className="mb-1 text-xs text-muted">{pool.selectedRound.label}</h3>
                <Standings rows={pool.roundStandings} caption={`Round standings for ${pool.name}`} />
              </div>
            )}
          </div>
        )}
      </section>

      <section aria-labelledby="history">
        <h2 id="history" className="mb-2 text-sm font-semibold">Pick history{pool.kind !== "survivor" && pool.selectedRound ? ` · ${pool.selectedRound.label}` : ""}</h2>
        <p className="mb-2 text-xs text-muted">Other players&apos; picks stay hidden until their game starts.</p>
        <History rows={pool.history} />
      </section>
    </div>
  );
}
