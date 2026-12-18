"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { achievementById } from "@alg/core";
import { pinAchievement, unpinAchievement } from "@alg/db";
import { getViewer } from "@/lib/data";
import { getReadyDb } from "@/server/db";

/** Pin or unpin an earned achievement on the profile showcase (max 3). Redirects back with a status for the page to show. */
export async function toggleShowcaseAction(formData: FormData): Promise<void> {
  const viewer = await getViewer();
  if (!viewer) redirect("/sign-in?next=%2Fme%2Fachievements");
  const id = formData.get("id");
  const op = formData.get("op");
  const cat = formData.get("cat");
  const back = typeof cat === "string" && cat ? `/me/achievements?cat=${encodeURIComponent(cat)}` : "/me/achievements";
  if (typeof id !== "string" || !achievementById(id)) redirect(back);
  const db = await getReadyDb();
  let status = "";
  if (op === "unpin") {
    await unpinAchievement(db, viewer.id, id);
    status = "unpinned";
  } else {
    status = await pinAchievement(db, viewer.id, id);
  }
  revalidatePath("/", "layout");
  redirect(`${back}${back.includes("?") ? "&" : "?"}pin=${status}`);
}
