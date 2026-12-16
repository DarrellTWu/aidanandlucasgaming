"use server";

import { revalidatePath } from "next/cache";
import { isBreakOption } from "@alg/core";
import { getViewer } from "@/lib/data";
import { getReadyDb } from "@/server/db";
import {
  dismissRealityCheckForUser,
  dismissReminderForUser,
  saveLimitsForUser,
  takeBreakForUser,
  type HealthResult,
} from "@/server/health-services";
import { POLICIES, limitByUser } from "@/server/rate-limit";

const SLOW_DOWN = "You're doing that too quickly. Try again in a little while.";
const SIGN_IN = "Sign in to change your settings.";

/** Daily bet-count limit and time reminder. Input: { dailyBetLimit: number | null, reminderMinutes: number | null }. */
export async function saveLimitsAction(input: { dailyBetLimit: number | null; reminderMinutes: number | null }): Promise<HealthResult> {
  const viewer = await getViewer();
  if (!viewer) return { ok: false, error: SIGN_IN };
  if (!(await limitByUser(POLICIES.settings, viewer.id))) return { ok: false, error: SLOW_DOWN };
  const res = await saveLimitsForUser(await getReadyDb(), viewer.id, { dailyBetLimit: input?.dailyBetLimit, reminderMinutes: input?.reminderMinutes }, new Date());
  if (res.ok) revalidatePath("/", "layout");
  return res;
}

/** Start or extend a break: "24h" | "7d" | "30d". Never shortens one already set. */
export async function takeBreakAction(option: string): Promise<HealthResult> {
  const viewer = await getViewer();
  if (!viewer) return { ok: false, error: SIGN_IN };
  if (!isBreakOption(option)) return { ok: false, error: "Choose 24 hours, 7 days or 30 days." };
  if (!(await limitByUser(POLICIES.settings, viewer.id))) return { ok: false, error: SLOW_DOWN };
  const res = await takeBreakForUser(await getReadyDb(), viewer.id, option, new Date());
  if (res.ok) revalidatePath("/", "layout");
  return res;
}

/** Form actions for the calm banner and card: dismiss for today. */
export async function dismissReminderAction(): Promise<void> {
  const viewer = await getViewer();
  if (!viewer) return;
  await dismissReminderForUser(await getReadyDb(), viewer.id, new Date());
  revalidatePath("/", "layout");
}

export async function dismissRealityCheckAction(): Promise<void> {
  const viewer = await getViewer();
  if (!viewer) return;
  await dismissRealityCheckForUser(await getReadyDb(), viewer.id, new Date());
  revalidatePath("/", "layout");
}
