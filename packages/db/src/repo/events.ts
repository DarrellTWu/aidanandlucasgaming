import type { Market, SportEvent } from "@alg/core";
import { asc, eq, gte, inArray, sql } from "drizzle-orm";
import type { Db } from "../client";
import { events, markets, selections } from "../schema";

export type EventRow = typeof events.$inferSelect;
export type MarketRow = typeof markets.$inferSelect;
export type SelectionRow = typeof selections.$inferSelect;
export type EventWithMarkets = EventRow & { markets: (MarketRow & { selections: SelectionRow[] })[] };

export async function upsertEventsWithMarkets(
  db: Db,
  items: { event: SportEvent; markets: Market[] }[],
): Promise<void> {
  if (items.length === 0) return;
  const now = new Date();
  await db.transaction(async (tx) => {
    for (const { event, markets: ms } of items) {
      await tx
        .insert(events)
        .values({ ...event, playerStats: event.playerStats ?? null, updatedAt: now })
        .onConflictDoUpdate({
          target: events.id,
          set: {
            league: event.league,
            homeTeam: event.homeTeam,
            awayTeam: event.awayTeam,
            startsAt: event.startsAt,
            status: event.status,
            homeScore: event.homeScore,
            awayScore: event.awayScore,
            // Never wipe stats we already have if a later snapshot omits them.
            playerStats: event.playerStats ?? sql`${events.playerStats}`,
            updatedAt: now,
          },
        });
      for (const m of ms) {
        await tx
          .insert(markets)
          .values({
            id: m.id,
            eventId: event.id,
            type: m.type,
            status: m.status,
            propType: m.propType ?? null,
            playerName: m.playerName ?? null,
            live: m.live ?? false,
            playerTeam: m.playerTeam ?? null,
          })
          .onConflictDoUpdate({
            target: markets.id,
            set: {
              eventId: event.id,
              type: m.type,
              status: m.status,
              propType: m.propType ?? null,
              playerName: m.playerName ?? null,
              live: m.live ?? false,
              playerTeam: m.playerTeam ?? null,
            },
          });
        for (const s of m.selections) {
          await tx
            .insert(selections)
            .values({
              id: s.id,
              marketId: m.id,
              side: s.side,
              americanOdds: s.americanOdds,
              line: s.line,
              updatedAt: now,
            })
            .onConflictDoUpdate({
              target: selections.id,
              set: { side: s.side, americanOdds: s.americanOdds, line: s.line, updatedAt: now },
            });
        }
      }
    }
  });
}

export async function listUpcomingEvents(
  db: Db,
  opts: { now: Date; limit: number },
): Promise<EventWithMarkets[]> {
  const evs = await db
    .select()
    .from(events)
    .where(sql`${events.status} = 'scheduled' and ${gte(events.startsAt, opts.now)}`)
    .orderBy(asc(events.startsAt))
    .limit(opts.limit);
  if (evs.length === 0) return [];
  const ms = await db.select().from(markets).where(inArray(markets.eventId, evs.map((e) => e.id)));
  const sels =
    ms.length === 0
      ? []
      : await db.select().from(selections).where(inArray(selections.marketId, ms.map((m) => m.id)));
  return evs.map((e) => ({
    ...e,
    markets: ms
      .filter((m) => m.eventId === e.id)
      .map((m) => ({ ...m, selections: sels.filter((s) => s.marketId === m.id) })),
  }));
}

export interface SelectionContext {
  selection: SelectionRow;
  market: MarketRow;
  event: EventRow;
}

export async function getSelectionsWithContext(db: Db, selectionIds: string[]): Promise<SelectionContext[]> {
  if (selectionIds.length === 0) return [];
  return db
    .select({ selection: selections, market: markets, event: events })
    .from(selections)
    .innerJoin(markets, eq(selections.marketId, markets.id))
    .innerJoin(events, eq(markets.eventId, events.id))
    .where(inArray(selections.id, selectionIds));
}

export async function getEventsByIds(db: Db, ids: string[]): Promise<EventRow[]> {
  if (ids.length === 0) return [];
  return db.select().from(events).where(inArray(events.id, ids));
}
