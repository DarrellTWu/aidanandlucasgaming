import Link from "next/link";
import { ShareButton } from "@/components/share-button";
import { shareMetadata } from "@/lib/share-data";
import { SEASON_PRIZE, DAILY_ALLOWANCE, SEASON_START_BANKROLL, XP_BOARD_MONTH_FRAME_TOP, XP_BOARD_WEEK_TITLE_TOP, seasonDaysLeft } from "@alg/core";
import { formatCoins } from "@/lib/coins";
import { getLeaderboardHub } from "@/lib/data";
import { leaderboardHref, parseLeaderboardParams, type LbMetric, type LbPeriod, type LbScope } from "@/lib/leaderboard-params";
import { SeasonPrizeBanner } from "@/components/season-prize-banner";
import type { ScoreRow } from "@/lib/types";
import { LeaderboardTable, SkillTable, XpTable } from "@/components/leaderboard-table";

export const dynamic = "force-dynamic";
export async function generateMetadata() {
  return shareMetadata({
    title: "Leaderboards",
    description: `${SEASON_PRIZE.headline}. Climb the season leaderboard on Aidan & Lucas Gaming. Play money only.`,
    ogPath: "/og/leaderboard",
    path: "/leaderboard",
  });
}

const METRICS: { id: LbMetric; label: string }[] = [
  { id: "profit", label: "Profit" },
  { id: "skill", label: "Skill" },
  { id: "xp", label: "XP" },
];
const PERIODS: { id: LbPeriod; label: string }[] = [
  { id: "week", label: "Week" },
  { id: "month", label: "Month" },
  { id: "year", label: "Year" },
];
// The XP board has no "year": the same slot is all time.
const XP_PERIODS: { id: LbPeriod; label: string }[] = [
  { id: "week", label: "Week" },
  { id: "month", label: "Month" },
  { id: "all", label: "All time" },
];

function Pills({
  label,
  items,
  className = "",
  grow = false,
}: {
  label: string;
  items: { key: string; label: string; href: string; current: boolean; chip?: string }[];
  className?: string;
  grow?: boolean;
}) {
  return (
    <nav aria-label={label} className={`flex gap-1.5 ${className}`}>
      {items.map((t) => (
        <Link key={t.key} href={t.href} aria-current={t.current ? "page" : undefined} className={`pill ${grow ? "flex-1 sm:flex-none" : ""}`}>
          {t.label}
          {t.chip && <span className="ml-1.5 rounded-full border-2 border-line bg-yellow px-1.5 text-[10px] font-extrabold uppercase leading-4 text-ink">{t.chip}</span>}
        </Link>
      ))}
    </nav>
  );
}

