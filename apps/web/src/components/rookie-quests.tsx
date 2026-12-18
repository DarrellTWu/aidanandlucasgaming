import Link from "next/link";
import type { QuestLine } from "@alg/core";
import { dismissChecklistAction } from "@/app/onboarding-actions";

/** The Rookie quest line: seven things to try, in any order, each paying XP (never coins). Hide it any time. */
export function RookieQuestsCard({ line, variant = "board" }: { line: QuestLine; variant?: "board" | "welcome" }) {
  const { quests, doneCount, total, complete, earnedXp, totalXp } = line;
  return (
    <section aria-labelledby="rookie-quests" data-testid="rookie-quests" className="card space-y-3 p-4 sm:p-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="rookie-quests" className="text-2xl">{complete ? "Rookie quests complete" : "Rookie quests"}</h2>
          <p className="mt-1 hidden text-sm font-bold text-muted sm:block">
            {complete ? "Rookie achievement unlocked. You are at the starting line of the leaderboard like everyone else." : `Seven quick things, any order. Earn XP and unlock avatars, frames and badges. ${earnedXp} of ${totalXp} XP so far.`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="chip chip-outline" aria-label={`${doneCount} of ${total} quests done`}>{doneCount} of {total}</span>
          {variant === "board" && (
            <form action={dismissChecklistAction}>
              <button type="submit" aria-label="Hide the Rookie quests" className="btn btn-secondary btn-sm">Hide</button>
            </form>
          )}
        </div>
      </header>
      <div className="xp-track" role="progressbar" aria-label="Rookie quest progress" aria-valuemin={0} aria-valuemax={total} aria-valuenow={doneCount}>
        <span className="xp-fill block" data-empty={doneCount === 0} style={{ width: `${(doneCount / total) * 100}%` }} />
      </div>
      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {quests.map((q) => (
          <li key={q.id}>
            <Link
              href={q.href}
              data-done={q.done ? "true" : "false"}
              data-quest={q.id}
              className={`row flex min-h-12 items-center gap-3 px-3 py-1.5 no-underline hover:bg-surface-2 ${q.done ? "!bg-surface-2" : ""}`}
            >
              <span aria-hidden="true" className={`grid size-7 shrink-0 place-items-center rounded-full border-3 border-line text-sm font-extrabold ${q.done ? "bg-teal" : "bg-white"}`}>
                {q.done ? "\u2713" : ""}
              </span>
              <span className="min-w-0 flex-1">
                <span className={`block text-[15px] font-extrabold leading-tight ${q.done ? "line-through decoration-2" : ""}`}>{q.label}</span>
                <span className="hidden text-xs font-bold text-muted sm:block">{q.hint}</span>
                <span className="sr-only">{q.done ? " (done)" : " (not done yet)"}</span>
              </span>
              <span className={`chip shrink-0 ${q.done ? "chip-outline" : "!bg-yellow !text-ink"}`}>+{q.xp} XP</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
