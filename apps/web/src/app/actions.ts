"use server";

import { revalidatePath } from "next/cache";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { APIError } from "better-auth/api";
import {
  GroupLimitError,
  InvalidGroupNameError,
  NotFoundError,
  createGroup,
  leaveGroup,
  schema,
} from "@alg/db";
import { sql } from "drizzle-orm";
import { getViewer } from "@/lib/data";
import {
  firstIssue,
  formString,
  groupNameSchema,
  idSchema,
  inviteCodeSchema,
  signInSchema,
  signUpSchema,
  placeBetSchema,
} from "@/lib/schemas";
import { safeNextPath } from "@/lib/validation";
import { POLICIES, limitByIp, limitByUser } from "@/server/rate-limit";
import { getAuth } from "@/server/auth";
import { abortBetaAccess, claimBetaAccess, finishBetaAccess } from "@/server/beta";
import { getReadyDb } from "@/server/db";
import { placeBetForUser, recordShareReferral, registerSignup, type SlipLegRequest } from "@/server/services";
import { REF_COOKIE } from "@/lib/share-cards";
import { joinGroupForUser } from "@/server/social-services";

// ---------------------------------------------------------------------------
// Betting
// ---------------------------------------------------------------------------

export interface PlaceBetInput {
  stake: number;
  legs: SlipLegRequest[];
  /** Bet from this contest's wallet; omitted/null = the season wallet */
  contestId?: string | null;
  /** Set when this slip tails / fades another player's shared bet (the server verifies the legs). */
  tailedFromBetId?: string | null;
  tailMode?: "tail" | "fade" | null;
}

export type PlaceBetResult =
  | { ok: true; betId: string; balance: number }
  | { ok: false; error: string; code?: string };

