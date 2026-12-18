import Link from "next/link";
import { redirect } from "next/navigation";
import { AVATARS, FRAMES, SKINS, TITLES, UNLOCKS, fandomSlots, levelProgress, type CosmeticDef, type CosmeticKind } from "@alg/core";
import { getCosmetics, getFandom, getXpTotal } from "@alg/db";
import { equipAction } from "@/app/progression-actions";
import { FandomBadge, LevelChip, MainChip, PlayerAvatar } from "@/components/player-flair";
import { XpBar } from "@/components/xp-bar";
import { PageHeader } from "@/components/ui";
import { getViewer } from "@/lib/data";
import { getFlair, teamName } from "@/lib/progress-data";
import { getReadyDb } from "@/server/db";

export const metadata = { title: "Locker" };
export const dynamic = "force-dynamic";

function EquipTile({ kind, id, level, current, locked, children, label }: { kind: CosmeticKind; id: string; level: number; current: boolean; locked: boolean; children: React.ReactNode; label: string }) {
  return (
    <form action={equipAction}>
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="id" value={id} />
      <button type="submit" className="tile w-full" aria-pressed={current} disabled={locked} data-item={`${kind}:${id}`} aria-label={locked ? `${label}, unlocks at level ${level}` : label}>
        {children}
        <span className="leading-tight">{label}</span>
        {locked ? <span className="text-[11px] font-extrabold">Level {level}</span> : current ? <span className="text-[11px] font-extrabold">Equipped</span> : null}
      </button>
    </form>
  );
}

function TextGrid({ kind, items, equipped, playerLevel }: { kind: CosmeticKind; items: readonly CosmeticDef[]; equipped: string; playerLevel: number }) {
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
      {items.map((c) => (
        <EquipTile key={c.id} kind={kind} id={c.id} level={c.level} current={equipped === c.id} locked={playerLevel < c.level} label={c.name}>
          {kind === "frame" ? <PlayerAvatar avatar="star" frame={c.id} size={40} /> : null}
        </EquipTile>
      ))}
    </div>
  );
}

export default async function LockerPage() {
  const viewer = await getViewer();
  if (!viewer) redirect("/sign-in?next=%2Fme%2Flocker");
  const db = await getReadyDb();
  const [xp, cos, fandom, flairs] = await Promise.all([getXpTotal(db, viewer.id), getCosmetics(db, viewer.id), getFandom(db, viewer.id), getFlair([viewer.id])]);
  const progress = levelProgress(xp);
  const level = progress.level;
  const slots = fandomSlots(level);
  const next = UNLOCKS.find((u) => u.level > level);
  const flair = flairs.get(viewer.id) ?? null;
  const title = TITLES.find((t) => t.id === cos.title);
  return (
    <div className="space-y-7">
      <PageHeader title="Locker" sub="Avatars, frames, titles and team badges. Cosmetic only: nothing here changes odds, coins or ranking." />
      <section className="card flex flex-wrap items-center gap-4 p-4" aria-label="Your look">
        <PlayerAvatar avatar={cos.avatar} frame={cos.frame} size={72} name={viewer.displayName} />
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="break-words text-2xl">{viewer.displayName}</h2>
            <LevelChip level={level} />
            {flair?.fandom.map((f) => <FandomBadge key={f.league} name={f.name} teamId={f.teamId} />)}
            {flair?.main && <MainChip league={flair.main} own />}
          </div>
          {title && <p className="text-sm font-extrabold text-muted" data-testid="equipped-title">{title.name}</p>}
          <p className="text-sm font-bold text-muted tabular-nums" data-testid="locker-xp">
            Level {level} &middot; {progress.xp.toLocaleString("en-US")} XP{` · ${progress.into} / ${progress.needed} to level ${level + 1}`}
          </p>
          {next && <p className="text-sm font-bold">Next unlock at level {next.level}: {next.label}</p>}
        </div>
        <div className="w-full sm:w-auto"><XpBar progress={progress} /></div>
      </section>

      <section className="space-y-3" aria-labelledby="locker-avatars">
        <h2 id="locker-avatars" className="text-2xl">Avatars</h2>
        {(["Starter", "Arcade"] as const).map((pack) => (
          <div key={pack} className="space-y-2">
            <h3 className="text-sm font-extrabold uppercase tracking-wide text-muted">{pack} pack{pack === "Arcade" ? " (level 3)" : ""}</h3>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-8">
              {AVATARS.filter((a) => a.pack === pack).map((a) => (
                <EquipTile key={a.id} kind="avatar" id={a.id} level={a.level} current={cos.avatar === a.id} locked={level < a.level} label={a.name}>
                  <PlayerAvatar avatar={a.id} frame={cos.frame} size={44} />
                </EquipTile>
              ))}
            </div>
          </div>
        ))}
      </section>

      <section className="space-y-3" aria-labelledby="locker-frames">
        <h2 id="locker-frames" className="text-2xl">Frames</h2>
        <TextGrid kind="frame" items={FRAMES} equipped={cos.frame} playerLevel={level} />
      </section>

      <section className="space-y-3" aria-labelledby="locker-titles">
        <h2 id="locker-titles" className="text-2xl">Titles</h2>
        <TextGrid kind="title" items={TITLES} equipped={cos.title} playerLevel={level} />
      </section>

      <section className="space-y-3" aria-labelledby="locker-skins">
        <h2 id="locker-skins" className="text-2xl">Slip skins</h2>
        <p className="text-sm font-bold text-muted">Coming soon: you can equip a skin now, and the bet slip will wear it in a later update.</p>
        <TextGrid kind="skin" items={SKINS} equipped={cos.skin} playerLevel={level} />
      </section>

      <section className="space-y-3" aria-labelledby="locker-fandom">
        <h2 id="locker-fandom" className="text-2xl">Fandom badges</h2>
        <p className="text-sm font-bold text-muted">
          {slots === 0 ? "Your first badge slot unlocks at level 2 and a second at level 5." : `You show ${slots} badge${slots === 1 ? "" : "s"} next to your name at level ${level}${slots < 2 ? "; a second slot unlocks at level 5" : ""}.`}
        </p>
        {fandom.length === 0 ? (
          <p className="text-sm font-bold">No favourites yet. <Link href="/me/teams" className="text-accent underline">Pick your teams</Link> to earn XP.</p>
        ) : (
          <ul className="flex flex-wrap items-center gap-3">
            {fandom.map((f, i) => (
              <li key={f.league} className="row flex items-center gap-2 px-3 py-1.5 text-sm font-extrabold">
                <FandomBadge name={teamName(f.league, f.teamId)} teamId={f.teamId} />
                {teamName(f.league, f.teamId)}
                <span className="text-xs text-muted">{i < slots ? "shown" : "hidden until a slot unlocks"}</span>
              </li>
            ))}
          </ul>
        )}
        <Link href="/me/teams" className="btn btn-secondary btn-sm">Change my teams</Link>
      </section>
    </div>
  );
}
