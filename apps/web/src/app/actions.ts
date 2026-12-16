"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { APIError } from "better-auth/api";
import {
  GroupLimitError,
  InvalidGroupNameError,
  NotFoundError,
  createGroup,
  joinGroupByCode,
  leaveGroup,
  schema,
} from "@alg/db";
import { sql } from "drizzle-orm";
import { getViewer } from "@/lib/data";
import { DISPLAY_NAME_HELP, DISPLAY_NAME_RE } from "@/lib/validation";
import { getAuth } from "@/server/auth";
import { getReadyDb } from "@/server/db";
import { placeBetForUser, registerSignup, type SlipLegRequest } from "@/server/services";

// ---------------------------------------------------------------------------
// Betting
// ---------------------------------------------------------------------------

export interface PlaceBetInput {
  stake: number;
  legs: SlipLegRequest[];
}

export type PlaceBetResult =
  | { ok: true; betId: string; balance: number }
  | { ok: false; error: string; code?: string };

export async function placeBetAction(input: PlaceBetInput): Promise<PlaceBetResult> {
  const viewer = await getViewer();
  if (!viewer) return { ok: false, error: "Sign in to place bets.", code: "unauthenticated" };

  const legsOk =
    Array.isArray(input?.legs) &&
    input.legs.length <= 50 &&
    input.legs.every(
      (l) =>
        typeof l?.selectionId === "string" &&
        typeof l.eventId === "string" &&
        typeof l.americanOdds === "number" &&
        (l.line === null || typeof l.line === "number"),
    );
  if (!legsOk || typeof input.stake !== "number") return { ok: false, error: "Invalid bet slip." };

  const db = await getReadyDb();
  const res = await placeBetForUser(
    db,
    viewer.id,
    {
      stake: input.stake,
      legs: input.legs.map((l) => ({
        selectionId: l.selectionId,
        eventId: l.eventId,
        americanOdds: l.americanOdds,
        line: l.line,
      })),
    },
    new Date(),
  );
  if (!res.ok) {
    const changed = res.errors.some((e) => e.code === "odds_changed" || e.code === "line_changed");
    return {
      ok: false,
      code: changed ? "odds_changed" : res.errors[0]?.code,
      error: changed ? `${res.message} Refresh the board to see the latest prices.` : res.message,
    };
  }
  revalidatePath("/", "layout");
  return { ok: true, betId: res.betId, balance: res.balance };
}

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------

export interface AuthFormState {
  error?: string;
  /** Echoed back so React's post-action form reset doesn't wipe what the user typed. */
  values?: { displayName?: string; email?: string };
}

const str = (fd: FormData, k: string) => (typeof fd.get(k) === "string" ? (fd.get(k) as string).trim() : "");

export async function signUpAction(_prev: AuthFormState, fd: FormData): Promise<AuthFormState> {
  const displayName = str(fd, "displayName");
  const email = str(fd, "email");
  const password = (fd.get("password") as string | null) ?? "";

  const values = { displayName, email };
  const err = (error: string): AuthFormState => ({ error, values });

  if (!DISPLAY_NAME_RE.test(displayName)) return err(`Display name: ${DISPLAY_NAME_HELP}`);
  if (!email) return err("Enter your email address.");
  if (password.length < 8) return err("Password must be at least 8 characters.");
  if (fd.get("age") !== "on") return err("You must confirm you are 18 or older.");

  const db = await getReadyDb();
  const taken = await db
    .select({ id: schema.user.id })
    .from(schema.user)
    .where(sql`lower(${schema.user.displayName}) = ${displayName.toLowerCase()}`)
    .limit(1);
  if (taken.length > 0) return err("That display name is taken. Please pick another.");

  const invite = str(fd, "invite").toLowerCase();
  let joinedGroupId: string | null = null;
  try {
    const res = await getAuth().api.signUpEmail({
      body: { email, password, name: displayName, displayName, ageAttestedAt: new Date() },
    });
    if (invite) {
      // Never fail a successful sign-up because of the invite.
      try {
        joinedGroupId = await registerSignup(db, res.user.id, invite);
      } catch (e) {
        console.error("[sign-up] invite", e);
      }
    }
  } catch (e) {
    if (e instanceof APIError) {
      const msg = String(e.message ?? "");
      if (/exist|already/i.test(msg)) return err("An account with that email already exists. Try signing in.");
      return err(msg || "Could not create your account.");
    }
    // Unique violation race on display_name
    if (/display_name|unique|duplicate/i.test(String((e as Error)?.message))) {
      return err("That display name is taken. Please pick another.");
    }
    console.error("[sign-up]", e);
    return err("Could not create your account. Please try again.");
  }
  redirect(joinedGroupId ? `/groups/${joinedGroupId}` : "/");
}

export async function signInAction(_prev: AuthFormState, fd: FormData): Promise<AuthFormState> {
  const email = str(fd, "email");
  const password = (fd.get("password") as string | null) ?? "";
  const values = { email };
  // Only same-site relative paths (e.g. back to /join/CODE).
  const next = str(fd, "next");
  const dest = /^\/(?![/\\])/.test(next) ? next : "/";
  try {
    await getAuth().api.signInEmail({ body: { email, password } });
  } catch (e) {
    if (e instanceof APIError) return { error: "Incorrect email or password.", values };
    console.error("[sign-in]", e);
    return { error: "Could not sign in. Please try again.", values };
  }
  redirect(dest);
}

export async function signOutAction(): Promise<void> {
  await getAuth().api.signOut({ headers: await headers() });
  redirect("/");
}

// ---------------------------------------------------------------------------
// Groups
// ---------------------------------------------------------------------------

export interface GroupFormState {
  error?: string;
  values?: { name?: string };
}

function groupError(e: unknown): string {
  if (e instanceof GroupLimitError || e instanceof InvalidGroupNameError) return e.message;
  if (e instanceof NotFoundError) return "That invite link is not valid any more.";
  console.error("[groups]", e);
  return "Something went wrong. Please try again.";
}

export async function createGroupAction(_prev: GroupFormState, fd: FormData): Promise<GroupFormState> {
  const viewer = await getViewer();
  if (!viewer) return { error: "Sign in to create a group." };
  const name = str(fd, "name");
  let id: string;
  try {
    id = (await createGroup(await getReadyDb(), { name, ownerId: viewer.id })).id;
  } catch (e) {
    return { error: groupError(e), values: { name } };
  }
  revalidatePath("/groups");
  redirect(`/groups/${id}`);
}

export async function joinGroupAction(code: string): Promise<{ error: string } | void> {
  const viewer = await getViewer();
  if (!viewer) redirect(`/sign-in?next=${encodeURIComponent(`/join/${code}`)}`);
  let id: string;
  try {
    id = (await joinGroupByCode(await getReadyDb(), viewer.id, String(code))).group.id;
  } catch (e) {
    return { error: groupError(e) };
  }
  revalidatePath("/groups");
  redirect(`/groups/${id}`);
}

export async function leaveGroupAction(groupId: string): Promise<void> {
  const viewer = await getViewer();
  if (!viewer) redirect("/sign-in");
  await leaveGroup(await getReadyDb(), viewer.id, String(groupId));
  revalidatePath("/groups");
  redirect("/groups");
}
