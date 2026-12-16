// Server-only reads for the healthy-play UI (ADR 0010).
import "server-only";
import { cache } from "react";
import { dayIdFor, minutesFromSeconds } from "@alg/core";
import { getActivitySeconds, getPlaySettings, getPlayWeekSummary, shouldShowRealityCheck, type PlaySettings, type PlayWeekSummary } from "@alg/db";
import { getReadyDb } from "@/server/db";
import { getViewer } from "./data";

/** The calm reminder: only when a reminder is set, today's time has reached it, and it was not dismissed today. */
export const getReminder = cache(async (): Promise<{ minutes: number } | null> => {
  const viewer = await getViewer();
  if (!viewer) return null;
  const db = await getReadyDb();
  const s = await getPlaySettings(db, viewer.id);
  if (s.reminderMinutes === null) return null;
  const today = dayIdFor(new Date());
  if (s.reminderDismissedDay === today) return null;
  const minutes = minutesFromSeconds(await getActivitySeconds(db, viewer.id, today));
  return minutes >= s.reminderMinutes ? { minutes } : null;
});

export interface RealityCheckView {
  summary: PlayWeekSummary;
}

/** Week summary for the one-time reality-check card, or null when it should not show. */
export const getRealityCheck = cache(async (): Promise<RealityCheckView | null> => {
  const viewer = await getViewer();
  if (!viewer) return null;
  const db = await getReadyDb();
  const now = new Date();
  if (!(await shouldShowRealityCheck(db, viewer.id, now))) return null;
  return { summary: await getPlayWeekSummary(db, viewer.id, now) };
});

export interface PlayPanelData {
  summary: PlayWeekSummary;
  settings: PlaySettings;
}

export async function getPlayPanel(userId: string): Promise<PlayPanelData> {
  const db = await getReadyDb();
  const now = new Date();
  return { summary: await getPlayWeekSummary(db, userId, now), settings: await getPlaySettings(db, userId) };
}
