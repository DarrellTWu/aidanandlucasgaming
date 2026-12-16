// Data-access layer used by pages. Server-only: reads the database and the Better Auth session.
import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import {
  LEADERBOARD_MIN_SETTLED_BETS,
  dayIdFor,
  rankStandings,
  seasonBounds,
  seasonIdFor,
  type Market,
  type SportEvent,
} from "@alg/core";
import {
  getLeaderboardRows,
  getWalletForDay,
  listBetsForUser,
  listUpcomingEvents,
  getEventsByIds,
  type EventWithMarkets,
} from "@alg/db";
import { getAuth } from "@/server/auth";
import { getReadyDb } from "@/server/db";
import { getDbAfterTick } from "@/server/runtime";
import { formatLine } from "./odds-math";
import type { BetView, BoardGame, BoardLeague, LeaderboardView, WalletView } from "./types";

const dayFmt = new Intl.DateTimeFormat("en-US", {
  weekday: "long",
  month: "short",
  day: "numeric",
  timeZone: "America/New_York",
});
const monthFmt = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "America/New_York" });

const seasonLabel = (now: Date) => monthFmt.format(seasonBounds(seasonIdFor(now)).start);

export interface Viewer {
  id: string;
  displayName: string;
}

/** The signed-in user, or null. Makes the calling page dynamic (reads request headers). */
export const getViewer = cache(async (): Promise<Viewer | null> => {
  const h = await headers(); // first: opts the page into dynamic rendering
  await getReadyDb();
  const session = await getAuth().api.getSession({ headers: h });
  if (!session) return null;
  const u = session.user as { id: string; name: string; displayName?: string };
  return { id: u.id, displayName: u.displayName ?? u.name };
});

function toGame(e: EventWithMarkets): BoardGame {
  const event: SportEvent = {
    id: e.id,
    league: e.league,
    homeTeam: e.homeTeam,
    awayTeam: e.awayTeam,
    startsAt: e.startsAt,
    status: e.status,
    homeScore: e.homeScore,
    awayScore: e.awayScore,
  };
  const markets: Market[] = e.markets.map((m) => ({
    id: m.id,
    eventId: m.eventId,
    type: m.type,
    status: m.status,
    selections: m.selections.map((s) => ({
      id: s.id,
      marketId: s.marketId,
      side: s.side,
      americanOdds: s.americanOdds,
      line: s.line,
    })),
  }));
  return { event, markets };
}

export async function getUpcomingBoard(): Promise<BoardLeague[]> {
  const db = await getDbAfterTick();
  const rows = await listUpcomingEvents(db, { now: new Date(), limit: 80 });
  const leagues = new Map<string, BoardLeague>();
  for (const row of rows) {
    const game = toGame(row);
    const { event } = game;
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
  const viewer = await getViewer();
  if (!viewer) return [];
  const db = await getDbAfterTick();
  const bets = await listBetsForUser(db, viewer.id, seasonIdFor(new Date()));
  const eventRows = await getEventsByIds(db, [...new Set(bets.flatMap((b) => b.legs.map((l) => l.eventId)))]);
  const eventById = new Map(eventRows.map((e) => [e.id, e]));
  return bets.map((b) => ({
    id: b.id,
    placedAt: b.placedAt,
    stake: b.stake,
    potentialPayout: b.potentialPayout,
    status: b.status,
    payout: b.payout,
    legs: b.legs.map((l) => {
      const ev = eventById.get(l.eventId);
      const team = l.side === "home" ? ev?.homeTeam : ev?.awayTeam;
      const line = l.line;
      const pickLabel =
        l.marketType === "moneyline"
          ? (team ?? l.side)
          : l.marketType === "spread"
            ? `${team ?? l.side} ${line === null ? "" : formatLine(line, true)}`.trim()
            : `${l.side === "over" ? "Over" : "Under"} ${line ?? ""}`.trim();
      return {
        eventLabel: ev ? `${ev.awayTeam} @ ${ev.homeTeam}` : l.eventId,
        pickLabel,
        marketLabel: l.marketType === "moneyline" ? "Moneyline" : l.marketType === "spread" ? "Spread" : "Total",
        americanOdds: l.americanOdds,
        result: l.result ?? "open",
      };
    }),
  }));
}

export async function getLeaderboard(): Promise<LeaderboardView> {
  const db = await getDbAfterTick();
  const now = new Date();
  const rows = rankStandings(await getLeaderboardRows(db, seasonIdFor(now)));
  const view = (r: (typeof rows)[number]) => ({
    userId: r.userId,
    displayName: r.displayName,
    balance: r.balance,
    openStakes: r.openStakes,
    granted: r.granted,
    profit: r.profit,
    settledBets: r.settledBets,
    rank: r.rank,
  });
  return {
    seasonLabel: seasonLabel(now),
    ranked: rows.filter((r) => r.eligible).map(view),
    unranked: rows.filter((r) => !r.eligible).map(view),
    minSettledBets: LEADERBOARD_MIN_SETTLED_BETS,
  };
}

/** Balance for the signed-in user (credits any owed daily allowance); null when signed out. */
export async function getWallet(): Promise<WalletView | null> {
  const viewer = await getViewer();
  if (!viewer) return null;
  const db = await getReadyDb();
  const now = new Date();
  const wallet = await getWalletForDay(db, viewer.id, seasonIdFor(now), dayIdFor(now));
  return { balance: wallet.balance, seasonLabel: seasonLabel(now) };
}
