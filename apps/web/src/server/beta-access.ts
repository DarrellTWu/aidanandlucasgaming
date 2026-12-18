import { BETA_PROBLEM_MESSAGE, isBootstrapSignup, type BetaGateConfig } from "@alg/core";
import { getGroupByInviteCode, recordBetaRedemption, releaseBetaUse, reserveBetaUse, type Db } from "@alg/db";

export const BETA_TOO_MANY = "Too many invite code attempts. Please wait a few minutes and try again.";
export const BETA_REQUIRED_MESSAGE = "Private beta: you need an invite code or a friend's group invite link to sign up.";

export type BetaAccess = { ok: true; codeId: string | null } | { ok: false; error: string };

/**
 * Sign-up gate. Gate off: always ok, nothing touched (no rate-limit hit, no DB read). Gate on: a valid beta code
 * whose use is claimed atomically, or (when allowed) a valid group invite. The caller must `finishBetaAccess`
 * once the account exists or `abortBetaAccess` if creating it failed. A `?ref=` share link is not an input here
 * on purpose: it never grants access.
 */
export async function claimBetaAccess(
  db: Db,
  cfg: BetaGateConfig,
  input: { betaCode?: string | null; invite?: string | null; email?: string | null },
  opts: { now?: Date; attemptAllowed: () => Promise<boolean> },
): Promise<BetaAccess> {
  if (!cfg.enabled) return { ok: true, codeId: null };
  if (!(await opts.attemptAllowed())) return { ok: false, error: BETA_TOO_MANY };
  // Owner bootstrap: an ADMIN_EMAILS address entering the secret BETA_BOOTSTRAP_CODE (rate-limited like any code).
  if (isBootstrapSignup(cfg, input.email, input.betaCode)) return { ok: true, codeId: null };
  const now = opts.now ?? new Date();
  const code = input.betaCode?.trim();
  let problem: keyof typeof BETA_PROBLEM_MESSAGE = code ? "unknown" : "missing";
  if (code) {
    const r = await reserveBetaUse(db, code, now);
    if (r.ok) return { ok: true, codeId: r.codeId };
    problem = r.problem;
  }
  if (cfg.allowGroupInvites && input.invite && (await getGroupByInviteCode(db, input.invite))) return { ok: true, codeId: null };
  return { ok: false, error: code ? BETA_PROBLEM_MESSAGE[problem] : BETA_REQUIRED_MESSAGE };
}

export async function finishBetaAccess(db: Db, access: BetaAccess, userId: string): Promise<void> {
  if (access.ok && access.codeId) await recordBetaRedemption(db, access.codeId, userId);
}

export async function abortBetaAccess(db: Db, access: BetaAccess): Promise<void> {
  if (access.ok && access.codeId) await releaseBetaUse(db, access.codeId);
}
