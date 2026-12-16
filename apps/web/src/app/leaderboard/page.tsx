import Link from "next/link";
import { DAILY_ALLOWANCE, SEASON_START_BANKROLL } from "@alg/core";
import { formatCoins } from "@/lib/coins";
import { getLeaderboardHub } from "@/lib/data";
import { leaderboardHref, parseLeaderboardParams, type LbMetric, type LbPeriod, type LbScope } from "@/lib/leaderboard-params";
import { LeaderboardTable, SkillTable } from "@/components/leaderboard-table";

export const dynamic = "force-dynamic";
export const metadata = { title: "Leaderboards" };

const METRICS: { id: LbMetric; label: string }[] = [
  { id: "profit", label: "Profit" },
  { id: "skill", label: "Skill" },
];
const PERIODS: { id: LbPeriod; label: string }[] = [
  { id: "week", label: "Week" },
  { id: "month", label: "Month" },
  { id: "year", label: "Year" },
];

function Tabs({
  label,
  items,
}: {
  label: string;
  items: { key: string; label: string; href: string; current: boolean }[];
}) {
  return (
    <nav aria-label={label} className="flex flex-wrap gap-1 border-b border-line">
      {items.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          aria-current={t.current ? "page" : undefined}
          className={`-mb-px border-b-2 px-4 py-2 text-sm ${
            t.current ? "border-accent text-ink" : "border-transparent text-muted hover:text-ink"
          }`}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}

const sameScope = (a: LbScope, b: LbScope) =>
  a.kind === b.kind &&
  (a.kind !== "league" || a.league === (b as typeof a).league) &&
  (a.kind !== "group" || a.groupId === (b as typeof a).groupId);

export default async function LeaderboardPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const hub = await getLeaderboardHub(parseLeaderboardParams(await searchParams));
  const { params, board, viewerId, groups } = hub;
  const { metric, period, scope } = params;

  const scopes: { key: string; label: string; scope: LbScope }[] = [
    { key: "all", label: "All", scope: { kind: "all" } },
    { key: "NBA", label: "NBA", scope: { kind: "league", league: "NBA" } },
    { key: "NFL", label: "NFL", scope: { kind: "league", league: "NFL" } },
    ...(viewerId ? [{ key: "following", label: "Following", scope: { kind: "following" } as LbScope }] : []),
    ...groups.map((g) => ({ key: `group:${g.id}`, label: g.name, scope: { kind: "group", groupId: g.id } as LbScope })),
  ];
  const scopeName =
    scope.kind === "all"
      ? "everyone"
      : scope.kind === "league"
        ? scope.league
        : scope.kind === "following"
          ? "you and the players you follow"
          : (groups.find((g) => g.id === scope.groupId)?.name ?? "group");
  const caption = `${metric === "skill" ? "Skill" : "Profit"} leaderboard, ${board.periodLabel}, ${scopeName}`;
  const whenText = period === "week" ? "this week" : period === "year" ? "this year" : "this month";
  const league = scope.kind === "league" ? scope.league : null;

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-xl font-semibold">Leaderboards</h1>
        <p className="mt-1 text-sm text-muted">{board.periodLabel}</p>
      </header>
      <div className="space-y-3">
        <Tabs
          label="Metric"
          items={METRICS.map((m) => ({ key: m.id, label: m.label, href: leaderboardHref({ ...params, metric: m.id }), current: m.id === metric }))}
        />
        <Tabs
          label="Period"
          items={PERIODS.map((p) => ({ key: p.id, label: p.label, href: leaderboardHref({ ...params, period: p.id }), current: p.id === period }))}
        />
        <Tabs
          label="Scope"
          items={scopes.map((s) => ({ key: s.key, label: s.label, href: leaderboardHref({ ...params, scope: s.scope }), current: sameScope(s.scope, scope) }))}
        />
      </div>

      {metric === "skill" ? (
        <p className="rounded-lg border border-line bg-surface p-4 text-sm text-muted">
          Sharpness measures whether you beat the odds, not how much you bet. Every pick (each leg of a parlay counts on its
          own) has a chance the market&apos;s price implies. Sharpness is how far your results beat those chances, scaled by
          how many picks you have made, so three lucky picks can&apos;t outrank a long record. 0.0 means you did as well as the
          odds predicted; +2.0 or more is clearly sharp. Repeat bets on the same pick count once, and pushes and voids are left
          out. Coins don&apos;t matter here. You need at least {board.minRequired} graded legs {whenText}
          {league ? ` in ${league}` : ""} to be ranked.
        </p>
      ) : period === "month" && scope.kind !== "league" ? (
        <p className="rounded-lg border border-line bg-surface p-4 text-sm text-muted">
          Profit = balance + open stakes &minus; coins granted. Coins granted include the {formatCoins(SEASON_START_BANKROLL)} you start the month with
          and the {formatCoins(DAILY_ALLOWANCE)} added each day, so everyone is measured against the same allowance and daily coins never count as
          winnings. You need at least {board.minRequired} settled bets to be ranked. Every month is a fresh start.
        </p>
      ) : period === "year" && scope.kind !== "league" ? (
        <p className="rounded-lg border border-line bg-surface p-4 text-sm text-muted">
          Annual profit is the sum of your monthly profits this calendar year (each month: balance + open stakes &minus; coins
          granted), so late joiners and months you skipped never count against you. You need at least {board.minRequired} settled
          bets this year to be ranked.
        </p>
      ) : (
        <p className="rounded-lg border border-line bg-surface p-4 text-sm text-muted">
          Profit = payouts &minus; stakes on bets that settled {whenText}
          {league ? `, counting only bets whose picks are all ${league} games` : ""}. Open bets and voided bets are not
          counted. You need at least {board.minRequired} settled bets {whenText}
          {league ? ` in ${league}` : ""} to be ranked.
        </p>
      )}

      <section aria-labelledby="ranked">
        <h2 id="ranked" className="mb-2 text-sm font-semibold">Ranked</h2>
        {board.metric === "skill" ? (
          <SkillTable rows={board.ranked} ranked caption={`Ranked players: ${caption}`} viewerId={viewerId} />
        ) : (
          <LeaderboardTable rows={board.ranked} ranked caption={`Ranked players: ${caption}`} viewerId={viewerId} />
        )}
      </section>
      {board.unranked.length > 0 && (
        <section aria-labelledby="unranked">
          <h2 id="unranked" className="mb-2 text-sm font-semibold">
            Unranked (fewer than {board.minRequired} {metric === "skill" ? "graded legs" : "settled bets"})
          </h2>
          {board.metric === "skill" ? (
            <SkillTable rows={board.unranked} ranked={false} caption={`Unranked players: ${caption}`} viewerId={viewerId} />
          ) : (
            <LeaderboardTable rows={board.unranked} ranked={false} caption={`Unranked players: ${caption}`} viewerId={viewerId} />
          )}
        </section>
      )}
    </div>
  );
}
