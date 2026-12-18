"use server";

import { revalidatePath } from "next/cache";
import { NOTIFICATION_CATEGORIES, type NotificationCategory } from "@alg/core";
import { removePushSubscriptions, savePushSubscription, setPushCategory } from "@alg/db";
import { headers } from "next/headers";
import { z } from "zod";
import { getViewer } from "@/lib/data";
import { getReadyDb } from "@/server/db";
import { pushEnabled } from "@/server/push-services";
import { POLICIES, limitByUser } from "@/server/rate-limit";

type Result = { ok: boolean; error?: string };

const subscriptionSchema = z.object({
  endpoint: z.url().max(1000).startsWith("https://"),
  keys: z.object({ p256dh: z.string().min(10).max(200), auth: z.string().min(8).max(100) }),
});

/** Opt in this device. Called only from the button click that follows the browser's permission prompt. */
export async function subscribePushAction(raw: unknown): Promise<Result> {
  const viewer = await getViewer();
  if (!viewer) return { ok: false, error: "Sign in first." };
  if (!pushEnabled()) return { ok: false, error: "Push pings are not available right now." };
  const parsed = subscriptionSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "That subscription was not valid." };
  if (!(await limitByUser(POLICIES.settings, viewer.id))) return { ok: false, error: "You're doing that too quickly. Try again in a little while." };
  const ua = (await headers()).get("user-agent");
  await savePushSubscription(await getReadyDb(), viewer.id, { endpoint: parsed.data.endpoint, p256dh: parsed.data.keys.p256dh, auth: parsed.data.keys.auth, userAgent: ua }, new Date());
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Opt out: removes this device, or every device when no endpoint is given. */
export async function unsubscribePushAction(endpoint?: string): Promise<Result> {
  const viewer = await getViewer();
  if (!viewer) return { ok: false, error: "Sign in first." };
  if (!(await limitByUser(POLICIES.settings, viewer.id))) return { ok: false, error: "You're doing that too quickly. Try again in a little while." };
  await removePushSubscriptions(await getReadyDb(), viewer.id, typeof endpoint === "string" ? endpoint : undefined);
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function setPushCategoryAction(category: NotificationCategory, enabled: boolean): Promise<Result> {
  const viewer = await getViewer();
  if (!viewer) return { ok: false, error: "Sign in first." };
  if (!NOTIFICATION_CATEGORIES.some((c) => c.id === category) || typeof enabled !== "boolean") return { ok: false, error: "Invalid setting." };
  if (!(await limitByUser(POLICIES.settings, viewer.id))) return { ok: false, error: "You're doing that too quickly. Try again in a little while." };
  await setPushCategory(await getReadyDb(), viewer.id, category, enabled);
  revalidatePath("/", "layout");
  return { ok: true };
}
