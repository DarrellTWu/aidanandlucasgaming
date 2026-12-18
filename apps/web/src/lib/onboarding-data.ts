import { getStarterChecklist } from "@alg/db";
import type { StarterChecklist } from "@alg/core";
import { getViewer } from "@/lib/data";
import { getReadyDb } from "@/server/db";
import { grantAchievementsFor } from "@/server/social-services";

/** The viewer's Starter checklist, or null when signed out or dismissed. Completing it grants Rookie (idempotent). */
export async function getStarterCard(): Promise<StarterChecklist | null> {
  const viewer = await getViewer();
  if (!viewer) return null;
  const db = await getReadyDb();
  const { dismissed, ...checklist } = await getStarterChecklist(db, viewer.id);
  if (checklist.complete) await grantAchievementsFor(db, viewer.id, new Date());
  return dismissed ? null : checklist;
}
