import Link from "next/link";
import { notFound } from "next/navigation";
import { BRACKET_MIN_ENTRANTS } from "@alg/core";
import { BracketTree } from "@/components/bracket-view";
import { JoinBracketButton, StartBracketButton } from "@/components/competition-forms";
import { InviteLink } from "@/components/invite-link";
import { Chip } from "@/components/ui";
import { getBracketPage } from "@/lib/bracket-data";

export const dynamic = "force-dynamic";
export const metadata = { title: "Bracket" };

export default async function BracketPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ invite?: string }> }) {
  const { id } = await params;
  const { invite } = await searchParams;
  const b = await getBracketPage(id, invite);
  if (!b) notFound();
  const back = b.groupId ? { href: `/groups/${b.groupId}`, label: b.groupName ?? "Group" } : { href: "/play", label: "Play" };
  const seeded = b.rounds.length > 0;

  return (
    <div className="space-y-6">
      <header>
        <Link href={back.href} className="inline-flex min-h-11 items-center text-sm font-bold text-accent hover:underline">&larr; {back.label}</Link>
        <h1 className="text-3xl leading-tight">{b.name}</h1>
        <div className="mt-2 flex flex-wrap gap-1.5">
          <Chip tone="pink">Knockout bracket</Chip>
          <Chip tone="yellow">{b.leagueLabel}</Chip>
          <Chip tone="outline">{b.cadenceLabel}</Chip>
          <Chip>{b.visibility === "group" ? `Group only · ${b.groupName ?? ""}` : "Invite link"}</Chip>
        </div>
        <p className="mt-2 text-sm font-bold text-muted" data-testid="bracket-status">
          {b.status === "open"
            ? `Open to join · first round ${b.startsLabel} · ${b.entrants.length} of ${b.size} players`
            : b.status === "live" && !b.rounds.some((r) => r.matches.some((m) => m.href))
              ? `Seeded · first round starts ${b.startsLabel}`
              : b.statusLabel}
          {b.creatorName ? ` · created by ${b.creatorName}` : ""}
        </p>
      </header>

      <div className="flex flex-wrap items-start gap-3">
        {b.viewer.canJoin && <JoinBracketButton id={b.id} inviteCode={b.viewer.inviteCode} />}
        {b.viewer.canStart && <StartBracketButton id={b.id} />}
        {b.viewer.startBlocker && <p className="self-center text-sm font-bold text-muted">{b.viewer.startBlocker}</p>}
        {!b.viewer.signedIn && (
          <Link href={`/sign-in?next=${encodeURIComponent(`/brackets/${b.id}${invite ? `?invite=${invite}` : ""}`)}`} className="inline-flex min-h-11 items-center text-sm font-bold text-accent underline">
            Sign in to join
          </Link>
        )}
        {b.viewer.signedIn && b.status === "open" && !b.viewer.entered && !b.viewer.canJoin && (
          <p className="self-center text-sm font-bold text-muted">
            {b.visibility === "invite" ? "You need this bracket's invite link to join." : "Joining is closed or the bracket is full."}
          </p>
        )}
      </div>

      {b.status === "final" && b.champion && (
        <p className="card !bg-yellow p-3 font-display text-lg font-semibold" data-testid="bracket-champion">
          {b.champion} is the champion.
        </p>
      )}
      {b.status === "cancelled" && (
        <p className="card !bg-surface-2 p-3 text-sm font-bold text-muted">
          This bracket was cancelled because fewer than {BRACKET_MIN_ENTRANTS} players had joined when the first round began.
        </p>
      )}

      {b.invitePath && b.status === "open" && (
        <section aria-labelledby="invite" className="card !bg-surface-2 p-4">
          <h2 id="invite" className="mb-3 text-xl">Invite friends</h2>
          <InviteLink path={b.invitePath} />
          <p className="mt-2 text-xs text-muted">Anyone with this link can join until the bracket starts. The creator can start it early with {BRACKET_MIN_ENTRANTS} or more players.</p>
        </section>
      )}

      {seeded ? (
        <section aria-labelledby="tree">
          <h2 id="tree" className="mb-1 text-xl">Bracket</h2>
          <p className="mb-3 text-xs font-bold text-muted">
            Each match is a duel over that round&apos;s window; the higher final bankroll advances. A draw sends the higher seed through. Scroll sideways to see every round.
          </p>
          <BracketTree rounds={b.rounds} name={b.name} />
        </section>
      ) : b.status !== "cancelled" ? (
        <p className="card !bg-surface-2 p-3 text-sm font-bold text-muted">
          The bracket is drawn when it starts: players are seeded by duel rating, and if it is not full the top seeds get byes.
        </p>
      ) : null}

      <section aria-labelledby="players">
        <h2 id="players" className="mb-2 text-xl">Players</h2>
        <ul className="card divide-y-2 divide-line/15 overflow-hidden !p-0 text-sm">
          {b.entrants.map((e) => (
            <li key={e.name} className={`flex min-h-11 items-center justify-between gap-2 px-4 py-2 ${e.isSelf ? "bg-yellow/40" : ""}`}>
              <Link href={`/u/${encodeURIComponent(e.name)}`} className="font-bold hover:text-accent hover:underline">{e.isSelf ? `${e.name} (you)` : e.name}</Link>
              <span className="text-xs font-bold text-muted tabular-nums">{e.seed !== null ? `Seed ${e.seed} · rating ${e.rating}` : ""}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
