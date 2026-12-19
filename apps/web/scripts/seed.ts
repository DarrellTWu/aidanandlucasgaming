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
import { createBetaCode, createDb, createGroup, createPool, equipCosmetic, followUser, getShowcase, joinGroupByCode, listUpcomingEvents, listUserAchievements, migrate, pinAchievement, schema, setFandomPick, setLevelSeen, setMainSport, setShareOpenPicks, type Db } from "@alg/db";
import { SIM_TEAMS, SimulatedOddsProvider } from "@alg/odds";
import { AVATARS, FRAMES, STREAK_FREEZE_EVERY, STREAK_FREEZE_MAX, TITLES, achievementById, addDaysToDayId, dayBounds, dayIdFor, levelForXp, seasonIdFor, tierRank } from "@alg/core";
import { placeBetForUser, settleOpenBets, syncOdds, type SlipLegRequest } from "../src/server/services";
import { grantAchievementsFor } from "../src/server/social-services";
import { refreshMissions } from "../src/server/progression-services";
import { resolveOddsSeed } from "../src/server/odds-seed";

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
    // Deterministic IDs (e.g. demo_sharpshooter22) so local dev and e2e can name a demo admin in ADMIN_USER_IDS.
    const userId = `demo_${name.toLowerCase()}`;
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

/**
 * A demo circle so the social loops have something to show: one group, follows, and two players
 * who share their open picks (with a couple of open bets on upcoming games). Idempotent.
 */
async function seedSocial(db: Db, now: Date) {
  const names = DEMO_NAMES.slice(0, 8);
  const rows = await db.select({ id: schema.user.id, displayName: schema.user.displayName }).from(schema.user).where(inArray(schema.user.displayName, names));
  const byName = new Map(rows.map((r) => [r.displayName, r.id]));
  const owner = byName.get(names[0]!);
  if (!owner) return;
  const GROUP = "Demo Crew";
  let [group] = await db.select().from(schema.groups).where(and(eq(schema.groups.name, GROUP), eq(schema.groups.ownerId, owner)));
  if (!group) group = await createGroup(db, { name: GROUP, ownerId: owner });
  for (const id of byName.values()) await joinGroupByCode(db, id, group.inviteCode);
  for (const id of byName.values()) if (id !== owner) await followUser(db, id, owner);
  await followUser(db, owner, byName.get(names[1]!)!);

  const upcoming = (await listUpcomingEvents(db, { now, limit: 40 })).filter((e) => e.markets.some((m) => m.type === "moneyline"));
  for (const [i, name] of names.slice(0, 2).entries()) {
    const id = byName.get(name)!;
    await setShareOpenPicks(db, id, true);
    const [open] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.bets).where(and(eq(schema.bets.userId, id), eq(schema.bets.status, "open")));
    if ((open?.n ?? 0) > 0) continue;
    const evs = upcoming.slice(i * 3, i * 3 + 2);
    const legs = evs.map((e) => {
      const sel = e.markets.find((m) => m.type === "moneyline")!.selections.find((x) => x.side === "home")!;
      return { selectionId: sel.id, eventId: e.id, americanOdds: sel.americanOdds, line: sel.line };
    });
    if (legs.length > 0) await placeBetForUser(db, id, { stake: 200, legs }, now);
  }
  console.log(`[seed] social: group "${GROUP}" (${byName.size} members), ${names[0]} and ${names[1]} share open picks`);
}

