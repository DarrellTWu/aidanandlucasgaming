import Link from "next/link";
import { MISSION_SLOTS, STREAK_FREEZE_MAX } from "@alg/core";
import { rerollMissionAction } from "@/app/progression-actions";
import type { TodayView } from "@/lib/progress-data";
import { MainChip } from "@/components/player-flair";

const CATEGORY_LABEL = { variety: "Variety", competition: "Competition", social: "Social", volume: "Volume" } as const;
const CATEGORY_TONE = { variety: "!bg-teal", competition: "!bg-pink", social: "!bg-yellow", volume: "!bg-lavender" } as const;

function Flame({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className} fill="currentColor" stroke="#1b1340" strokeWidth="1.6" strokeLinejoin="round">
      <path d="M12 2.500c.5 3.500 5.500 6 5.500 11a5.500 5.500 0 0 1-11 0c0-2 1-3.500 2-4.500.2 1.500 1 2.500 2 2.500-.5-3 .5-6 1.500-9z" />
    </svg>
  );
}

function Snowflake({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className} fill="none" stroke="currentColor" strokeWidth="2.200" strokeLinecap="round">
      <path d="M12 2v20M3.500 7l17 10M20.500 7l-17 10" />
    </svg>
  );
}

/**
 * "Today": the play streak (days and freezes held) and up to three daily missions with progress, XP and one
 * free reroll a day. `compact` is the Board card; the full panel lives on /me. XP only, never coins.
 */
export function TodayPanel({ view, compact = false }: { view: TodayView; compact?: boolean }) {
  const { streak, missions, emptySlots, rerollsLeft, missionXp, main } = view;
  const slots = Array.from({ length: MISSION_SLOTS }, (_, i) => missions.find((m) => m.slot === i) ?? null);
  return (
    <section id="today" aria-labelledby={compact ? "today-card-h" : "today-h"} data-testid={compact ? "today-card" : "today-panel"} className="card scroll-mt-24 space-y-3 p-3.5 sm:p-5">
      <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id={compact ? "today-card-h" : "today-h"} className="text-xl sm:text-2xl">Today</h2>
          {main && compact && <MainChip league={main} own />}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span data-testid="streak-chip" className="chip !bg-yellow !text-ink" aria-label={`Play streak: ${streak.current} ${streak.current === 1 ? "day" : "days"}`}>
            <Flame className="h-4 w-4" /> {streak.current} {streak.current === 1 ? "day" : "days"}
          </span>
          <span data-testid="freeze-chip" className="chip chip-outline" title={`A freeze covers a missed day automatically. Earn one every 7 days; hold up to ${STREAK_FREEZE_MAX}.`} aria-label={`Streak freezes: ${streak.freezes} of ${STREAK_FREEZE_MAX}`}>
            <Snowflake /> {streak.freezes} / {STREAK_FREEZE_MAX}
          </span>
        </div>
      </header>
      <p className="text-sm font-bold text-muted">
        {`Streak bonus today: +${streak.todayXp} XP${streak.maxed ? " (max)" : ""}. ${streak.nextFreezeIn === 7 && streak.current > 0 ? "A freeze was just earned." : `${streak.nextFreezeIn} more ${streak.nextFreezeIn === 1 ? "day" : "days"} to your next freeze.`}`}
        {!compact && " Missions never expire; finish one to get a new one tomorrow."}
      </p>
      <ul className={`grid gap-2 ${compact ? "sm:grid-cols-3" : "sm:grid-cols-3"}`} aria-label="Daily missions">
        {slots.map((m, i) =>
          m ? (
            <li key={m.id} data-testid="mission-card" data-mission={m.templateId} className="row flex flex-col gap-2 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className={`chip ${CATEGORY_TONE[m.category]} !text-ink`}>{CATEGORY_LABEL[m.category]}</span>
                <span className="chip chip-outline">+{missionXp} XP</span>
              </div>
              <Link href={m.href} className="text-[15px] font-extrabold leading-tight text-ink no-underline hover:underline">{m.title}</Link>
              {!compact && <p className="text-xs font-bold text-muted">{m.hint}</p>}
              <div className="mt-auto space-y-1">
                <div className="xp-track" role="progressbar" aria-label={`${m.title}: progress`} aria-valuemin={0} aria-valuemax={m.target} aria-valuenow={m.progress}>
                  <span className="xp-fill block" data-empty={m.progress === 0} style={{ width: `${(m.progress / m.target) * 100}%` }} />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold tabular-nums" data-testid="mission-progress">{m.progress} / {m.target}</span>
                  {rerollsLeft > 0 ? (
                    <form action={rerollMissionAction}>
                      <input type="hidden" name="id" value={m.id} />
                      <button type="submit" className="btn btn-secondary btn-sm" data-testid="reroll" aria-label={`Reroll mission: ${m.title}`}>
                        {compact ? "Reroll" : `Reroll (${rerollsLeft} left today)`}
                      </button>
                    </form>
                  ) : null}
                </div>
              </div>
            </li>
          ) : (
            <li key={`empty-${i}`} data-testid="mission-empty" className="row flex min-h-24 flex-col items-center justify-center gap-1 border-dashed !border-muted !bg-surface-2 p-3 text-center">
              <span className="text-sm font-extrabold text-muted">New mission tomorrow</span>
              <span className="text-xs font-bold text-muted">Nice work. It will be waiting.</span>
            </li>
          ),
        )}
      </ul>
      <p className="text-xs font-bold text-muted" data-testid="reroll-note">
        {rerollsLeft > 0 ? `1 free reroll left today. ` : "No rerolls left today; you get one a day. "}
        {emptySlots > 0 ? `${emptySlots} empty ${emptySlots === 1 ? "slot fills" : "slots fill"} tomorrow. ` : ""}
        Missions pay XP only, never coins.
      </p>
    </section>
  );
}
