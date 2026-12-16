"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { poolWindowFor } from "@alg/core";
import { NotFoundError, PlayLimitError, PoolError, createPool, joinPool, savePickemPicks, savePropPicks, saveSurvivorPick, schema } from "@alg/db";
import { and, eq, gte } from "drizzle-orm";
import { getViewer } from "@/lib/data";
import { firstIssue, formString, groupPoolSchema, idSchema, pickemSaveSchema, propSaveSchema, survivorPickSchema } from "@/lib/schemas";
import { getReadyDb } from "@/server/db";
import { POLICIES, limitByUser } from "@/server/rate-limit";

export interface PoolFormState {
  error?: string;
  values?: { name?: string };
}
export type PoolActionResult = { error: string } | { ok: true };

const SLOW_DOWN = "You're doing that too quickly. Try again in a little while.";

function poolError(e: unknown): string {
  if (e instanceof PoolError || e instanceof PlayLimitError) return e.message;
  if (e instanceof NotFoundError) return "That pool no longer exists.";
  console.error("[pools]", e);
  return "Something went wrong. Please try again.";
}

export async function joinPoolAction(poolId: string): Promise<{ error: string } | void> {
  const viewer = await getViewer();
  if (!viewer) redirect("/sign-in?next=%2Fpools");
  const parsed = idSchema.safeParse(poolId);
  if (!parsed.success) return { error: "That pool is not valid." };
  if (!(await limitByUser(POLICIES.poolJoin, viewer.id))) return { error: SLOW_DOWN };
  try {
    await joinPool(await getReadyDb(), parsed.data, viewer.id, new Date());
  } catch (e) {
    return { error: poolError(e) };
  }
  revalidatePath("/pools", "layout");
  redirect(`/pools/${parsed.data}`);
}

export async function survivorPickAction(input: unknown): Promise<PoolActionResult> {
  const viewer = await getViewer();
  if (!viewer) return { error: "Sign in to make picks." };
  const parsed = survivorPickSchema.safeParse(input);
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  if (!(await limitByUser(POLICIES.poolPick, viewer.id))) return { error: SLOW_DOWN };
  try {
    await saveSurvivorPick(await getReadyDb(), { ...parsed.data, userId: viewer.id, now: new Date() });
  } catch (e) {
    return { error: poolError(e) };
  }
  revalidatePath(`/pools/${parsed.data.poolId}`);
  return { ok: true };
}

export async function savePickemAction(input: unknown): Promise<PoolActionResult> {
  const viewer = await getViewer();
  if (!viewer) return { error: "Sign in to make picks." };
  const parsed = pickemSaveSchema.safeParse(input);
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  if (!(await limitByUser(POLICIES.poolPick, viewer.id))) return { error: SLOW_DOWN };
  try {
    await savePickemPicks(await getReadyDb(), {
      poolId: parsed.data.poolId,
      userId: viewer.id,
      roundKey: parsed.data.roundKey,
      picks: parsed.data.picks,
      now: new Date(),
    });
  } catch (e) {
    return { error: poolError(e) };
  }
  revalidatePath(`/pools/${parsed.data.poolId}`);
  return { ok: true };
}

export async function savePropsAction(input: unknown): Promise<PoolActionResult> {
  const viewer = await getViewer();
  if (!viewer) return { error: "Sign in to make picks." };
  const parsed = propSaveSchema.safeParse(input);
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  if (!(await limitByUser(POLICIES.poolPick, viewer.id))) return { error: SLOW_DOWN };
  try {
    await savePropPicks(await getReadyDb(), { ...parsed.data, userId: viewer.id, now: new Date() });
  } catch (e) {
    return { error: poolError(e) };
  }
  revalidatePath(`/pools/${parsed.data.poolId}`);
  return { ok: true };
}

/** Group pool: members only; creator joins automatically when entry is still open. */
export async function createGroupPoolAction(_prev: PoolFormState, fd: FormData): Promise<PoolFormState> {
  const viewer = await getViewer();
  if (!viewer) return { error: "Sign in to create a pool." };
  const values = { name: formString(fd, "name")?.trim() ?? "" };
  const parsed = groupPoolSchema.safeParse({
    groupId: formString(fd, "groupId"),
    name: formString(fd, "name"),
    kind: formString(fd, "kind"),
    league: formString(fd, "league"),
    window: formString(fd, "window"),
    confidence: formString(fd, "confidence") === "on",
  });
  if (!parsed.success) return { error: firstIssue(parsed.error), values };
  if (!(await limitByUser(POLICIES.poolCreate, viewer.id))) return { error: SLOW_DOWN, values };
  const db = await getReadyDb();
  const now = new Date();
  let id: string;
  try {
    const upcoming = await db
      .select({ league: schema.events.league, startsAt: schema.events.startsAt, status: schema.events.status })
      .from(schema.events)
      .where(and(eq(schema.events.league, parsed.data.league), gte(schema.events.startsAt, now)));
    const win = poolWindowFor(parsed.data.kind, parsed.data.league, parsed.data.window, now, upcoming);
    if (!win) return { error: `No upcoming ${parsed.data.league} games to play right now. Try again closer to the next slate.`, values };
    const pool = await createPool(db, {
      kind: parsed.data.kind,
      name: parsed.data.name,
      league: parsed.data.league,
      createdBy: viewer.id,
      groupId: parsed.data.groupId,
      visibility: "group",
      startsAt: win.startsAt,
      endsAt: win.endsAt,
      confidence: parsed.data.confidence,
      now,
    });
    id = pool.id;
    await joinPool(db, id, viewer.id, now).catch(() => undefined);
  } catch (e) {
    return { error: poolError(e), values };
  }
  revalidatePath("/", "layout");
  redirect(`/pools/${id}`);
}
