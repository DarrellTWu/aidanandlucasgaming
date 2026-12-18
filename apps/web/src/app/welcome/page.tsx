import Link from "next/link";
import { redirect } from "next/navigation";
import { DAILY_ALLOWANCE } from "@alg/core";
import { ButtonLink } from "@/components/ui";
import { formatCoins } from "@/lib/coins";
import { getViewer, getWallet } from "@/lib/data";
import { SeasonPrizeBanner } from "@/components/season-prize-banner";
import { RookieQuestsCard } from "@/components/rookie-quests";
import { getQuestCard } from "@/lib/progress-data";
import { deriveQuests, emptyQuestFacts } from "@alg/core";

export const metadata = { title: "Welcome" };
export const dynamic = "force-dynamic";

const STEPS = [
  { title: "How odds work", tag: "60 sec", body: "What +150 means, and why parlays pay more and hit less.", href: "/learn/odds", cta: "Learn odds", variant: "yellow" },
  { title: "Place your first bet", tag: "Board", body: "Tap a price on any game, set a stake and lock it in.", href: "/", cta: "Go to the Board", variant: "primary" },
  { title: "Play with friends", tag: "Groups", body: "Start a private group or join one with an invite link. It is better together.", href: "/groups", cta: "Create or join", variant: "purple" },
] as const;

export default async function WelcomePage() {
  const viewer = await getViewer();
  if (!viewer) redirect("/sign-up");
  const wallet = await getWallet();
  const quests = (await getQuestCard()) ?? deriveQuests(emptyQuestFacts());
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="card space-y-2 !bg-yellow p-5 sm:p-6">
        <p className="text-sm font-extrabold uppercase tracking-wide">Welcome, {viewer.displayName}</p>
        <h1 className="text-3xl leading-tight sm:text-4xl" data-testid="welcome-headline">
          You&apos;ve got {formatCoins(wallet?.balance ?? 0)} coins to play with
        </h1>
        <p className="text-[15px] font-bold">
          That includes {formatCoins(DAILY_ALLOWANCE)} for every day of {wallet?.seasonLabel ?? "this season"} so far, and {formatCoins(DAILY_ALLOWANCE)} more lands each day. It is all play money: no cash in, no cash out. Pick whatever
          you want to do first, in any order.
        </p>
      </header>
      <SeasonPrizeBanner compact linkToBoard />
      <RookieQuestsCard line={quests} variant="welcome" />
      <ul className="grid gap-4 sm:grid-cols-3">
        {STEPS.map((s) => (
          <li key={s.href} className="card flex flex-col gap-3 p-4">
            <span className="chip chip-outline self-start">{s.tag}</span>
            <h2 className="text-xl leading-tight">{s.title}</h2>
            <p className="flex-1 text-sm font-bold text-muted">{s.body}</p>
            <ButtonLink href={s.href} variant={s.variant}>{s.cta}</ButtonLink>
          </li>
        ))}
      </ul>
      <p className="text-sm font-bold text-muted">
        Want to look around first? <Link href="/" className="text-accent underline">Skip to the Board</Link>. You&apos;ll find the
        Rookie quests there whenever you want them.
      </p>
    </div>
  );
}
