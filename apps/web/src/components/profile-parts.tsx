import { AchievementIcon } from "./icons";
import { TierBadge } from "./ui";
import Link from "next/link";
import type { ProfileView, TrophyView } from "@/lib/types";

export function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="panel p-3 shadow-btn">
      <dt className="text-xs font-bold text-muted">{label}</dt>
      <dd className="mt-0.5 font-display text-lg font-bold tabular-nums">{value}</dd>
    </div>
  );
}

/** Badge grid: earned badges show tier colour; locked ones are dashed lavender. */
export function BadgeGrid({ achievements }: { achievements: ProfileView["achievements"] }) {
  return (
    <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {achievements.map((a) => (
        <li
          key={a.id}
          data-testid={a.earned ? "badge-earned" : "badge-locked"}
          className={`flex items-center gap-3 rounded-panel p-3 ${a.earned ? "border-3 border-line bg-surface shadow-btn" : "border-3 border-dashed border-muted bg-surface-2"}`}
        >
          <AchievementIcon id={a.id} tier={a.tier} earned={a.earned} className="h-11 w-11 shrink-0" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 font-display text-base font-semibold">
              {a.name} <TierBadge tier={a.tier} />
              {!a.earned && <span className="text-xs font-bold text-muted">Locked</span>}
            </div>
            <div className="text-xs font-bold text-muted">{a.description}</div>
          </div>
        </li>
      ))}
    </ul>
  );
}

const TROPHY_BG: Record<TrophyView["tone"], string> = { champion: "bg-gold", top10: "bg-teal", top100: "bg-pink", win: "bg-yellow" };

function Cup({ tone }: { tone: TrophyView["tone"] }) {
  return (
    <span aria-hidden="true" className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-[30%] border-3 border-line ${TROPHY_BG[tone]}`}>
      <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="#1d1b3a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M7 4h10v5a5 5 0 0 1-10 0V4Z" fill="#fff" />
        <path d="M7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3" />
        <path d="M12 14v4M8.5 20h7" />
      </svg>
    </span>
  );
}

/** Trophy case: board finishes and competition wins. Arcade tiles; an empty state invites the first one. */
export function TrophyCase({ trophies, isSelf }: { trophies: TrophyView[]; isSelf: boolean }) {
  return (
    <section aria-labelledby="trophies" className="space-y-3" data-testid="trophy-case">
      <h2 id="trophies" className="text-xl">Trophy case{trophies.length > 0 ? ` (${trophies.length})` : ""}</h2>
      {trophies.length === 0 ? (
        <p className="text-sm text-muted" data-testid="trophies-empty">
          {isSelf ? "Finish a season in the top 100, a week in the top 10 or win a tournament, bracket or league to fill this shelf." : "No trophies yet."}
        </p>
      ) : (
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {trophies.map((t) => {
            const body = (
              <>
                <Cup tone={t.tone} />
                <div className="min-w-0">
                  <div className="font-display text-base font-semibold leading-tight">
                    {t.title}
                    {t.rank !== null && <span className="ml-1.5 text-sm font-bold text-muted">#{t.rank}</span>}
                  </div>
                  <div className="truncate text-xs font-bold text-muted">{t.detail}</div>
                </div>
              </>
            );
            const cls = "flex items-center gap-3 rounded-panel border-3 border-line bg-surface p-3 shadow-btn";
            return (
              <li key={t.key} data-testid="trophy" data-trophy-kind={t.kind}>
                {t.href ? <Link href={t.href} className={`${cls} hover:bg-surface-2`}>{body}</Link> : <div className={cls}>{body}</div>}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
