// Server-side data for share cards and the public achievement page. Public data only: never balances.
import "server-only";
import { and, eq, inArray, isNull } from "drizzle-orm";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { ACHIEVEMENTS, achievementXp, type AchievementDef, achievementHint, type PlayerFlair } from "@alg/core";
import { getUserByDisplayName, listSettledSeasonBetsWithLegs, listUserAchievements, schema } from "@alg/db";
import { getRarityLabels } from "@/lib/achievements-data";
import { getFlair } from "@/lib/progress-data";
import { mostFrequent, resolveOrigin, type RecapCardInput } from "@/lib/share-cards";
import { DISPLAY_NAME_RE } from "@/lib/validation";
import { getDbAfterTick } from "@/server/runtime";
import type { AchievementView } from "@/lib/types";

/** Absolute origin for og:image / canonical URLs: BETTER_AUTH_URL, else the request's host. */
export async function getSiteOrigin(): Promise<string> {
  const h = await headers();
  return resolveOrigin({ envUrl: process.env.BETTER_AUTH_URL, host: h.get("x-forwarded-host") ?? h.get("host"), proto: h.get("x-forwarded-proto") });
}

export interface AchievementShare {
  displayName: string;
  userId: string;
  flair: PlayerFlair | null;
  achievement: AchievementView;
}

/** A player's earned achievement (public). Null when the player or badge is unknown, or the badge is not earned. */
export async function getAchievementShare(displayName: string, achievementId: string): Promise<AchievementShare | null> {
  if (!DISPLAY_NAME_RE.test(displayName)) return null;
  const def = ACHIEVEMENTS.find((a) => a.id === achievementId);
  if (!def) return null;
  const db = await getDbAfterTick();
  const u = await getUserByDisplayName(db, displayName);
  if (!u) return null;
  const earned = (await listUserAchievements(db, u.id)).find((e) => e.achievementId === achievementId);
  if (!earned) return null;
  const [rarity, flair] = await Promise.all([getRarityLabels(), getFlair([u.id])]);
  return {
    displayName: u.displayName,
    userId: u.id,
    flair: flair.get(u.id) ?? null,
    achievement: {
      id: def.id,
      name: def.name,
      description: def.description,
      tier: def.tier,
      category: def.category,
      hint: achievementHint(def),
      pending: (def as AchievementDef).pending ?? null,
      xp: achievementXp(def.tier),
      earned: true,
      earnedAt: earned.earnedAt,
      rarity: rarity.get(def.id),
    },
  };
}

/** Recap numbers the recap page itself does not show: biggest winning parlay and most-bet team. */
export async function getRecapExtras(displayName: string, seasonId: string): Promise<(Pick<RecapCardInput, "biggestParlay" | "favouriteTeam"> & { flair: PlayerFlair | null }) | null> {
  if (!DISPLAY_NAME_RE.test(displayName)) return null;
  const db = await getDbAfterTick();
  const u = await getUserByDisplayName(db, displayName);
  if (!u) return null;
  const userId = u.id;
  const bets = await listSettledSeasonBetsWithLegs(db, userId, seasonId);
  let biggestParlay: RecapCardInput["biggestParlay"] = null;
  for (const b of bets) {
    if (b.status !== "won" || b.legs.length < 2) continue;
    const profit = (b.payout ?? 0) - b.stake;
    if (profit > 0 && (!biggestParlay || profit > biggestParlay.profit)) biggestParlay = { profit, legs: b.legs.length };
  }
  const rows = await db
    .select({ side: schema.betLegs.side, home: schema.events.homeTeam, away: schema.events.awayTeam })
    .from(schema.bets)
    .innerJoin(schema.betLegs, eq(schema.betLegs.betId, schema.bets.id))
    .innerJoin(schema.events, eq(schema.events.id, schema.betLegs.eventId))
    .where(
      and(
        eq(schema.bets.userId, userId),
        eq(schema.bets.seasonId, seasonId),
        isNull(schema.bets.contestId),
        inArray(schema.bets.status, ["won", "lost", "push"]),
        inArray(schema.betLegs.marketType, ["moneyline", "spread"]),
      ),
    );
  const teams = rows.map((r) => (r.side === "home" ? r.home : r.side === "away" ? r.away : null)).filter((t): t is string => t !== null);
  return { biggestParlay, favouriteTeam: mostFrequent(teams), flair: (await getFlair([userId])).get(userId) ?? null };
}

/** Page metadata for a shareable page: title, description, absolute og:image (1200x630) and a large Twitter card. */
export async function shareMetadata(opts: { title: string; description: string; ogPath: string; path: string; noindex?: boolean }): Promise<Metadata> {
  const origin = await getSiteOrigin();
  const image = { url: `${origin}${opts.ogPath}`, width: 1200, height: 630, alt: opts.title };
  return {
    title: opts.title,
    description: opts.description,
    ...(opts.noindex ? { robots: { index: false } } : {}),
    alternates: { canonical: `${origin}${opts.path}` },
    openGraph: { title: opts.title, description: opts.description, type: "website", siteName: "Aidan & Lucas Gaming", url: `${origin}${opts.path}`, images: [image] },
    twitter: { card: "summary_large_image", title: opts.title, description: opts.description, images: [image.url] },
  };
}
