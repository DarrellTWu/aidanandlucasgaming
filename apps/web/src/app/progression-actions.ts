"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { clearFandomPick, equipCosmetic, getMainSport, getXpTotal, markLeaderboardVisited, rerollMission, setFandomPick, setLevelSeen, setMainSport } from "@alg/db";
import { isCosmeticKind, isLeague, levelForXp, type League } from "@alg/core";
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
  // The main sport (quest 1) is part of the same form. A blocked switch is reported, not an error.
  let mainResult = "";
  const main = formData.get("main");
  if (typeof main === "string" && isLeague(main)) {
    const r = await setMainSport(db, viewer.id, main, now);
    if (!r.ok && r.reason === "switch_used") mainResult = "&main=switch_used";
  }
  await refreshProgress(db, viewer.id, now, { force: true });
  revalidatePath("/", "layout");
  redirect(`/me/teams?saved=1${mainResult}`);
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
  await refreshProgress(db, viewer.id, new Date(), { force: true });
}

/** The level-up sheet was shown: do not show it again for this level. */
export async function ackLevelUpAction(): Promise<void> {
  const viewer = await getViewer();
  if (!viewer) return;
  const db = await getReadyDb();
  await setLevelSeen(db, viewer.id, levelForXp(await getXpTotal(db, viewer.id)));
}

/** Reroll one held mission (one free reroll per New York day). */
export async function rerollMissionAction(formData: FormData): Promise<void> {
  const viewer = await getViewer();
  if (!viewer) return;
  const id = formData.get("id");
  if (typeof id !== "string") return;
  const db = await getReadyDb();
  const now = new Date();
  await rerollMission(db, viewer.id, id, now, await getMainSport(db, viewer.id, now));
  revalidatePath("/", "layout");
}
