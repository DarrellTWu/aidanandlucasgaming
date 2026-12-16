import Link from "next/link";
import { Chip } from "@/components/ui";
import type { CompetitionCardView } from "@/lib/bracket-data";

const KIND_LABEL = { bracket: "Bracket", league: "League" } as const;

export function CompetitionCard({ c }: { c: CompetitionCardView }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 rounded-panel border-3 border-line bg-surface p-4 shadow-btn">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <Chip tone={c.kind === "bracket" ? "pink" : "teal"}>{KIND_LABEL[c.kind]}</Chip>
          <Link href={c.href} className="font-bold hover:text-accent hover:underline">{c.name}</Link>
        </div>
        <p className="mt-0.5 text-xs text-muted">{c.meta}</p>
        <p className="text-xs text-muted">
          {c.statusLabel}
          {c.champion ? ` · Champion: ${c.champion}` : ""}
        </p>
      </div>
      <Link href={c.href} className="btn btn-secondary btn-sm">
        {c.joined ? "Open" : c.status === "open" ? "View and join" : "View"}
      </Link>
    </li>
  );
}
