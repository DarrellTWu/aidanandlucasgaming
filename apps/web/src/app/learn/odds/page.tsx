import Link from "next/link";
import { MAX_PARLAY_LEGS, MIN_STAKE, parlayTable } from "@alg/core";
import { MarkOddsRead } from "@/components/mark-odds-read";
import { PriceExplorer } from "@/components/price-explorer";
import { ButtonLink, Card, PageHeader } from "@/components/ui";
import { getViewer } from "@/lib/data";
import { formatOdds } from "@/lib/odds-math";

export const metadata = { title: "How odds work" };
export const dynamic = "force-dynamic";

const SAMPLE = -110;
const pct = (p: number) => `${Math.round(p * 1000) / 10}%`;

export default async function LearnOddsPage() {
  const viewer = await getViewer();
  const rows = parlayTable(SAMPLE, 4);
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      {viewer && <MarkOddsRead />}
      <PageHeader title="How odds work" sub="About 60 seconds. Play money only, so this is just for fun and understanding." />

      <Card aria-labelledby="odds-1" className="space-y-4 sm:p-5">
        <div>
          <p className="chip chip-outline mb-2">1 of 3</p>
          <h2 id="odds-1" className="text-2xl">What the number means</h2>
          <p className="mt-1 text-[15px] font-bold text-muted">
            American odds show what a 100-coin stake pays. Try a few prices and drag the stake.
          </p>
        </div>
        <PriceExplorer minStake={MIN_STAKE} maxStake={1000} />
      </Card>

      <Card aria-labelledby="odds-2" className="space-y-4 sm:p-5">
        <div>
          <p className="chip chip-outline mb-2">2 of 3</p>
          <h2 id="odds-2" className="text-2xl">Singles vs. parlays</h2>
          <p className="mt-1 text-[15px] font-bold text-muted">
            A parlay chains picks together: every leg multiplies the payout <em>and</em> the chance of missing. Here is
            what happens with {rows.length} legs at {formatOdds(SAMPLE)} each (up to {MAX_PARLAY_LEGS} legs on a slip).
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[320px] border-separate border-spacing-0 text-left text-[15px]" data-testid="parlay-table">
            <caption className="sr-only">Payout and hit chance for 1 to 4 legs at {formatOdds(SAMPLE)} each</caption>
            <thead>
              <tr className="text-xs font-extrabold uppercase tracking-wide text-muted">
                <th scope="col" className="border-b-3 border-line py-2 pr-2">Legs</th>
                <th scope="col" className="border-b-3 border-line py-2 pr-2">Pays</th>
                <th scope="col" className="border-b-3 border-line py-2 pr-2">Hit chance</th>
                <th scope="col" className="border-b-3 border-line py-2 text-right">Avg. back per 100</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.legs}>
                  <th scope="row" className="border-b-2 border-surface-2 py-2 pr-2 font-display">{r.legs === 1 ? "Single" : `${r.legs}-leg parlay`}</th>
                  <td className="border-b-2 border-surface-2 py-2 pr-2 font-display">{r.multiplier.toFixed(2)}x</td>
                  <td className="border-b-2 border-surface-2 py-2 pr-2 font-display">{pct(r.hitChance)}</td>
                  <td className="border-b-2 border-surface-2 py-2 text-right font-display">{r.expectedReturnPer100.toFixed(1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="panel bg-surface-2 p-3 text-sm font-bold">
          Why the last column shrinks: the sportsbook&apos;s cut is built into every price, and it compounds with each leg.
          Real-money books typically keep around 4-6% on singles and 20% or more on parlays. Parlays are fun because
          the payouts are big, not because they are good value, so size them accordingly.
        </p>
      </Card>

      <Card aria-labelledby="odds-3" className="space-y-4 sm:p-5">
        <div>
          <p className="chip chip-outline mb-2">3 of 3</p>
          <h2 id="odds-3" className="text-2xl">Set your own pace</h2>
          <p className="mt-1 text-[15px] font-bold text-muted">
            Playing should stay fun. You get tools to see and bound your own play, and nobody else decides them for you.
          </p>
        </div>
        <ul className="space-y-2 text-[15px] font-bold">
          <li className="row px-3 py-2">Your play: a weekly summary of time, bets and results.</li>
          <li className="row px-3 py-2">A daily bet limit and a daily time reminder, if you want them.</li>
          <li className="row px-3 py-2">Take a break for 24 hours, 7 days or 30 days. It can be extended, never cut short.</li>
        </ul>
        <div className="flex flex-wrap gap-3">
          <ButtonLink href="/me#limits" variant="yellow">See my tools</ButtonLink>
          {viewer ? (
            <ButtonLink href="/" variant="primary">Back to the board</ButtonLink>
          ) : (
            <Link href="/sign-up" className="btn btn-primary">Create an account</Link>
          )}
        </div>
      </Card>
    </div>
  );
}
