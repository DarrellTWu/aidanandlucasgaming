import type { Market, SportEvent } from "@alg/core";
import { and, asc, eq, gte, inArray, sql } from "drizzle-orm";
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
      const written = await tx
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
          // A stored result is final: once an event is final or cancelled, later snapshots never change it (bets
          // and pools are graded from it, and a provider change such as a seed rotation must not rewrite history).
          // The one exception fills in player stats for a final event stored without them, at the same score.
          setWhere: sql`${events.status} not in ('final', 'cancelled')
            or (${events.status} = 'final' and ${events.playerStats} is null and excluded.status = 'final'
                and excluded.home_score is not distinct from ${events.homeScore}
                and excluded.away_score is not distinct from ${events.awayScore})`,
        })
        .returning({ id: events.id });
      if (written.length === 0) continue; // stored as final/cancelled: leave its markets alone too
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

/**
 * Cancels events that can no longer be resolved (for example, issued under a retired odds seed): status
 * 'cancelled' with no score and markets suspended, so settlement voids their legs (refunds) and pools skip them.
 * Only scheduled/live events change; a stored final result is kept and settles as it is. Returns the ids changed.
 */
export async function cancelUnresolvableEvents(db: Db, ids: string[]): Promise<string[]> {
  if (ids.length === 0) return [];
  return db.transaction(async (tx) => {
    const done = await tx
      .update(events)
      .set({ status: "cancelled", homeScore: null, awayScore: null, updatedAt: new Date() })
      .where(and(inArray(events.id, ids), inArray(events.status, ["scheduled", "live"])))
      .returning({ id: events.id });
    if (done.length > 0)
      await tx
        .update(markets)
        .set({ status: "suspended", live: false })
        .where(inArray(markets.eventId, done.map((d) => d.id)));
    return done.map((d) => d.id);
  });
}
