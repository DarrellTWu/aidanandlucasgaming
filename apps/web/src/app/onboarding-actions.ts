"use server";

import { revalidatePath } from "next/cache";
import { dismissStarterChecklist, markOddsGuideRead } from "@alg/db";
import { getViewer } from "@/lib/data";
import { getReadyDb } from "@/server/db";
import { refreshProgress } from "@/server/progression-services";
import { grantAchievementsFor } from "@/server/social-services";

/** Called when a signed-in player opens the odds explainer. Idempotent; may complete the Starter checklist. */
export async function markOddsReadAction(): Promise<void> {
  const viewer = await getViewer();
  if (!viewer) return;
  const db = await getReadyDb();
  const now = new Date();
  await markOddsGuideRead(db, viewer.id, now);
  await grantAchievementsFor(db, viewer.id, now);
  await refreshProgress(db, viewer.id, now, { force: true });
  revalidatePath("/", "layout");
}

export async function dismissChecklistAction(): Promise<void> {
  const viewer = await getViewer();
  if (!viewer) return;
  await dismissStarterChecklist(await getReadyDb(), viewer.id, new Date());
  revalidatePath("/");
}
