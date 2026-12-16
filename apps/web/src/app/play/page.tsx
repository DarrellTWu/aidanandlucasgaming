import Link from "next/link";
import { PageHeader } from "@/components/ui";

export const metadata = { title: "Play" };

const MODES = [
  { href: "/contests/duels", title: "Duels", color: "bg-pink", body: "Challenge a friend head to head. Same bankroll, one week, best record wins." },
  { href: "/contests", title: "Tournaments", color: "bg-yellow", body: "Free-entry contests with their own bankroll. Your season wallet is never touched." },
  { href: "/pools", title: "Pools", color: "bg-teal", body: "Survivor, pick’em and prop pick’em. No coins at stake, just your picks." },
];

export default function PlayPage() {
  return (
    <div>
      <PageHeader title="Play" sub="Pick a game mode. All free, all play money." />
      <ul className="grid gap-5 md:grid-cols-3">
        {MODES.map((m) => (
          <li key={m.href}>
            <Link href={m.href} className="card block h-full p-4 hover:-translate-y-0.5">
              <span aria-hidden="true" className={`mb-3 flex h-14 w-14 items-center justify-center rounded-[30%] border-3 border-line font-display text-2xl font-bold ${m.color}`}>
                {m.title[0]}
              </span>
              <h2 className="text-2xl">{m.title}</h2>
              <p className="mt-1.5 text-sm font-bold text-muted">{m.body}</p>
              <span className="btn btn-primary btn-sm mt-4">Open {m.title}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
