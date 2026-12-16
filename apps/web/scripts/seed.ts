/**
 * Dev seed: demo players, a backdated run of simulated bets, and a settlement pass.
 *
 *   pnpm --filter web seed
 *
 * Uses the same database as the dev server (DATABASE_URL, default pglite:./.data/pglite
 * relative to apps/web). Stop `pnpm dev` first: PGlite directories allow one process at a time.
 *
 * Idempotent-ish: demo users whose display name already exists are skipped entirely, so
 * re-running never doubles up bets. Odds sync and settlement always run.
 */
import { randomInt, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { hashPassword } from "better-auth/crypto";
import { and, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { createDb, migrate, schema, type Db } from "@alg/db";
import { SimulatedOddsProvider } from "@alg/odds";
import { dayIdFor, seasonIdFor } from "@alg/core";
import { placeBetForUser, settleOpenBets, syncOdds, type SlipLegRequest } from "../src/server/services";

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const HISTORY_DAYS = 10;
const PASSWORD = "password123";
const STAKE_MIN = 50;
const STAKE_MAX = 800;
// Per (event, player) chance of a single / of a parlay anchored on that event.
// Tuned so a player lands roughly 15-25 bets, enough to clear the 10-settled-bet ranking floor.
const P_SINGLE = 0.2;
const P_PARLAY = 0.07;

const DEMO_NAMES = [
  "SharpShooter22", "ParlayPriest", "UnderdogUlysses", "FavoriteFrank", "TotalsTina",
  "SpreadKing_09", "MoneylineMara", "LongshotLou", "RiskRunner", "ColdTakeCass",
  "HomeFieldHank", "OverUnderOwen", "TeaserTeddy", "PropPrincess", "SteamChaser",
  "LineMovers", "FadeTheCrowd", "CalibratedKai", "StatsSavant7", "BankrollBea",
  "HedgeHannah", "RookieRoller", "DogDaysDev", "ClutchCarter", "NightOwlNico",
];

interface Leg extends SlipLegRequest {
  marketType: string;
}
interface BoardEvent {
  id: string;
  startsAt: Date;
  legs: Leg[];
}

const emailFor = (name: string) => `${name.toLowerCase()}@seed.test`;

function openDatabase(): Db {
  const url = process.env.DATABASE_URL ?? "pglite:./.data/pglite";
  if (url.startsWith("pglite:")) {
    const dir = url.slice("pglite:".length);
    if (dir && dir !== "memory") fs.mkdirSync(path.dirname(path.resolve(dir)), { recursive: true });
  }
  return createDb(url);
}

/** Open events in [from, to) with their open-market selections, as slip legs. */
async function loadBoard(db: Db, from: Date, to: Date): Promise<BoardEvent[]> {
  const evs = await db
    .select()
    .from(schema.events)
    .where(
      and(
        eq(schema.events.status, "scheduled"),
        gte(schema.events.startsAt, from),
        lt(schema.events.startsAt, to),
      ),
    );
  if (evs.length === 0) return [];
  const rows = await db
    .select({
      eventId: schema.markets.eventId,
      marketType: schema.markets.type,
      selectionId: schema.selections.id,
      americanOdds: schema.selections.americanOdds,
      line: schema.selections.line,
    })
    .from(schema.selections)
    .innerJoin(schema.markets, eq(schema.selections.marketId, schema.markets.id))
    .where(and(inArray(schema.markets.eventId, evs.map((e) => e.id)), eq(schema.markets.status, "open")));

  const legsByEvent = new Map<string, Leg[]>();
  for (const r of rows) {
    const list = legsByEvent.get(r.eventId) ?? [];
    list.push({
      selectionId: r.selectionId,
      eventId: r.eventId,
      americanOdds: r.americanOdds,
      line: r.line,
      marketType: r.marketType,
    });
    legsByEvent.set(r.eventId, list);
  }
  return evs
    .map((e) => ({ id: e.id, startsAt: e.startsAt, legs: legsByEvent.get(e.id) ?? [] }))
    .filter((e) => e.legs.length > 0)
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
}

const pick = <T>(xs: T[]): T => xs[randomInt(xs.length)]!;

function shuffle<T>(xs: T[]): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

async function createDemoUsers(db: Db, now: Date): Promise<{ created: string[]; skipped: string[] }> {
  const existing = await db
    .select({ displayName: schema.user.displayName })
    .from(schema.user)
    .where(inArray(schema.user.displayName, DEMO_NAMES));
  const taken = new Set(existing.map((r) => r.displayName));
  const toCreate = DEMO_NAMES.filter((n) => !taken.has(n));

  for (const name of toCreate) {
    const userId = randomUUID();
    const hash = await hashPassword(PASSWORD);
    await db.transaction(async (tx) => {
      await tx.insert(schema.user).values({
        id: userId,
        name,
        email: emailFor(name),
        displayName: name,
        ageAttestedAt: now,
      });
      // Better Auth credential account: providerId "credential", accountId = userId, password = better-auth hashPassword().
      await tx.insert(schema.account).values({
        id: randomUUID(),
        accountId: userId,
        providerId: "credential",
        userId,
        password: hash,
      });
    });
  }
  return { created: toCreate, skipped: DEMO_NAMES.filter((n) => taken.has(n)) };
}

async function main() {
  const db = openDatabase();
  const migrationsFolder = process.env.MIGRATIONS_DIR ?? path.resolve(process.cwd(), "../../packages/db/drizzle");
  await migrate(db, { migrationsFolder });
  const provider = new SimulatedOddsProvider({ seed: process.env.ODDS_SEED ?? "alpha" });

  const realNow = new Date();
  const { created, skipped } = await createDemoUsers(db, realNow);
  console.log(`[seed] users: ${created.length} created, ${skipped.length} already existed`);

  // ---- Backdated betting history --------------------------------------------------
  // Each placement day D: sync odds as of D's midnight (so every event starting after D is still
  // scheduled), then place bets for events whose start-1h falls on D, at that backdated instant.
  // Days run in order, so each wallet's dayId only moves forward.
  let singles = 0;
  let parlays = 0;
  let rejected = 0;
  const rejectCodes = new Map<string, number>();

  if (created.length > 0) {
    const newUserIds = (
      await db.select({ id: schema.user.id }).from(schema.user).where(inArray(schema.user.displayName, created))
    ).map((r) => r.id);

    const windowStart = new Date(realNow.getTime() - HISTORY_DAYS * DAY_MS);
    const firstDay = Math.floor((realNow.getTime() - (HISTORY_DAYS + 1) * DAY_MS) / DAY_MS) * DAY_MS;
    const lastDay = Math.floor(realNow.getTime() / DAY_MS) * DAY_MS;

    for (let d = firstDay; d <= lastDay; d += DAY_MS) {
      const dayStart = new Date(d);
      await syncOdds(db, provider, dayStart);
      const board = await loadBoard(db, windowStart, realNow);

      const placeable = board.filter((e) => {
        const at = e.startsAt.getTime() - HOUR_MS;
        return at >= d && at < d + DAY_MS;
      });

      for (const ev of placeable) {
        const placeAt = new Date(ev.startsAt.getTime() - HOUR_MS);
        const later = board.filter((e) => e.startsAt.getTime() > ev.startsAt.getTime());

        for (const userId of newUserIds) {
          const attempts: { legs: Leg[]; kind: "single" | "parlay" }[] = [];
          if (Math.random() < P_SINGLE) attempts.push({ legs: [pick(ev.legs)], kind: "single" });
          if (Math.random() < P_PARLAY && later.length > 0) {
            const extra = shuffle(later).slice(0, randomInt(1, 4)); // 1-3 more legs => 2-4 total
            attempts.push({ legs: [pick(ev.legs), ...extra.map((e) => pick(e.legs))], kind: "parlay" });
          }

          for (const attempt of attempts) {
            const stake = randomInt(STAKE_MIN, STAKE_MAX + 1);
            const res = await placeBetForUser(
              db,
              userId,
              {
                stake,
                legs: attempt.legs.map((l) => ({
                  selectionId: l.selectionId,
                  eventId: l.eventId,
                  americanOdds: l.americanOdds,
                  line: l.line,
                })),
              },
              placeAt,
            );
            if (res.ok) {
              if (attempt.kind === "single") singles++;
              else parlays++;
            } else {
              rejected++;
              const code = res.errors[0]?.code ?? "unknown";
              rejectCodes.set(code, (rejectCodes.get(code) ?? 0) + 1);
            }
          }
        }
      }
    }
  }
  console.log(
    `[seed] bets placed: ${singles + parlays} (${singles} singles, ${parlays} parlays)` +
      (rejected ? `, ${rejected} rejected ${JSON.stringify(Object.fromEntries(rejectCodes))}` : ""),
  );

  // ---- Settle with the real clock ------------------------------------------------------
  const settled = await settleOpenBets(db, provider, new Date());
  const [counts] = await db
    .select({
      total: sql<number>`count(*)::int`,
      open: sql<number>`count(*) filter (where ${schema.bets.status} = 'open')::int`,
    })
    .from(schema.bets);
  console.log(
    `[seed] settled: ${settled} this run; ${counts!.total - counts!.open} of ${counts!.total} bets settled overall, ${counts!.open} still open`,
  );
  console.log(`[seed] season ${seasonIdFor(realNow)} (today ${dayIdFor(realNow)}). Sign in as ${emailFor("SharpShooter22")} / ${PASSWORD}`);

  const client = (db as unknown as { $client?: { close?: () => Promise<void> } }).$client;
  await client?.close?.();
}

main().catch((e) => {
  console.error("[seed] failed", e);
  process.exit(1);
});
