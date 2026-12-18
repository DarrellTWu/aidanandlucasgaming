import Link from "next/link";
import type { StarterChecklist as Checklist } from "@alg/core";
import { dismissChecklistAction } from "@/app/onboarding-actions";

/** Five things to try, in any order. No timers, no streaks, no urgency: it just sits there until you are done or hide it. */
export function StarterChecklistCard({ checklist }: { checklist: Checklist }) {
  const { items, doneCount, total, complete } = checklist;
  return (
    <section aria-labelledby="starter" data-testid="starter-checklist" className="card space-y-3 p-4 sm:p-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="starter" className="text-2xl">{complete ? "You finished the starter list" : "Your starter list"}</h2>
          <p className="mt-1 hidden text-sm font-bold text-muted sm:block">
            {complete ? "Rookie badge unlocked. Nice work." : "Five things worth trying, in any order, whenever you like."}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="chip chip-outline" aria-label={`${doneCount} of ${total} done`}>{doneCount} of {total}</span>
          <form action={dismissChecklistAction}>
            <button type="submit" aria-label="Hide the starter list" className="btn btn-secondary btn-sm">Hide</button>
          </form>
        </div>
      </header>
      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((i) => (
          <li key={i.id}>
            <Link
              href={i.href}
              data-done={i.done ? "true" : "false"}
              className={`row flex min-h-12 items-center gap-3 px-3 py-1.5 no-underline hover:bg-surface-2 ${i.done ? "!bg-surface-2" : ""}`}
            >
              <span
                aria-hidden="true"
                className={`grid size-7 shrink-0 place-items-center rounded-full border-3 border-line text-sm font-extrabold ${i.done ? "bg-teal" : "bg-white"}`}
              >
                {i.done ? "\u2713" : ""}
              </span>
              <span className="min-w-0">
                <span className={`block text-[15px] font-extrabold leading-tight ${i.done ? "line-through decoration-2" : ""}`}>{i.label}</span>
                <span className="hidden text-xs font-bold text-muted sm:block">{i.hint}</span>
                <span className="sr-only">{i.done ? " (done)" : " (not done yet)"}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
