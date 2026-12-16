"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { isValidBracketStart, type League } from "@alg/core";
import { BracketError, LeagueError, NotFoundError, createBracket, createLeague, joinBracket, joinLeague, leaveLeague, startBracket } from "@alg/db";
import { getViewer } from "@/lib/data";
import { bracketCreateSchema, firstIssue, formString, idSchema, inviteCodeSchema, leagueCreateSchema } from "@/lib/schemas";
import { getReadyDb } from "@/server/db";
import { POLICIES, limitByUser } from "@/server/rate-limit";

export interface CompetitionFormState {
  error?: string;
  values?: { name?: string };
}

const SLOW_DOWN = "You're doing that too quickly. Try again in a little while.";

function failure(e: unknown): string {
  if (e instanceof BracketError || e instanceof LeagueError) return e.message;
  if (e instanceof NotFoundError) return "That no longer exists.";
  console.error("[brackets/leagues]", e);
  return "Something went wrong. Please try again.";
}

/** Knockout bracket: group-only when `groupId` is set, otherwise joined through an invite link. */
export async function createBracketAction(_prev: CompetitionFormState, fd: FormData): Promise<CompetitionFormState> {
  const viewer = await getViewer();
  if (!viewer) return { error: "Sign in to create a bracket." };
  const values = { name: formString(fd, "name")?.trim() ?? "" };
  const parsed = bracketCreateSchema.safeParse({
    groupId: formString(fd, "groupId") ?? "",
    name: formString(fd, "name"),
    league: formString(fd, "league"),
    size: formString(fd, "size"),
    start: formString(fd, "start"),
  });
  if (!parsed.success) return { error: firstIssue(parsed.error), values };
  if (!(await limitByUser(POLICIES.contestCreate, viewer.id))) return { error: SLOW_DOWN, values };
  const now = new Date();
  if (!isValidBracketStart(parsed.data.league as League, parsed.data.start, now)) return { error: "Pick one of the offered start dates.", values };
  let id: string;
  try {
    id = (
      await createBracket(await getReadyDb(), {
        name: parsed.data.name,
        createdBy: viewer.id,
        groupId: parsed.data.groupId ?? null,
        league: parsed.data.league as League,
        size: parsed.data.size,
        firstRoundStartsAt: parsed.data.start,
        now,
      })
    ).id;
  } catch (e) {
    return { error: failure(e), values };
  }
  revalidatePath("/", "layout");
  redirect(`/brackets/${id}`);
}

export async function joinBracketAction(bracketId: string, inviteCode?: string): Promise<{ error: string } | void> {
  const viewer = await getViewer();
  if (!viewer) redirect(`/sign-in?next=${encodeURIComponent(`/brackets/${bracketId}${inviteCode ? `?invite=${inviteCode}` : ""}`)}`);
  const id = idSchema.safeParse(bracketId);
  if (!id.success) return { error: "That bracket is not valid." };
  const code = inviteCode ? inviteCodeSchema.safeParse(inviteCode) : null;
  if (code && !code.success) return { error: "That invite link is not valid." };
  if (!(await limitByUser(POLICIES.contestJoin, viewer.id))) return { error: SLOW_DOWN };
  try {
    await joinBracket(await getReadyDb(), id.data, viewer.id, new Date(), code?.data ?? null);
  } catch (e) {
    return { error: failure(e) };
  }
  revalidatePath("/", "layout");
  redirect(`/brackets/${id.data}`);
}

export async function startBracketAction(bracketId: string): Promise<{ error: string } | void> {
  const viewer = await getViewer();
  if (!viewer) redirect("/sign-in");
  const id = idSchema.safeParse(bracketId);
  if (!id.success) return { error: "That bracket is not valid." };
  if (!(await limitByUser(POLICIES.contestAccept, viewer.id))) return { error: SLOW_DOWN };
  try {
    await startBracket(await getReadyDb(), id.data, viewer.id, new Date());
  } catch (e) {
    return { error: failure(e) };
  }
  revalidatePath("/", "layout");
  redirect(`/brackets/${id.data}`);
}

export async function createLeagueAction(_prev: CompetitionFormState, fd: FormData): Promise<CompetitionFormState> {
  const viewer = await getViewer();
  if (!viewer) return { error: "Sign in to create a league." };
  const values = { name: formString(fd, "name")?.trim() ?? "" };
  const parsed = leagueCreateSchema.safeParse({
    groupId: formString(fd, "groupId"),
    name: formString(fd, "name"),
    month: formString(fd, "month"),
    league: formString(fd, "league") ?? "all",
  });
  if (!parsed.success) return { error: firstIssue(parsed.error), values };
  if (!(await limitByUser(POLICIES.contestCreate, viewer.id))) return { error: SLOW_DOWN, values };
  let id: string;
  try {
    id = (
      await createLeague(await getReadyDb(), {
        name: parsed.data.name,
        groupId: parsed.data.groupId,
        createdBy: viewer.id,
        leagueFilter: parsed.data.league === "all" ? null : parsed.data.league,
        monthId: parsed.data.month,
        now: new Date(),
      })
    ).id;
  } catch (e) {
    return { error: failure(e), values };
  }
  revalidatePath("/", "layout");
  redirect(`/leagues/${id}`);
}

export async function joinLeagueAction(leagueId: string): Promise<{ error: string } | void> {
  const viewer = await getViewer();
  if (!viewer) redirect(`/sign-in?next=${encodeURIComponent(`/leagues/${leagueId}`)}`);
  const id = idSchema.safeParse(leagueId);
  if (!id.success) return { error: "That league is not valid." };
  if (!(await limitByUser(POLICIES.contestJoin, viewer.id))) return { error: SLOW_DOWN };
  try {
    await joinLeague(await getReadyDb(), id.data, viewer.id, new Date());
  } catch (e) {
    return { error: failure(e) };
  }
  revalidatePath("/", "layout");
  redirect(`/leagues/${id.data}`);
}

export async function leaveLeagueAction(leagueId: string): Promise<{ error: string } | void> {
  const viewer = await getViewer();
  if (!viewer) redirect("/sign-in");
  const id = idSchema.safeParse(leagueId);
  if (!id.success) return { error: "That league is not valid." };
  if (!(await limitByUser(POLICIES.contestJoin, viewer.id))) return { error: SLOW_DOWN };
  try {
    await leaveLeague(await getReadyDb(), id.data, viewer.id, new Date());
  } catch (e) {
    return { error: failure(e) };
  }
  revalidatePath("/", "layout");
  redirect(`/leagues/${id.data}`);
}
