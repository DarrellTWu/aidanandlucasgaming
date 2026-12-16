// ============================================================================
// TEMPORARY DEMO DATA. Fictional games and players only.
// The integrator replaces the callers in `src/lib/data.ts` with DB / odds
// provider queries and deletes this file.
// ============================================================================
import type { Market, Selection, SportEvent } from "@alg/core";
import type { BetView, LeaderboardRow } from "./types";

const HOUR = 3_600_000;
// Anchor on the start of today (UTC) so the demo board always looks upcoming.
const todayStart = new Date();
todayStart.setUTCHours(0, 0, 0, 0);
const at = (dayOffset: number, hourUtc: number) =>
  new Date(todayStart.getTime() + dayOffset * 24 * HOUR + hourUtc * HOUR);

interface GameSpec {
  id: string;
  league: "NBA" | "NFL";
  away: string;
  home: string;
  startsAt: Date;
  /** home spread line (negative = home favourite) */
  spread: number;
  total: number;
  homeMl: number;
  awayMl: number;
}

const specs: GameSpec[] = [
  { id: "nba-1", league: "NBA", away: "Harbor City Gulls", home: "Summit Peaks", startsAt: at(1, 23), spread: -3.5, total: 224.5, homeMl: -160, awayMl: 140 },
  { id: "nba-2", league: "NBA", away: "Lakeshore Herons", home: "Desert Vipers", startsAt: at(1, 25.5), spread: 2.5, total: 219.5, homeMl: 120, awayMl: -140 },
  { id: "nba-3", league: "NBA", away: "Redwood Bears", home: "Metro Monarchs", startsAt: at(1, 26), spread: -7, total: 231, homeMl: -300, awayMl: 245 },
  { id: "nba-4", league: "NBA", away: "Prairie Stallions", home: "Bayfront Sharks", startsAt: at(2, 23.5), spread: -1.5, total: 215.5, homeMl: -118, awayMl: 100 },
  { id: "nba-5", league: "NBA", away: "Granite Wolves", home: "Sunset Comets", startsAt: at(2, 25), spread: 5.5, total: 226, homeMl: 185, awayMl: -220 },
  { id: "nba-6", league: "NBA", away: "Northern Lights", home: "Riverton Rapids", startsAt: at(2, 26), spread: -4, total: 222.5, homeMl: -170, awayMl: 150 },
  { id: "nfl-1", league: "NFL", away: "Cascade Condors", home: "Capital Generals", startsAt: at(3, 18), spread: -2.5, total: 44.5, homeMl: -135, awayMl: 115 },
  { id: "nfl-2", league: "NFL", away: "Bluegrass Stallions", home: "Gulf Coast Pelicans", startsAt: at(3, 18), spread: 3, total: 47, homeMl: 135, awayMl: -155 },
  { id: "nfl-3", league: "NFL", away: "Iron Valley Forgers", home: "Frontier Bison", startsAt: at(3, 21.25), spread: -6.5, total: 41.5, homeMl: -265, awayMl: 215 },
  { id: "nfl-4", league: "NFL", away: "Tidewater Admirals", home: "Highland Rams", startsAt: at(4, 1.3), spread: -1, total: 49.5, homeMl: -118, awayMl: 100 },
];

function buildMarkets(g: GameSpec): Market[] {
  const sel = (marketId: string, side: Selection["side"], americanOdds: number, line: number | null): Selection => ({
    id: `${marketId}:${side}`,
    marketId,
    side,
    americanOdds,
    line,
  });
  const spreadId = `${g.id}:spread`;
  const totalId = `${g.id}:total`;
  const mlId = `${g.id}:moneyline`;
  return [
    {
      id: spreadId,
      eventId: g.id,
      type: "spread",
      status: "open",
      selections: [sel(spreadId, "away", -110, -g.spread), sel(spreadId, "home", -110, g.spread)],
    },
    {
      id: totalId,
      eventId: g.id,
      type: "total",
      status: "open",
      selections: [sel(totalId, "over", -110, g.total), sel(totalId, "under", -110, g.total)],
    },
    {
      id: mlId,
      eventId: g.id,
      type: "moneyline",
      status: "open",
      selections: [sel(mlId, "away", g.awayMl, null), sel(mlId, "home", g.homeMl, null)],
    },
  ];
}

