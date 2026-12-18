"use server";

import { revalidatePath } from "next/cache";
import type { ReactionKind } from "@alg/core";
import { followUser, getVisibleActivity, getBetWithLegs, canViewBet, setShareOpenPicks, toggleReaction, unfollowUser } from "@alg/db";
import { z } from "zod";
import { getViewer } from "@/lib/data";
import { idSchema, reactionSchema, tailRequestSchema } from "@/lib/schemas";
import { getReadyDb } from "@/server/db";
import { POLICIES, limitByUser } from "@/server/rate-limit";
import { notifyFollowed } from "@/server/notification-services";
import { prepareTail, type PrepareTailResult } from "@/server/social-services";

const SLOW_DOWN = "You're doing that too quickly. Try again in a little while.";

/** Legs for tailing / fading a shared bet, priced at the current markets (the slip re-checks on placement). */
export async function prepareTailAction(input: { betId: string; mode: "tail" | "fade" }): Promise<PrepareTailResult> {
  const viewer = await getViewer();
  if (!viewer) return { ok: false, message: "Sign in to tail or fade a bet." };
  const parsed = tailRequestSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "That bet is not valid." };
  if (!(await limitByUser(POLICIES.tailPrepare, viewer.id))) return { ok: false, message: SLOW_DOWN };
  return prepareTail(await getReadyDb(), viewer.id, parsed.data.betId, parsed.data.mode, new Date());
}

export type ReactResult = { ok: true; mine: ReactionKind | null } | { ok: false; error: string };

/** One reaction per user per item: same kind toggles it off, another kind replaces it. */
export async function reactAction(input: { targetType: "activity" | "bet"; targetId: string; kind: ReactionKind }): Promise<ReactResult> {
  const viewer = await getViewer();
  if (!viewer) return { ok: false, error: "Sign in to react." };
  const parsed = reactionSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "That reaction is not valid." };
  if (!(await limitByUser(POLICIES.react, viewer.id))) return { ok: false, error: SLOW_DOWN };
  const db = await getReadyDb();
  const { targetType, targetId, kind } = parsed.data;
  // Only react to what you can see.
  let allowed = false;
  if (targetType === "activity") {
    allowed = (await getVisibleActivity(db, viewer.id, targetId)) !== null;
  } else {
    const bet = await getBetWithLegs(db, targetId);
    allowed = bet !== null && (await canViewBet(db, viewer.id, bet));
  }
  if (!allowed) return { ok: false, error: "That item is not available." };
  const mine = await toggleReaction(db, viewer.id, targetType, targetId, kind);
  revalidatePath("/", "layout");
  return { ok: true, mine };
}

export async function followAction(userId: string, follow: boolean): Promise<{ ok: boolean; error?: string }> {
  const viewer = await getViewer();
  if (!viewer) return { ok: false, error: "Sign in to follow players." };
  const parsed = idSchema.safeParse(userId);
  if (!parsed.success) return { ok: false, error: "That player is not valid." };
  if (parsed.data === viewer.id) return { ok: false, error: "You can't follow yourself." };
  if (!(await limitByUser(POLICIES.follow, viewer.id))) return { ok: false, error: SLOW_DOWN };
  const db = await getReadyDb();
  try {
    if (follow) {
      if (await followUser(db, viewer.id, parsed.data)) await notifyFollowed(db, viewer.id, parsed.data, new Date());
    }
    else await unfollowUser(db, viewer.id, parsed.data);
  } catch (e) {
    // foreign key violation: no such user
    console.error("[follow]", e);
    return { ok: false, error: "That player is not valid." };
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

const shareSchema = z.boolean();

export async function setSharePicksAction(share: boolean): Promise<{ ok: boolean; error?: string }> {
  const viewer = await getViewer();
  if (!viewer) return { ok: false, error: "Sign in first." };
  const parsed = shareSchema.safeParse(share);
  if (!parsed.success) return { ok: false, error: "Invalid setting." };
  if (!(await limitByUser(POLICIES.settings, viewer.id))) return { ok: false, error: SLOW_DOWN };
  await setShareOpenPicks(await getReadyDb(), viewer.id, parsed.data);
  revalidatePath("/", "layout");
  return { ok: true };
}
