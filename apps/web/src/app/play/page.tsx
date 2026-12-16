import Link from "next/link";
import { CompetitionCard } from "@/components/competition-cards";
import { BracketForm } from "@/components/competition-forms";
import { PageHeader } from "@/components/ui";
import { getBracketFormOptions, getPlayCompetitions } from "@/lib/bracket-data";

export const metadata = { title: "Play" };
export const dynamic = "force-dynamic";

const MODES = [
  { href: "/contests/duels", title: "Duels", color: "bg-pink", body: "Challenge a friend head to head. Same bankroll, one week, best record wins." },
  { href: "/contests", title: "Tournaments", color: "bg-yellow", body: "Free-entry contests with their own bankroll. Your season wallet is never touched." },
  { href: "/pools", title: "Pools", color: "bg-teal", body: "Survivor, pick’em and prop pick’em. No coins at stake, just your picks." },
  { href: "#brackets-leagues", title: "Brackets", color: "bg-purple text-white", body: "Knockout rounds of daily or weekly duels. Winners advance to a champion." },
  { href: "#brackets-leagues", title: "Leagues", color: "bg-yellow", body: "A month of weekly duels in your group, with standings and playoffs." },
];

export default async function PlayPage() {
  const comps = await getPlayCompetitions();
  return (
    <div className="space-y-8">
      <div>
        <PageHeader title="Play" sub="Pick a game mode. All free, all play money." />
        <ul className="grid gap-5 md:grid-cols-3">
          {MODES.map((m) => (
            <li key={m.title}>
              <Link href={m.href} className="card block h-full p-4 hover:-translate-y-0.5">
                <span aria-hidden="true" className={`mb-3 flex h-14 w-14 items-center justify-center rounded-[30%] border-3 border-line font-display text-2xl font-bold ${m.color}`}>
                  {m.title[0]}
                </span>
                <h2 className="text-2xl">{m.title}</h2>
                <p className="mt-1.5 text-sm font-bold text-muted">{m.body}</p>
                <span className="btn btn-primary btn-sm mt-4">{m.href.startsWith("#") ? `About ${m.title.toLowerCase()}` : `Open ${m.title}`}</span>
              </Link>
            </li>
          ))}
        </ul>
      </div>

      <section id="brackets-leagues" aria-labelledby="comp-h" className="scroll-mt-20">
        <h2 id="comp-h" className="mb-1 text-2xl">Brackets and leagues</h2>
        <p className="mb-3 text-sm font-bold text-muted">
          Brackets and leagues are made of duels. Start a league or a group bracket from the group page; make an invite-link bracket below.
        </p>
        {!comps.signedIn ? (
          <p className="text-sm font-bold text-muted">
            <Link href="/sign-in?next=%2Fplay" className="text-accent underline">Sign in</Link> to see yours and start one.
          </p>
        ) : (
          <>
            {comps.items.length === 0 ? (
              <p className="mb-3 text-sm font-bold text-muted">None yet. Open one of your <Link href="/social" className="text-accent underline">groups</Link> to start a league or bracket.</p>
            ) : (
              <ul className="mb-4 space-y-2">
                {comps.items.map((c) => (
                  <CompetitionCard key={`${c.kind}-${c.id}`} c={c} />
                ))}
              </ul>
            )}
            <div className="card p-4">
              <h3 className="mb-3 text-lg">Create an invite-link bracket</h3>
              <BracketForm options={getBracketFormOptions()} idPrefix="pb" />
            </div>
          </>
        )}
      </section>
    </div>
  );
}
