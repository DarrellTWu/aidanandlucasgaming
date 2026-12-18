import { redirect } from "next/navigation";
import Link from "next/link";
import { ACHIEVEMENT_CATEGORIES, SHOWCASE_MAX, type AchievementCategory } from "@alg/core";
import { toggleShowcaseAction } from "@/app/achievement-actions";
import { AchievementIcon } from "@/components/icons";
import { ShareButton } from "@/components/share-button";
import { PageHeader, TierBadge } from "@/components/ui";
import { getAchievementsPageData } from "@/lib/achievements-data";
import { getViewer } from "@/lib/data";
import type { AchievementView } from "@/lib/types";
import { getReadyDb } from "@/server/db";
import { grantAchievementsFor } from "@/server/social-services";

export const metadata = { title: "Achievements" };
export const dynamic = "force-dynamic";

const dateFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/New_York" });
const PIN_MSG: Record<string, string> = {
  pinned: "Pinned to your profile.",
  unpinned: "Removed from your profile.",
  limit: `Your showcase is full (${SHOWCASE_MAX} max). Unpin one first.`,
  not_earned: "You can only pin badges you have earned.",
  already: "Already pinned.",
};

function Row({ a, cat, canPin, name }: { a: AchievementView; cat: string; canPin: boolean; name: string }) {
  return (
    <li
      data-testid={a.earned ? "ach-earned" : "ach-locked"}
      data-achievement={a.id}
      className={`flex items-center gap-3 rounded-panel p-3 ${a.earned ? "border-3 border-line bg-surface shadow-btn" : "border-3 border-dashed border-muted bg-surface-2"}`}
    >
      <AchievementIcon id={a.id} tier={a.tier} earned={a.earned} className="h-12 w-12 shrink-0" />
      <div className="min-w-0 flex-1">
        <div className={`flex flex-wrap items-center gap-2 font-display text-base font-semibold ${a.earned ? "" : "text-muted"}`}>
          {a.name} <TierBadge tier={a.tier} />
          {a.pinned && <span className="chip chip-outline !min-h-0 !px-2 !py-0 text-[11px]">Pinned</span>}
        </div>
        <div className="text-xs font-bold text-muted">{a.earned ? a.description : `How: ${a.hint}`}</div>
        <div className="mt-0.5 flex flex-wrap gap-x-3 text-xs font-bold text-muted tabular-nums">
          <span data-testid="ach-rarity">{a.rarity ?? ""}</span>
          <span>{a.xp} XP</span>
          {a.earned && a.earnedAt && <span>Earned {dateFmt.format(a.earnedAt)}</span>}
          {!a.earned && a.pending && <span>Not live yet</span>}
        </div>
      </div>
      {a.earned && (
        <div className="flex shrink-0 flex-col gap-2 sm:flex-row">
        <ShareButton
          path={`/u/${encodeURIComponent(name)}/achievements/${a.id}`}
          title={`${name} unlocked ${a.name}`}
          text={a.rarity ? `${a.rarity} have this badge` : undefined}
          label="Share"
        />
        <form action={toggleShowcaseAction}>
          <input type="hidden" name="id" value={a.id} />
          <input type="hidden" name="cat" value={cat === "All" ? "" : cat} />
          <input type="hidden" name="op" value={a.pinned ? "unpin" : "pin"} />
          <button type="submit" className="btn btn-secondary btn-sm" aria-pressed={a.pinned} disabled={!a.pinned && !canPin} data-testid={a.pinned ? "unpin" : "pin"}>
            {a.pinned ? "Unpin" : "Pin"}
            <span className="sr-only"> {a.name}</span>
          </button>
        </form>
        </div>
      )}
    </li>
  );
}

export default async function AchievementsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const viewer = await getViewer();
  if (!viewer) redirect("/sign-in?next=%2Fme%2Fachievements");
  const sp = await searchParams;
  const catRaw = Array.isArray(sp.cat) ? sp.cat[0] : sp.cat;
  const cat: AchievementCategory | "All" = (ACHIEVEMENT_CATEGORIES as readonly string[]).includes(catRaw ?? "") ? (catRaw as AchievementCategory) : "All";
  const pinMsg = PIN_MSG[(Array.isArray(sp.pin) ? sp.pin[0] : sp.pin) ?? ""];
  const db = await getReadyDb();
  await grantAchievementsFor(db, viewer.id, new Date());
  const data = await getAchievementsPageData(db, viewer.id);
  const list = data.all.filter((a) => cat === "All" || a.category === cat).sort((x, y) => Number(y.earned) - Number(x.earned));
  const canPin = data.pinnedCount < SHOWCASE_MAX;
  const tabs = ["All", ...ACHIEVEMENT_CATEGORIES].map((c) => ({
    href: c === "All" ? "/me/achievements" : `/me/achievements?cat=${encodeURIComponent(c)}`,
    label: `${c} (${data.all.filter((a) => (c === "All" || a.category === c) && a.earned).length}/${data.all.filter((a) => c === "All" || a.category === c).length})`,
    active: c === cat,
  }));
  return (
    <div className="space-y-5">
      <PageHeader title="Achievements" sub="Bragging rights. Cosmetic only: badges pay XP, never coins, and change nothing about odds or ranking.">
        <Link href="/me" className="btn btn-secondary btn-sm">Back to Me</Link>
      </PageHeader>
      <p className="card p-3 text-sm font-bold" data-testid="ach-summary">
        {data.earnedCount} of {data.all.length} earned &middot; {data.xpEarned.toLocaleString("en-US")} XP from badges &middot; {data.pinnedCount} of {SHOWCASE_MAX} pinned to your profile.
        Rarity is the share of players with a bet this season who hold the badge.
      </p>
      {pinMsg && <p role="status" data-testid="pin-status" className="rounded-panel border-3 border-line bg-yellow/40 p-3 text-sm font-bold">{pinMsg}</p>}
      <nav aria-label="Categories" className="no-scrollbar -mx-0.5 flex gap-1.5 overflow-x-auto px-0.5 pb-1">
        {tabs.map((t) => (
          <Link key={t.label} href={t.href} aria-current={t.active ? "page" : undefined} className="pill">
            {t.label}
          </Link>
        ))}
      </nav>
      <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {list.map((a) => (
          <Row key={a.id} a={a} cat={cat} canPin={canPin} name={viewer.displayName} />
        ))}
      </ul>
    </div>
  );
}
