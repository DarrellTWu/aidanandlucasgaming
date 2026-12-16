import Link from "next/link";
import { DAILY_ALLOWANCE, SEASON_START_BANKROLL } from "@alg/core";
import { formatCoins } from "@/lib/coins";
import { getLeaderboard } from "@/lib/data";
import type { LeaderboardLeague, LeaderboardPeriod } from "@/lib/types";
import { LeaderboardTable as Table } from "@/components/leaderboard-table";

export const dynamic = "force-dynamic";

type Param = string | string[] | undefined;
const first = (p: Param) => (Array.isArray(p) ? p[0] : p);

const PERIODS: { id: LeaderboardPeriod; label: string }[] = [
  { id: "season", label: "Season" },
  { id: "week", label: "This week" },
];
const LEAGUES: { id: LeaderboardLeague; label: string }[] = [
  { id: "all", label: "All" },
  { id: "NBA", label: "NBA" },
  { id: "NFL", label: "NFL" },
];

const href = (period: LeaderboardPeriod, league: LeaderboardLeague) => {
  const q = new URLSearchParams();
  if (period !== "season") q.set("period", period);
  if (league !== "all") q.set("league", league);
  const qs = q.toString();
  return qs ? `/leaderboard?${qs}` : "/leaderboard";
};

function Tabs<T extends string>({
  label,
  items,
  current,
  to,
}: {
  label: string;
  items: { id: T; label: string }[];
  current: T;
  to: (id: T) => string;
}) {
  return (
    <nav aria-label={label} className="flex gap-1 border-b border-line">
      {items.map((t) => (
        <Link
          key={t.id}
          href={to(t.id)}
          aria-current={t.id === current ? "page" : undefined}
          className={`-mb-px border-b-2 px-4 py-2 text-sm ${
            t.id === current ? "border-accent text-ink" : "border-transparent text-muted hover:text-ink"
          }`}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}

export default async function LeaderboardPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: Param; league?: Param }>;
}) {
  const sp = await searchParams;
  const period: LeaderboardPeriod = first(sp.period) === "week" ? "week" : "season";
  const league: LeaderboardLeague = first(sp.league) === "NBA" ? "NBA" : first(sp.league) === "NFL" ? "NFL" : "all";
  const lb = await getLeaderboard({ period, league });
  const scope = `${period === "week" ? "this week" : "this season"}${league === "all" ? "" : ` in ${league}`}`;
  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-xl font-semibold">Leaderboard</h1>
        <p className="mt-1 text-sm text-muted">
          {lb.seasonLabel} season{lb.weekLabel ? ` · week of ${lb.weekLabel} (Mon–Sun, ET)` : ""}
        </p>
      </header>
      <div className="space-y-3">
        <Tabs label="Period" items={PERIODS} current={period} to={(p) => href(p, league)} />
        <Tabs label="League" items={LEAGUES} current={league} to={(l) => href(period, l)} />
      </div>
      {period === "season" && league === "all" ? (
        <p className="rounded-lg border border-line bg-surface p-4 text-sm text-muted">
          Profit = balance + open stakes &minus; coins granted. Coins granted include the {formatCoins(SEASON_START_BANKROLL)} you start the month with
          and the {formatCoins(DAILY_ALLOWANCE)} added each day, so everyone is measured against the same allowance and daily coins never count as
          winnings. You need at least {lb.minSettledBets} settled bets to be ranked. Every month is a fresh start.
        </p>
      ) : (
        <p className="rounded-lg border border-line bg-surface p-4 text-sm text-muted">
          Profit = payouts &minus; stakes on bets that settled {period === "week" ? "this week" : "this season"}
          {league === "all" ? "" : `, counting only bets whose picks are all ${league} games`}. Open bets and voided bets
          are not counted. You need at least {lb.minSettledBets} settled bets {period === "week" ? "this week" : "this season"}
          {league === "all" ? "" : ` in ${league}`} to be ranked.
        </p>
      )}
      <section aria-labelledby="ranked">
        <h2 id="ranked" className="mb-2 text-sm font-semibold">Ranked</h2>
        <Table rows={lb.ranked} ranked caption={`Ranked players ${scope}`} />
      </section>
      {lb.unranked.length > 0 && (
        <section aria-labelledby="unranked">
          <h2 id="unranked" className="mb-2 text-sm font-semibold">
            Unranked (fewer than {lb.minSettledBets} settled bets)
          </h2>
          <Table rows={lb.unranked} ranked={false} caption={`Unranked players ${scope}`} />
        </section>
      )}
    </div>
  );
}
