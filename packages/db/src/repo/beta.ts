import { randomInt } from "node:crypto";
import {
  BETA_CODE_ALPHABET,
  BETA_CODE_LENGTH,
  betaCodeProblem,
  normalizeBetaCode,
  type BetaCodeProblem,
} from "@alg/core";
import { and, desc, eq, gt, isNull, or, sql } from "drizzle-orm";
import type { Db } from "../client";
import { betaCodes, betaRedemptions, betaWaitlist } from "../schema";

export type BetaCode = typeof betaCodes.$inferSelect;
export type WaitlistEntry = typeof betaWaitlist.$inferSelect;

export function generateBetaCode(): string {
  let s = "";
  for (let i = 0; i < BETA_CODE_LENGTH; i++) s += BETA_CODE_ALPHABET[randomInt(BETA_CODE_ALPHABET.length)];
  return s;
}

export interface CreateBetaCodeInput {
  label?: string | null;
  maxUses?: number | null;
  expiresAt?: Date | null;
  createdBy?: string | null;
  /** Fixed code (seed/tests); normalised. Generated when omitted. */
  code?: string;
}

export async function createBetaCode(db: Db, input: CreateBetaCodeInput = {}): Promise<BetaCode> {
  const fixed = input.code === undefined ? null : normalizeBetaCode(input.code);
  if (input.code !== undefined && !fixed) throw new Error("Invalid beta code.");
  for (let attempt = 0; attempt < 5; attempt++) {
    const [row] = await db
      .insert(betaCodes)
      .values({
        code: fixed ?? generateBetaCode(),
        label: input.label?.trim() || null,
        maxUses: input.maxUses ?? null,
        expiresAt: input.expiresAt ?? null,
        createdBy: input.createdBy ?? null,
      })
      .onConflictDoNothing({ target: betaCodes.code })
      .returning();
    if (row) return row;
    if (fixed) {
      const [existing] = await db.select().from(betaCodes).where(eq(betaCodes.code, fixed)).limit(1);
      if (existing) return existing;
    }
  }
  throw new Error("Could not generate a unique beta code.");
}

export type ReserveResult = { ok: true; codeId: string } | { ok: false; problem: BetaCodeProblem | "unknown" };

/**
 * Atomically claims one use of a code: a single conditional UPDATE, so concurrent sign-ups can never push
 * `uses` past `max_uses`, and revoked/expired codes are never claimed. Pair with `releaseBetaUse` if the
 * sign-up then fails, or `recordBetaRedemption` once it succeeds.
 */
export async function reserveBetaUse(db: Db, rawCode: unknown, now: Date): Promise<ReserveResult> {
  const code = normalizeBetaCode(rawCode);
  if (!code) return { ok: false, problem: "unknown" };
  const [claimed] = await db
    .update(betaCodes)
    .set({ uses: sql`${betaCodes.uses} + 1` })
    .where(
      and(
        eq(betaCodes.code, code),
        isNull(betaCodes.revokedAt),
        // Typed operator, not raw sql: a bare Date in a sql template has no column type and postgres-js throws on it.
        or(isNull(betaCodes.expiresAt), gt(betaCodes.expiresAt, now)),
        sql`(${betaCodes.maxUses} is null or ${betaCodes.uses} < ${betaCodes.maxUses})`,
      ),
    )
    .returning({ id: betaCodes.id });
  if (claimed) return { ok: true, codeId: claimed.id };
  const [row] = await db.select().from(betaCodes).where(eq(betaCodes.code, code)).limit(1);
  if (!row) return { ok: false, problem: "unknown" };
  return { ok: false, problem: betaCodeProblem(row, now) ?? "exhausted" };
}

/** Gives back a use claimed by `reserveBetaUse` (the sign-up failed). */
export async function releaseBetaUse(db: Db, codeId: string): Promise<void> {
  await db.update(betaCodes).set({ uses: sql`greatest(${betaCodes.uses} - 1, 0)` }).where(eq(betaCodes.id, codeId));
}

/** Records who used a code. One redemption per user. */
export async function recordBetaRedemption(db: Db, codeId: string, userId: string): Promise<void> {
  await db.insert(betaRedemptions).values({ codeId, userId }).onConflictDoNothing();
}

export interface BetaCodeRow extends BetaCode {
  status: "active" | BetaCodeProblem;
}

export async function listBetaCodes(db: Db, now: Date): Promise<BetaCodeRow[]> {
  const rows = await db.select().from(betaCodes).orderBy(desc(betaCodes.createdAt), desc(betaCodes.id));
  return rows.map((r) => ({ ...r, status: betaCodeProblem(r, now) ?? "active" }));
}

export async function revokeBetaCode(db: Db, id: string, now: Date): Promise<boolean> {
  const res = await db
    .update(betaCodes)
    .set({ revokedAt: now })
    .where(and(eq(betaCodes.id, id), isNull(betaCodes.revokedAt)))
    .returning({ id: betaCodes.id });
  return res.length > 0;
}

/** Adds an email to the waitlist; repeat submissions are ignored (returns false). */
export async function addToWaitlist(db: Db, email: string, note: string | null): Promise<boolean> {
  const res = await db
    .insert(betaWaitlist)
    .values({ email: email.trim().toLowerCase(), note: note?.trim() || null })
    .onConflictDoNothing({ target: betaWaitlist.email })
    .returning({ id: betaWaitlist.id });
  return res.length > 0;
}

export interface WaitlistRow extends WaitlistEntry {
  invitedCode: string | null;
}

/** Newest first. */
export async function listWaitlist(db: Db): Promise<WaitlistRow[]> {
  const rows = await db
    .select({ w: betaWaitlist, code: betaCodes.code })
    .from(betaWaitlist)
    .leftJoin(betaCodes, eq(betaCodes.id, betaWaitlist.invitedCodeId))
    .orderBy(desc(betaWaitlist.createdAt), desc(betaWaitlist.id));
  return rows.map((r) => ({ ...r.w, invitedCode: r.code }));
}

/** Creates (once) a 1-use code for a waitlist entry and links it. Returns the code, or null if the entry is gone. */
export async function issueWaitlistCode(db: Db, waitlistId: string, createdBy: string | null, expiresAt: Date | null = null): Promise<BetaCode | null> {
  const [entry] = await db.select().from(betaWaitlist).where(eq(betaWaitlist.id, waitlistId)).limit(1);
  if (!entry) return null;
  if (entry.invitedCodeId) {
    const [existing] = await db.select().from(betaCodes).where(eq(betaCodes.id, entry.invitedCodeId)).limit(1);
    if (existing) return existing;
  }
  const code = await createBetaCode(db, { label: `Waitlist: ${entry.email}`, maxUses: 1, expiresAt, createdBy });
  await db.update(betaWaitlist).set({ invitedCodeId: code.id }).where(eq(betaWaitlist.id, waitlistId));
  return code;
}
