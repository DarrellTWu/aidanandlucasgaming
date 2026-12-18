"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { clearFandomPick, equipCosmetic, getXpTotal, markLeaderboardVisited, setFandomPick, setLevelSeen } from "@alg/db";
import { isCosmeticKind, levelForXp, type League } from "@alg/core";
import { SIM_TEAMS } from "@alg/odds";
import { getViewer } from "@/lib/data";
import { getReadyDb } from "@/server/db";
import { refreshProgress } from "@/server/progression-services";

const LEAGUES: League[] = ["NFL", "NBA"];

/** Pick one favourite team per league (an empty value clears it). Form fields are named by league. */
export async function saveFandomAction(formData: FormData): Promise<void> {
  const viewer = await getViewer();
  if (!viewer) redirect("/sign-in?next=%2Fme%2Fteams");
  const db = await getReadyDb();
  const now = new Date();
  for (const league of LEAGUES) {
    const v = formData.get(league);
    if (typeof v !== "string") continue;
    if (v === "") await clearFandomPick(db, viewer.id, league);
    else if (SIM_TEAMS[league].some((t) => t.id === v)) await setFandomPick(db, viewer.id, league, v, now);
  }
  await refreshProgress(db, viewer.id, now);
  revalidatePath("/", "layout");
  redirect("/me/teams?saved=1");
}

/** Equip one cosmetic (avatar, frame, title or slip skin). Locked items are ignored. */
export async function equipAction(formData: FormData): Promise<void> {
  const viewer = await getViewer();
  if (!viewer) return;
  const kind = formData.get("kind");
  const id = formData.get("id");
  if (typeof kind !== "string" || typeof id !== "string" || !isCosmeticKind(kind)) return;
  await equipCosmetic(await getReadyDb(), viewer.id, kind, id);
  revalidatePath("/", "layout");
}

/** Called from the client when a signed-in player opens a leaderboard page. Idempotent. */
export async function markLeaderboardVisitedAction(): Promise<void> {
  const viewer = await getViewer();
  if (!viewer) return;
  const db = await getReadyDb();
  await markLeaderboardVisited(db, viewer.id, new Date());
  await refreshProgress(db, viewer.id, new Date());
}

/** The level-up sheet was shown: do not show it again for this level. */
export async function ackLevelUpAction(): Promise<void> {
  const viewer = await getViewer();
  if (!viewer) return;
  const db = await getReadyDb();
  await setLevelSeen(db, viewer.id, levelForXp(await getXpTotal(db, viewer.id)));
}