export const demoEvents: SportEvent[] = specs.map((g) => ({
  id: g.id,
  league: g.league,
  homeTeam: g.home,
  awayTeam: g.away,
  startsAt: g.startsAt,
  status: "scheduled",
  homeScore: null,
  awayScore: null,
}));

export const demoMarkets: Market[] = specs.flatMap(buildMarkets);

export const demoWallet = { balance: 9_420, seasonLabel: monthLabel(new Date()) };

function monthLabel(d: Date) {
  return d.toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
}

export const demoBets: BetView[] = [
  {
    id: "bet-1",
    placedAt: new Date(todayStart.getTime() - 3 * HOUR),
    stake: 100,
    potentialPayout: 191,
    status: "open",
    payout: null,
    legs: [
      { eventLabel: "Harbor City Gulls @ Summit Peaks", marketLabel: "Spread", pickLabel: "Summit Peaks -3.5", americanOdds: -110, result: "open" },
      { eventLabel: "Cascade Condors @ Capital Generals", marketLabel: "Moneyline", pickLabel: "Cascade Condors", americanOdds: 115, result: "open" },
    ],
  },
  {
    id: "bet-2",
    placedAt: new Date(todayStart.getTime() - 26 * HOUR),
    stake: 50,
    potentialPayout: 95,
    status: "open",
    payout: null,
    legs: [{ eventLabel: "Redwood Bears @ Metro Monarchs", marketLabel: "Total", pickLabel: "Over 231", americanOdds: -110, result: "open" }],
  },
  {
    id: "bet-3",
    placedAt: new Date(todayStart.getTime() - 50 * HOUR),
    stake: 200,
    potentialPayout: 380,
    status: "won",
    payout: 380,
    legs: [{ eventLabel: "Granite Wolves @ Sunset Comets", marketLabel: "Moneyline", pickLabel: "Granite Wolves", americanOdds: -110, result: "won" }],
  },
  {
    id: "bet-4",
    placedAt: new Date(todayStart.getTime() - 74 * HOUR),
    stake: 75,
    potentialPayout: 560,
    status: "lost",
    payout: 0,
    legs: [
      { eventLabel: "Lakeshore Herons @ Desert Vipers", marketLabel: "Moneyline", pickLabel: "Desert Vipers", americanOdds: 120, result: "won" },
      { eventLabel: "Northern Lights @ Riverton Rapids", marketLabel: "Spread", pickLabel: "Northern Lights +4", americanOdds: -110, result: "lost" },
      { eventLabel: "Iron Valley Forgers @ Frontier Bison", marketLabel: "Total", pickLabel: "Under 41.5", americanOdds: -110, result: "won" },
    ],
  },
  {
    id: "bet-5",
    placedAt: new Date(todayStart.getTime() - 98 * HOUR),
    stake: 40,
    potentialPayout: 40,
    status: "push",
    payout: 40,
    legs: [{ eventLabel: "Tidewater Admirals @ Highland Rams", marketLabel: "Spread", pickLabel: "Highland Rams -1", americanOdds: -110, result: "push" }],
  },
];

export const demoLeaderboard: LeaderboardRow[] = [
  { userId: "u1", displayName: "SharpSeagull", profit: 4_820, settledBets: 41 },
  { userId: "u2", displayName: "ParlayPanda", profit: 3_150, settledBets: 63 },
  { userId: "u3", displayName: "FadeTheNoise", profit: 2_210, settledBets: 28 },
  { userId: "u4", displayName: "KelvinCurve", profit: 1_040, settledBets: 19 },
  { userId: "u5", displayName: "you (demo)", profit: -580, settledBets: 12 },
  { userId: "u6", displayName: "HotTakeHank", profit: -2_300, settledBets: 35 },
  { userId: "u7", displayName: "NewcomerNia", profit: 900, settledBets: 6 },
  { userId: "u8", displayName: "LateToTheGame", profit: -120, settledBets: 3 },
];
