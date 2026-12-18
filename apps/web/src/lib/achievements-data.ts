// Achievement data for pages: rarity (cached per request), showcase views. Server-only.
import "server-only";
import { cache } from "react";
import { ACHIEVEMENTS, type AchievementDef, achievementHint, achievementXp, rarityLabel, seasonIdFor, type AchievementCategory } from "@alg/core";
import { getAchievementRarity, getShowcase, listUserAchievements, type Db } from "@alg/db";
import { getReadyDb } from "@/server/db";
import type { AchievementView } from "@/lib/types";

/** "12.4% of players" per achievement id, among players with a bet this season. One query pair per request. */
export const getRarityLabels = cache(async (): Promise<Map<string, string>> => {
  const db = await getReadyDb();
  const r = await getAchievementRarity(db, seasonIdFor(new Date()));
  return new Map(ACHIEVEMENTS.map((a) => [a.id, rarityLabel(r.holders.get(a.id) ?? 0, r.active)]));
});

const view = (a: (typeof ACHIEVEMENTS)[number], earnedAt: Date | null, rarity: string | undefined, pinned: boolean): AchievementView => ({
  id: a.id,
  name: a.name,
  description: a.description,
  tier: a.tier,
  category: a.category as AchievementCategory,
  hint: achievementHint(a),
  pending: (a as AchievementDef).pending ?? null,
  xp: achievementXp(a.tier),
  earned: earnedAt !== null,
  earnedAt,
  rarity,
  pinned,
});

/** A player's pinned achievements with rarity, in slot order. Pins of unknown ids are dropped. */
export async function getShowcaseViews(db: Db, userId: string, earned?: { achievementId: string; earnedAt: Date }[]): Promise<AchievementView[]> {
  const [ids, held, rarity] = await Promise.all([getShowcase(db, userId), earned ? Promise.resolve(earned) : listUserAchievements(db, userId), getRarityLabels()]);
  const byId = new Map(held.map((e) => [e.achievementId, e.earnedAt]));
  const out: AchievementView[] = [];
  for (const id of ids) {
    const def = ACHIEVEMENTS.find((a) => a.id === id);
    const at = byId.get(id);
    if (def && at) out.push(view(def, at, rarity.get(id), true));
  }
  return out;
}

/** Every achievement for the viewer's own page: earned state, rarity, pins. */
export async function getAchievementsPageData(db: Db, userId: string): Promise<{ all: AchievementView[]; pinnedCount: number; earnedCount: number; xpEarned: number }> {
  const [held, pins, rarity] = await Promise.all([listUserAchievements(db, userId), getShowcase(db, userId), getRarityLabels()]);
  const byId = new Map(held.map((e) => [e.achievementId, e.earnedAt]));
  const all = ACHIEVEMENTS.map((a) => view(a, byId.get(a.id) ?? null, rarity.get(a.id), pins.includes(a.id)));
  const earned = all.filter((a) => a.earned);
  return { all, pinnedCount: pins.length, earnedCount: earned.length, xpEarned: earned.reduce((s, a) => s + a.xp, 0) };
}