function Explainer({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <aside aria-label={title} className="card !bg-surface-2 p-4">
      <h2 className="mb-1 text-base">{title}</h2>
      <p className="text-sm font-bold text-muted">{children}</p>
    </aside>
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
  const { params, board, viewerId, groups, sport } = hub;
  const viewerMain = sport?.viewerMain ?? null;
  const { metric, period, scope } = params;

  const scopes: { key: string; label: string; scope: LbScope }[] = [
    { key: "all", label: "All", scope: { kind: "all" } },
    ...(metric === "xp"
      ? []
      : [
          { key: "NBA", label: "NBA", scope: { kind: "league", league: "NBA" } as LbScope },
          { key: "NFL", label: "NFL", scope: { kind: "league", league: "NFL" } as LbScope },
        ]),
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
  const caption = `${metric === "skill" ? "Skill" : metric === "xp" ? "XP" : "Profit"} leaderboard, ${board.periodLabel}, ${scopeName}`;
  const whenText = period === "week" ? "this week" : period === "year" ? "this year" : period === "all" ? "all time" : "this month";
  const daysLeft = seasonDaysLeft(new Date());
  // The season-prize hero: the global profit board for the current month.
  const prizeMode = metric === "profit" && period === "month" && scope.kind === "all";
  let pinRow: ScoreRow | null = null;
  if (prizeMode && viewerId && board.metric === "profit") {
    const idx = board.ranked.findIndex((r) => r.userId === viewerId);
    pinRow = (idx >= 10 ? board.ranked[idx] : idx < 0 ? board.unranked.find((r) => r.userId === viewerId) : null) ?? null;
  }
  const league = scope.kind === "league" ? scope.league : null;

  return (
    <div className="space-y-6">
      <header>
        <p className="text-xs font-extrabold uppercase tracking-wide text-accent">{metric === "skill" ? "Skill board" : metric === "xp" ? "XP board" : "Profit board"}</p>
        <h1 className="text-3xl leading-tight">Leaderboards</h1>
        <p className="mt-1 text-sm font-bold text-muted">{board.periodLabel} &middot; {scopeName === "everyone" ? "everyone" : scopeName}</p>
        {prizeMode && (
          <p className="mt-1 text-sm font-extrabold text-accent" data-testid="season-ends">
            Season ends in {daysLeft} {daysLeft === 1 ? "day" : "days"}
          </p>
        )}
        {prizeMode && (
          <div className="mt-2">
            <ShareButton path="/leaderboard" title="Season leaderboard" text="Who's winning the season? Play money only." label="Share the race" />
          </div>
        )}
      </header>
      {prizeMode && <SeasonPrizeBanner />}
      <div className="space-y-3">
        <Pills
          label="Metric"
          grow
          items={METRICS.map((m) => ({ key: m.id, label: m.label, href: leaderboardHref({ ...params, metric: m.id }), current: m.id === metric }))}
        />
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:gap-6">
          <div className="flex items-center gap-2">
            <span className="hidden text-xs font-extrabold uppercase tracking-wide text-muted sm:inline" aria-hidden="true">Period</span>
            <Pills
              label="Period"
              grow
              className="flex-1 sm:flex-none"
              items={(metric === "xp" ? XP_PERIODS : PERIODS).map((p) => ({ key: p.id, label: p.label, href: leaderboardHref({ ...params, period: p.id }), current: p.id === period }))}
            />
          </div>
          <div className="flex min-w-0 items-center gap-2">
            <span className="hidden text-xs font-extrabold uppercase tracking-wide text-muted sm:inline" aria-hidden="true">Scope</span>
            <Pills
              label="Scope"
              className="no-scrollbar -mx-0.5 min-w-0 overflow-x-auto px-0.5 pb-1"
              items={scopes.map((s) => ({ key: s.key, label: s.label, href: leaderboardHref({ ...params, scope: s.scope }), current: sameScope(s.scope, scope), chip: viewerMain && s.scope.kind === "league" && s.scope.league === viewerMain ? "Your main" : undefined }))}
            />
          </div>
        </div>
      </div>

      {sport && (
        <aside aria-label="Sport board" data-testid="sport-board-note" className="card !bg-surface-2 flex flex-wrap items-center gap-x-3 gap-y-1 p-4">
          <h2 className="text-base">{sport.league} sport board</h2>
          {viewerMain === sport.league && <span className="chip !bg-yellow !text-ink">Your main</span>}
          <p className="w-full text-sm font-bold text-muted">
            Players with a ticket mark have {sport.league} as their main, so they are prize-eligible on this board. Everyone can play and rank here.
            {viewerId && viewerMain !== sport.league && (viewerMain ? ` Your main is ${viewerMain}.` : " You have not picked a main yet.")}{" "}
            <span className="font-extrabold text-ink">Sport-board prizes: to be announced.</span>{" "}
            For now only the season champion wins a prize.
          </p>
        </aside>
      )}
      {metric === "xp" ? (
        <Explainer title="How this board works">
          XP boards reward activity; coin boards decide prizes. XP comes from playing: quests, settled bets, competitions, badges and board
          finishes, and it never touches your coins, odds or ranking. Rewards are for fun: the weekly top {XP_BOARD_WEEK_TITLE_TOP} wear the
          &ldquo;Grinder of the Week&rdquo; title for the next week, and the monthly top {XP_BOARD_MONTH_FRAME_TOP} earn the exclusive Marathon
          frame. Showing {whenText}, {scopeName}.
        </Explainer>
      ) : metric === "skill" ? (
        <Explainer title="How this board works">
          Sharpness measures whether you beat the odds, not how much you bet. Every pick (each leg of a parlay counts on its
          own) has a chance the market&apos;s price implies. Sharpness is how far your results beat those chances, scaled by
          how many picks you have made, so three lucky picks can&apos;t outrank a long record. 0.0 means you did as well as the
          odds predicted; +2.0 or more is clearly sharp. Repeat bets on the same pick count once, and pushes and voids are left
          out. Coins don&apos;t matter here. You need at least {board.minRequired} graded legs {whenText}
          {league ? ` in ${league}` : ""} to be ranked.
        </Explainer>
      ) : period === "month" && scope.kind !== "league" ? (
        <Explainer title="How this board works">
          Profit = balance + open stakes &minus; coins granted. Coins granted include the {formatCoins(SEASON_START_BANKROLL)} you start the month with
          and the {formatCoins(DAILY_ALLOWANCE)} added each day, so everyone is measured against the same allowance and daily coins never count as
          winnings. You need at least {board.minRequired} settled bets to be ranked. Every month is a fresh start.
        </Explainer>
      ) : period === "year" && scope.kind !== "league" ? (
        <Explainer title="How this board works">
          Annual profit is the sum of your monthly profits this calendar year (each month: balance + open stakes &minus; coins
          granted), so late joiners and months you skipped never count against you. You need at least {board.minRequired} settled
          bets this year to be ranked.
        </Explainer>
      ) : (
        <Explainer title="How this board works">
          Profit = payouts &minus; stakes on bets that settled {whenText}
          {league ? `, counting only bets whose picks are all ${league} games` : ""}. Open bets and voided bets are not
          counted. You need at least {board.minRequired} settled bets {whenText}
          {league ? ` in ${league}` : ""} to be ranked.
        </Explainer>
      )}

      <section aria-labelledby="ranked">
        <h2 id="ranked" className="mb-2 text-xl">{board.metric === "xp" ? "XP earned" : "Ranked"}</h2>
        {board.metric === "xp" ? (
          <XpTable rows={board.ranked} caption={`Ranked players: ${caption}`} viewerId={viewerId} />
        ) : board.metric === "skill" ? (
          <SkillTable rows={board.ranked} ranked caption={`Ranked players: ${caption}`} viewerId={viewerId} />
        ) : (
          <LeaderboardTable podium prizeLines={prizeMode} pinRow={pinRow} rows={board.ranked} ranked caption={`Ranked players: ${caption}`} viewerId={viewerId} />
        )}
      </section>
      {board.metric !== "xp" && board.unranked.length > 0 && (
        <section aria-labelledby="unranked">
          <h2 id="unranked" className="mb-2 text-xl">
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
