"use server";

import { revalidatePath } from "next/cache";
import { BETA_LABEL_MAX, BETA_MAX_USES_CAP, BETA_WAITLIST_NOTE_MAX } from "@alg/core";
import { addToWaitlist, createBetaCode, issueWaitlistCode, revokeBetaCode } from "@alg/db";
import { z } from "zod";
import { firstIssue, formString, idSchema } from "@/lib/schemas";
import { getBetaAdminEmail } from "@/server/beta";
import { getReadyDb } from "@/server/db";
import { POLICIES, limitByIp } from "@/server/rate-limit";

export interface BetaFormState {
  error?: string;
  ok?: string;
}

const waitlistSchema = z.object({
  email: z.string().trim().min(1, "Enter your email address.").max(254).pipe(z.email("Enter a valid email address.")),
  note: z.string().trim().max(BETA_WAITLIST_NOTE_MAX, `Keep the note under ${BETA_WAITLIST_NOTE_MAX} characters.`).optional(),
});

/** Public. Stores the email for the owner to invite manually; no email is sent. Repeats are accepted silently. */
export async function joinWaitlistAction(_prev: BetaFormState, fd: FormData): Promise<BetaFormState> {
  const parsed = waitlistSchema.safeParse({ email: formString(fd, "email"), note: formString(fd, "note") || undefined });
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  if (!(await limitByIp(POLICIES.betaWaitlist))) return { error: "Too many requests. Please try again later." };
  await addToWaitlist(await getReadyDb(), parsed.data.email, parsed.data.note ?? null);
  return { ok: "You're on the list. We'll reach out when a spot opens." };
}

const createCodeSchema = z.object({
  label: z.string().trim().max(BETA_LABEL_MAX, `Label is at most ${BETA_LABEL_MAX} characters.`).optional(),
  maxUses: z.preprocess(
    (v) => (v === "" || v === undefined ? null : Number(v)),
    z.number().int("Max uses must be a whole number.").min(1, "Max uses must be at least 1.").max(BETA_MAX_USES_CAP).nullable(),
  ),
  expiresAt: z.preprocess((v) => (v === "" || v === undefined ? null : new Date(`${v}T23:59:59Z`)), z.date({ error: "Invalid expiry date." }).nullable()),
});

export async function createBetaCodeAction(_prev: BetaFormState, fd: FormData): Promise<BetaFormState> {
  const admin = await getBetaAdminEmail();
  if (!admin) return { error: "Not allowed." };
  const parsed = createCodeSchema.safeParse({
    label: formString(fd, "label") || undefined,
    maxUses: formString(fd, "maxUses"),
    expiresAt: formString(fd, "expiresAt"),
  });
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const code = await createBetaCode(await getReadyDb(), { ...parsed.data, createdBy: admin });
  revalidatePath("/admin/beta");
  return { ok: `Created ${code.code}.` };
}

export async function revokeBetaCodeAction(fd: FormData): Promise<void> {
  if (!(await getBetaAdminEmail())) return;
  const id = idSchema.safeParse(formString(fd, "id"));
  if (!id.success) return;
  await revokeBetaCode(await getReadyDb(), id.data, new Date());
  revalidatePath("/admin/beta");
}

export async function issueWaitlistCodeAction(fd: FormData): Promise<void> {
  const admin = await getBetaAdminEmail();
  if (!admin) return;
  const id = idSchema.safeParse(formString(fd, "id"));
  if (!id.success) return;
  await issueWaitlistCode(await getReadyDb(), id.data, admin);
  revalidatePath("/admin/beta");
}