export async function placeBetAction(input: PlaceBetInput): Promise<PlaceBetResult> {
  const viewer = await getViewer();
  if (!viewer) return { ok: false, error: "Sign in to place bets.", code: "unauthenticated" };

  const parsed = placeBetSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid bet slip.", code: "invalid_input" };

  if (!(await limitByUser(POLICIES.placeBet, viewer.id))) {
    return { ok: false, error: "You're placing bets too quickly. Wait a moment and try again.", code: "rate_limited" };
  }

  const db = await getReadyDb();
  const { contestId, tailedFromBetId, tailMode, ...slip } = parsed.data;
  const origin = tailedFromBetId && tailMode ? { betId: tailedFromBetId, mode: tailMode } : null;
  const res = await placeBetForUser(db, viewer.id, slip, new Date(), contestId ?? null, origin);
  if (!res.ok) {
    const changed = res.errors.some((e) => e.code === "odds_changed" || e.code === "line_changed");
    return {
      ok: false,
      code: changed ? "odds_changed" : (res.code ?? res.errors[0]?.code),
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
  values?: { displayName?: string; email?: string; age?: boolean; betaCode?: string };
}

const str = (fd: FormData, k: string) => (typeof fd.get(k) === "string" ? (fd.get(k) as string).trim() : "");
const TOO_MANY = "Too many attempts. Please wait a few minutes and try again.";

export async function signUpAction(_prev: AuthFormState, fd: FormData): Promise<AuthFormState> {
  const values = { displayName: str(fd, "displayName"), email: str(fd, "email"), age: fd.get("age") === "on", betaCode: str(fd, "betaCode") };
  const err = (error: string): AuthFormState => ({ error, values });

  const parsed = signUpSchema.safeParse({
    displayName: formString(fd, "displayName"),
    email: formString(fd, "email"),
    password: formString(fd, "password"),
    age: formString(fd, "age"),
    invite: formString(fd, "invite") || undefined,
    betaCode: formString(fd, "betaCode") || undefined,
  });
  if (!parsed.success) return err(firstIssue(parsed.error));
  const { displayName, email, password, invite, betaCode } = parsed.data;

  if (!(await limitByIp(POLICIES.signUp))) return err(TOO_MANY);

  const db = await getReadyDb();
  const taken = await db
    .select({ id: schema.user.id })
    .from(schema.user)
    .where(sql`lower(${schema.user.displayName}) = ${displayName.toLowerCase()}`)
    .limit(1);
  if (taken.length > 0) return err("That display name is taken. Please pick another.");

  // Private beta gate (no-op unless BETA_GATE=on). Claims a code use atomically; undone below if sign-up fails.
  const access = await claimBetaAccess(db, { betaCode, invite, email });
  if (!access.ok) return err(access.error);

  let joinedGroupId: string | null = null;
  let accountCreated = false;
  try {
    // `ageAttested` (the 18+ box, checked above by signUpSchema) makes the auth create hook stamp ageAttestedAt
    // server-side. Better Auth's sign-up body accepts extra keys at runtime but its type does not list them.
    const body = { email, password, name: displayName, displayName, ageAttested: true };
    const res = await getAuth().api.signUpEmail({ body });
    accountCreated = true;
    try {
      await finishBetaAccess(db, access, res.user.id);
    } catch (e) {
      console.error("[sign-up] beta redemption", e);
    }
    if (invite) {
      // Never fail a successful sign-up because of the invite.
      try {
        joinedGroupId = await registerSignup(db, res.user.id, invite);
      } catch (e) {
        console.error("[sign-up] invite", e);
      }
    }
    // Share-link referral (?ref= cookie): after the invite, so a group invite keeps priority. Never fails a sign-up.
    const jar = await cookies();
    const shareRef = jar.get(REF_COOKIE)?.value;
    if (shareRef) {
      await recordShareReferral(db, res.user.id, decodeURIComponent(shareRef));
      jar.delete(REF_COOKIE);
    }
  } catch (e) {
    if (!accountCreated) await abortBetaAccess(db, access).catch((er) => console.error("[sign-up] beta release", er));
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
  redirect(joinedGroupId ? `/groups/${joinedGroupId}?welcome=1` : "/welcome");
}

export async function signInAction(_prev: AuthFormState, fd: FormData): Promise<AuthFormState> {
  const values = { email: str(fd, "email") };
  const parsed = signInSchema.safeParse({ email: formString(fd, "email"), password: formString(fd, "password") });
  if (!parsed.success) return { error: "Incorrect email or password.", values };
  // Only same-site relative paths (e.g. back to /join/CODE).
  const dest = safeNextPath(formString(fd, "next")) ?? "/";

  if (!(await limitByIp(POLICIES.signIn))) return { error: TOO_MANY, values };
  try {
    await getAuth().api.signInEmail({ body: parsed.data });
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
  const values = { name: str(fd, "name") };
  const parsed = groupNameSchema.safeParse(formString(fd, "name"));
  if (!parsed.success) return { error: firstIssue(parsed.error), values };
  if (!(await limitByUser(POLICIES.groupCreate, viewer.id))) {
    return { error: "You're creating groups too quickly. Try again later.", values };
  }
  let id: string;
  try {
    id = (await createGroup(await getReadyDb(), { name: parsed.data, ownerId: viewer.id })).id;
  } catch (e) {
    return { error: groupError(e), values };
  }
  revalidatePath("/groups");
  redirect(`/groups/${id}`);
}

export async function joinGroupAction(code: string): Promise<{ error: string } | void> {
  const parsed = inviteCodeSchema.safeParse(code);
  if (!parsed.success) return { error: "That invite link is not valid any more." };
  const viewer = await getViewer();
  if (!viewer) redirect(`/sign-in?next=${encodeURIComponent(`/join/${parsed.data}`)}`);
  if (!(await limitByUser(POLICIES.groupJoin, viewer.id))) return { error: "Too many attempts. Try again in a few minutes." };
  let id: string;
  try {
    id = (await joinGroupForUser(await getReadyDb(), viewer.id, parsed.data)).group.id;
  } catch (e) {
    return { error: groupError(e) };
  }
  revalidatePath("/groups");
  redirect(`/groups/${id}`);
}

export async function leaveGroupAction(groupId: string): Promise<void> {
  const viewer = await getViewer();
  if (!viewer) redirect("/sign-in");
  const parsed = idSchema.safeParse(groupId);
  if (!parsed.success) redirect("/groups");
  await leaveGroup(await getReadyDb(), viewer.id, parsed.data);
  revalidatePath("/groups");
  redirect("/groups");
}