/** Plausible XP, levels, avatars, frames, titles and favourite teams so progression screens look alive. Skips players already seeded. */
async function seedProgression(db: Db, now: Date) {
  const rows = await db.select({ id: schema.user.id, displayName: schema.user.displayName }).from(schema.user).where(inArray(schema.user.displayName, DEMO_NAMES));
  const byName = new Map(rows.map((r) => [r.displayName, r.id]));
  // Spread from veterans (level 12+) down to brand-new players, in the order of DEMO_NAMES.
  const XP = [4200, 3300, 2800, 2200, 1700, 1300, 1000, 850, 720, 640, 520, 420, 330, 270, 210, 170, 140, 120, 100, 60, 40, 20, 0, 0, 0];
  const STREAKS = [30, 22, 18, 14, 12, 9, 8, 7, 6, 5, 5, 4, 3, 3, 2, 2, 1, 1, 1];
  for (const [i, name] of DEMO_NAMES.entries()) {
    const id = byName.get(name);
    if (!id) continue;
    const [has] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.xpEntries).where(and(eq(schema.xpEntries.userId, id), eq(schema.xpEntries.reason, "seed")));
    if ((has?.n ?? 0) > 0) continue;
    const xp = XP[i] ?? 0;
    if (xp > 0) await db.insert(schema.xpEntries).values({ userId: id, amount: xp, reason: "seed", ref: "demo", day: dayIdFor(now), dedupeKey: "seed:xp", createdAt: now });
    const level = levelForXp(xp);
    await setLevelSeen(db, id, level);
    // Equip the best of each kind this level allows, rotating through what is unlocked so the board shows variety.
    const avatars = AVATARS.filter((a) => a.level <= level);
    const frames = FRAMES.filter((f) => f.level <= level);
    const titles = TITLES.filter((t) => t.level <= level);
    await equipCosmetic(db, id, "avatar", avatars[(i * 5) % avatars.length]!.id);
    await equipCosmetic(db, id, "frame", frames[frames.length - 1 - (i % Math.min(2, frames.length))]!.id);
    await equipCosmetic(db, id, "title", titles[titles.length - 1]!.id);
    for (const league of ["NFL", "NBA"] as const) {
      if (i % 4 === 3 && league === "NBA") continue; // a few players pick only one league
      const teams = SIM_TEAMS[league];
      await setFandomPick(db, id, league, teams[(i * 3 + (league === "NBA" ? 1 : 0)) % teams.length]!.id, now);
    }
    // Phase 2a: a main sport for everyone past the first quest, a play streak that carries on tomorrow, and a dealt hand of missions.
    if (xp >= 100) {
      await setMainSport(db, id, i % 2 === 0 ? "NBA" : "NFL", now);
      const streak = STREAKS[i] ?? 0;
      if (streak > 0) {
        await db
          .insert(schema.userStreaks)
          .values({ userId: id, current: streak, longest: streak + (i % 4), freezes: Math.min(STREAK_FREEZE_MAX, Math.floor(streak / STREAK_FREEZE_EVERY)), lastDay: addDaysToDayId(dayIdFor(now), -1) })
          .onConflictDoUpdate({ target: schema.userStreaks.userId, set: { current: streak, longest: streak + (i % 4), freezes: Math.min(STREAK_FREEZE_MAX, Math.floor(streak / STREAK_FREEZE_EVERY)), lastDay: addDaysToDayId(dayIdFor(now), -1) } });
      }
      // Dealt two days ago so the demo bets since then count toward progress (some complete and pay XP).
      await refreshMissions(db, id, new Date(now.getTime() - 2 * DAY_MS));
      await refreshMissions(db, id, now);
    }
  }
}

/** Achievements (XP, rarity) and a profile showcase of each player's best three. */
async function seedAchievements(db: Db, now: Date) {
  const users = await db.select({ id: schema.user.id, name: schema.user.displayName }).from(schema.user).where(inArray(schema.user.displayName, DEMO_NAMES));
  for (const u of users) {
    await grantAchievementsFor(db, u.id, now);
    // (No fake "season_champion" grant: the trophy case reads real board finishes, so a fake diamond would contradict it.)
    if ((await getShowcase(db, u.id)).length > 0) continue;
    const held = (await listUserAchievements(db, u.id)).map((a) => achievementById(a.achievementId)!).filter(Boolean);
    held.sort((a, b) => tierRank(b.tier) - tierRank(a.tier) || a.id.localeCompare(b.id));
    for (const a of held.slice(0, 3)) await pinAchievement(db, u.id, a.id);
  }
  console.log(`[seed] achievements granted and showcases pinned for ${users.length} players`);
}

/**
 * A public NBA survivor pool that starts tomorrow (NY), so it is still open to join and pick. The system
 * "NFL Survivor" pool is always under way at seed time, so it cannot be joined; the e2e suite uses this one.
 */
async function seedOpenSurvivor(db: Db, now: Date): Promise<void> {
  const tomorrow = addDaysToDayId(dayIdFor(now), 1);
  await createPool(db, {
    kind: "survivor",
    name: "NBA Survivor - fresh start",
    league: "NBA",
    createdBy: null,
    visibility: "public",
    startsAt: dayBounds(tomorrow).start,
    endsAt: dayBounds(addDaysToDayId(tomorrow, 7)).start,
    now,
    systemKey: "seed-open-nba-survivor",
  });
}

async function main() {
  const db = openDatabase();
  const migrationsFolder = process.env.MIGRATIONS_DIR ?? path.resolve(process.cwd(), "../../packages/db/drizzle");
  await migrate(db, { migrationsFolder });
  const provider = new SimulatedOddsProvider({ seed: resolveOddsSeed() });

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

  await seedSocial(db, realNow);
  await seedOpenSurvivor(db, realNow);
  // Known dev/e2e beta code (only matters when BETA_GATE=on). Never created by a migration.
  await createBetaCode(db, { code: "BETA-DEV1", label: "Dev seed code (unlimited)", createdBy: "seed" });
  await seedProgression(db, realNow);
  await seedAchievements(db, realNow);
  const [xc] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.xpEntries).where(eq(schema.xpEntries.reason, "seed"));
  console.log(`[seed] progression: ${xc?.n} seeded XP entries`);

  const client = (db as unknown as { $client?: { close?: () => Promise<void> } }).$client;
  await client?.close?.();
}

main().catch((e) => {
  console.error("[seed] failed", e);
  process.exit(1);
});
