// Progression data for pages (ADR 0011). Server-only.
import "server-only";
import { cache } from "react";
import { SIM_TEAMS } from "@alg/odds";
import { deriveQuests, levelProgress, titleName, unlocksAtLevel, type LevelProgress, type League, type PlayerFlair, type QuestLine } from "@alg/core";
import { getFlairMany, getLevelSeen, getQuestFacts, getXpTotal } from "@alg/db";
import { getViewer } from "@/lib/data";
import { getReadyDb } from "@/server/db";
import { refreshProgress } from "@/server/progression-services";
import { grantAchievementsFor } from "@/server/social-services";

export const teamName = (league: League, teamId: string): string => SIM_TEAMS[league].find((t) => t.id === teamId)?.name ?? teamId;
export const teamsFor = (league: League) => SIM_TEAMS[league];

export interface ViewerProgress extends LevelProgress {
  /** Set when the player has leveled up since the sheet was last shown */
  levelUp: { level: number; unlocks: string[] } | null;
}

/** The signed-in viewer's level and XP bar, after bringing their XP up to date. Null when signed out. */
export const getViewerProgress = cache(async (): Promise<ViewerProgress | null> => {
  const viewer = await getViewer();
  if (!viewer) return null;
  const db = await getReadyDb();
  const now = new Date();
  const { questsComplete } = await refreshProgress(db, viewer.id, now);
  if (questsComplete) await grantAchievementsFor(db, viewer.id, now);
  const progress = levelProgress(await getXpTotal(db, viewer.id));
  const seen = await getLevelSeen(db, viewer.id);
  const levelUp = progress.level > seen ? { level: progress.level, unlocks: unlocksAtLevel(progress.level).map((u) => u.label) } : null;
  return { ...progress, levelUp };
});

/** The Rookie quest line for the viewer, or null when signed out or hidden. */
export async function getQuestCard(): Promise<QuestLine | null> {
  const viewer = await getViewer();
  if (!viewer) return null;
  await getViewerProgress(); // awards anything newly earned before we read the state
  const db = await getReadyDb();
  const { dismissed, ...facts } = await getQuestFacts(db, viewer.id);
  return dismissed ? null : deriveQuests(facts);
}

/** Level, avatar, frame, title and shown fandom badges for each user id, ready to render. */
export async function getFlair(userIds: string[]): Promise<Map<string, PlayerFlair>> {
  const rows = await getFlairMany(await getReadyDb(), userIds);
  const out = new Map<string, PlayerFlair>();
  for (const [id, r] of rows) {
    out.set(id, {
      level: r.level,
      avatar: r.avatar,
      frame: r.frame,
      title: r.titleId ? titleName(r.titleId) : null,
      diamond: r.diamond,
      fandom: r.fandom.map((f) => ({ league: f.league, teamId: f.teamId, name: teamName(f.league, f.teamId) })),
    });
  }
  return out;
}
