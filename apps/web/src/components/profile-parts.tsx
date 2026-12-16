import { AchievementIcon } from "./icons";
import { TierBadge } from "./ui";
import type { ProfileView } from "@/lib/types";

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
