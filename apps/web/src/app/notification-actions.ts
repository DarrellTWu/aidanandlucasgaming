"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { NOTIFICATION_CATEGORIES, type NotificationCategory } from "@alg/core";
import { markAllNotificationsRead, markNotificationRead, setNotificationCategory } from "@alg/db";
import { getViewer } from "@/lib/data";
import { idSchema } from "@/lib/schemas";
import { getReadyDb } from "@/server/db";
import { POLICIES, limitByUser } from "@/server/rate-limit";

/** Only same-site paths are ever followed from a stored href. */
const safeHref = (href: string | null): string | null => (href && href.startsWith("/") && !href.startsWith("//") ? href : null);

/** Click on a notification: mark it read, then go where it points (stay on the page if it points nowhere). */
export async function openNotificationAction(id: string): Promise<void> {
  const viewer = await getViewer();
  if (!viewer) redirect("/sign-in?next=%2Fnotifications");
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) return;
  const res = await markNotificationRead(await getReadyDb(), viewer.id, parsed.data, new Date());
  revalidatePath("/", "layout");
  const href = safeHref(res?.href ?? null);
  if (href) redirect(href);
}

export async function markAllReadAction(): Promise<void> {
  const viewer = await getViewer();
  if (!viewer) return;
  await markAllNotificationsRead(await getReadyDb(), viewer.id, new Date());
  revalidatePath("/", "layout");
}

export async function setNotificationCategoryAction(category: NotificationCategory, enabled: boolean): Promise<{ ok: boolean; error?: string }> {
  const viewer = await getViewer();
  if (!viewer) return { ok: false, error: "Sign in first." };
  if (!NOTIFICATION_CATEGORIES.some((c) => c.id === category) || typeof enabled !== "boolean") return { ok: false, error: "Invalid setting." };
  if (!(await limitByUser(POLICIES.settings, viewer.id))) return { ok: false, error: "You're doing that too quickly. Try again in a little while." };
  await setNotificationCategory(await getReadyDb(), viewer.id, category, enabled);
  revalidatePath("/", "layout");
  return { ok: true };
}
