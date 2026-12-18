import Link from "next/link";
import { redirect } from "next/navigation";
import { QUESTS, fandomSlots, levelProgress, teamCode, teamColor, type League } from "@alg/core";
import { getFandom, getXpTotal } from "@alg/db";
import { saveFandomAction } from "@/app/progression-actions";
import { FandomBadge } from "@/components/player-flair";
import { PageHeader } from "@/components/ui";
import { getViewer } from "@/lib/data";
import { teamName, teamsFor } from "@/lib/progress-data";
import { getReadyDb } from "@/server/db";

export const metadata = { title: "Pick your teams" };
export const dynamic = "force-dynamic";

const LEAGUES: League[] = ["NFL", "NBA"];
const questXp = QUESTS.find((q) => q.id === "pick_teams")!.xp;

export default async function TeamsPage({ searchParams }: { searchParams: Promise<{ saved?: string }> }) {
  const viewer = await getViewer();
  if (!viewer) redirect("/sign-in?next=%2Fme%2Fteams");
  const db = await getReadyDb();
  const [{ saved }, picks, xp] = await Promise.all([searchParams, getFandom(db, viewer.id), getXpTotal(db, viewer.id)]);
  const pickBy = new Map(picks.map((p) => [p.league, p.teamId]));
  const level = levelProgress(xp).level;
  const slots = fandomSlots(level);
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title="Pick your teams" sub={`One favourite per league. Worth ${questXp} XP the first time.`} />
      <div className="card space-y-1 !bg-surface-2 p-4 text-sm font-bold">
        <p>
          Your picks show as a badge next to your name{slots > 0 ? ` (${slots} badge${slots === 1 ? "" : "s"} at level ${level})` : ": the first badge unlocks at level 2, a second at level 5"}.
          Pick a favourite now; it is free at any level. These are fictional teams until a real odds feed is connected.
        </p>
        <p className="text-muted">Fandom is just for show. It never changes odds, coins or your place on a leaderboard.</p>
      </div>
      {saved && (
        <p role="status" data-testid="teams-saved" className="card !bg-teal p-3 text-sm font-extrabold">
          Saved. {picks.length > 0 ? "Check the nav: your XP bar moves when a quest completes." : ""}
        </p>
      )}
      <form action={saveFandomAction} className="space-y-6">
        {LEAGUES.map((league) => (
          <fieldset key={league} className="space-y-3">
            <legend className="mb-1 inline-block rounded-full border-3 border-line bg-yellow px-4 py-1 font-display text-xl font-bold">{league}</legend>
            <div className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-2 lg:grid-cols-3">
              <label className="block">
                <input type="radio" name={league} value="" defaultChecked={!pickBy.has(league)} className="team-pick sr-only" />
                <span className="team-card"><span className="text-muted">No favourite</span></span>
              </label>
              {teamsFor(league).map((t) => (
                <label key={t.id} className="block">
                  <input type="radio" name={league} value={t.id} defaultChecked={pickBy.get(league) === t.id} className="team-pick sr-only" />
                  <span className="team-card">
                    <span className="fandom-badge" style={{ background: teamColor(t.id) }} aria-hidden="true">{teamCode(t.name)}</span>
                    <span className="min-w-0 leading-tight">{t.name}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        ))}
        <div className="sticky bottom-24 flex flex-wrap items-center gap-3 rounded-card border-3 border-line bg-bg p-3 lg:bottom-4">
          <button type="submit" className="btn btn-primary" data-testid="save-teams">Save my teams</button>
          <Link href="/me/locker" className="btn btn-secondary">Open the Locker</Link>
          {picks.length > 0 && (
            <span className="flex flex-wrap items-center gap-1.5 text-sm font-bold">
              Now: {picks.map((p) => <FandomBadge key={p.league} name={teamName(p.league, p.teamId)} teamId={p.teamId} />)}
            </span>
          )}
        </div>
      </form>
    </div>
  );
}
