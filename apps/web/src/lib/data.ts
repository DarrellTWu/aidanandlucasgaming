// Data-access seam. Every function here currently returns TEMPORARY demo data.
// The integrator swaps the bodies for packages/db queries (and the odds
// provider); the signatures and return types are what pages depend on.
import { LEADERBOARD_MIN_SETTLED_BETS } from "@alg/core";
import { demoBets, demoEvents, demoLeaderboard, demoMarkets, demoWallet } from "./demo-data";
import type { BoardGame, BoardLeague, BetView, LeaderboardView, WalletView } from "./types";

const dayFmt = new Intl.DateTimeFormat("en-US", {
  weekday: "long",
  month: "short",
  day: "numeric",
  timeZone: "America/New_York",
});

export async function getUpcomingBoard(): Promise<BoardLeague[]> {
  const events = [...demoEvents].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  const leagues = new Map<string, BoardLeague>();
  for (const event of events) {
    const game: BoardGame = { event, markets: demoMarkets.filter((m) => m.eventId === event.id) };
    let league = leagues.get(event.league);
    if (!league) {
      league = { league: event.league, days: [] };
      leagues.set(event.league, league);
    }
    const dateLabel = dayFmt.format(event.startsAt);
    let day = league.days.find((d) => d.dateLabel === dateLabel);
    if (!day) {
      day = { dateLabel, games: [] };
      league.days.push(day);
    }
    day.games.push(game);
  }
  return [...leagues.values()];
}

export async function getMyBets(): Promise<BetView[]> {
  return demoBets;
}

export async function getLeaderboard(): Promise<LeaderboardView> {
  const min = LEADERBOARD_MIN_SETTLED_BETS;
  const ranked = demoLeaderboard.filter((r) => r.settledBets >= min).sort((a, b) => b.profit - a.profit);
  const unranked = demoLeaderboard.filter((r) => r.settledBets < min).sort((a, b) => b.settledBets - a.settledBets);
  return { seasonLabel: demoWallet.seasonLabel, ranked, unranked, minSettledBets: min };
}

export async function getWallet(): Promise<WalletView> {
  return demoWallet;
}
