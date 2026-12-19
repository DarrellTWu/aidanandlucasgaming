// Private beta gate: pure rules (no I/O). Persistence lives in @alg/db (repo/beta.ts); wiring in apps/web.
// Knobs are registered in docs/game-design/tuning.md.

/** Beta codes are 8 characters from the same lookalike-free alphabet as group invite codes (uppercase here). */
export const BETA_CODE_LENGTH = 8;
export const BETA_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
/** Per-IP rate limit on beta code checks at sign-up (token bucket). */
export const BETA_CODE_ATTEMPT_BURST = 8;
export const BETA_CODE_ATTEMPT_WINDOW_S = 600;
/** Per-IP rate limit on waitlist submissions. */
export const BETA_WAITLIST_BURST = 5;
export const BETA_WAITLIST_WINDOW_S = 3600;
export const BETA_WAITLIST_NOTE_MAX = 280;
export const BETA_LABEL_MAX = 80;
export const BETA_MAX_USES_CAP = 10_000;

export type BetaCodeProblem = "revoked" | "expired" | "exhausted";

export interface BetaCodeState {
  maxUses: number | null;
  uses: number;
  expiresAt: Date | null;
  revokedAt: Date | null;
}

/** Why a code cannot be redeemed right now (null = usable). Revoked wins over expired wins over exhausted. */
export function betaCodeProblem(c: BetaCodeState, now: Date): BetaCodeProblem | null {
  if (c.revokedAt) return "revoked";
  if (c.expiresAt && c.expiresAt.getTime() <= now.getTime()) return "expired";
  if (c.maxUses !== null && c.uses >= c.maxUses) return "exhausted";
  return null;
}

export const BETA_PROBLEM_MESSAGE: Record<BetaCodeProblem | "unknown" | "missing", string> = {
  revoked: "That invite code has been revoked. Ask for a new one.",
  expired: "That invite code has expired. Ask for a new one.",
  exhausted: "That invite code has already been used up. Ask for a new one.",
  unknown: "That invite code isn't valid. Check it and try again.",
  missing: "Enter your invite code, or use a friend's group invite link.",
};

/** Canonical form: uppercase, with spaces, hyphens and underscores removed ("beta-dev1" -> "BETADEV1"). Null if malformed. */
export function normalizeBetaCode(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const s = raw.toUpperCase().replace(/[\s\-_]/g, "");
  return /^[A-Z0-9]{4,32}$/.test(s) ? s : null;
}

/** Display form, grouped in fours: "ABCD-EFGH". */
export function formatBetaCode(code: string): string {
  return code.replace(/(.{4})(?=.)/g, "$1-");
}

/** Parses an ADMIN_EMAILS-style comma/semicolon/space separated list into lowercase emails. */
export function parseEmailList(raw: string | undefined | null): string[] {
  return (raw ?? "")
    .split(/[,;\s]+/)
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

/** Parses an ADMIN_USER_IDS-style comma/semicolon/space separated list of user IDs (case-sensitive). */
export function parseIdList(raw: string | undefined | null): string[] {
  return (raw ?? "")
    .split(/[,;\s]+/)
    .map((e) => e.trim())
    .filter(Boolean);
}

export interface BetaGateConfig {
  enabled: boolean;
  allowGroupInvites: boolean;
  /** ADMIN_USER_IDS: the only accounts that may open /admin/beta (audit S-02: emails are unverified, so never by email). */
  adminUserIds: string[];
  /** ADMIN_EMAILS: addresses that may use BETA_BOOTSTRAP_CODE to create an account while the gate is on. Grants no admin rights. */
  adminEmails: string[];
  /** BETA_BOOTSTRAP_CODE: a secret code that lets an ADMIN_EMAILS address create its account while the gate is on. */
  bootstrapCode: string | null;
}

/** BETA_GATE default off; BETA_ALLOW_GROUP_INVITES default on. */
export function betaGateConfig(env: Record<string, string | undefined>): BetaGateConfig {
  const on = (v: string | undefined) => ["on", "1", "true", "yes"].includes((v ?? "").trim().toLowerCase());
  const off = (v: string | undefined) => ["off", "0", "false", "no"].includes((v ?? "").trim().toLowerCase());
  return {
    enabled: on(env.BETA_GATE),
    allowGroupInvites: !off(env.BETA_ALLOW_GROUP_INVITES),
    adminUserIds: parseIdList(env.ADMIN_USER_IDS),
    adminEmails: parseEmailList(env.ADMIN_EMAILS),
    bootstrapCode: env.BETA_BOOTSTRAP_CODE?.trim() || null,
  };
}

/**
 * Owner bootstrap: true only when the gate has a bootstrap code configured, the entered code matches it, and the
 * email is an admin. An admin email alone is not enough: there is no email verification yet, so anyone could
 * type the owner's address.
 */
export function isBootstrapSignup(cfg: BetaGateConfig, email: string | null | undefined, code: string | null | undefined): boolean {
  const want = cfg.bootstrapCode;
  const got = code?.trim() ?? "";
  if (!want || got.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ got.charCodeAt(i);
  return diff === 0 && isAdminEmail(cfg, email);
}

/** Beta admin check: the signed-in user's ID must be in ADMIN_USER_IDS. */
export function isAdminUser(cfg: BetaGateConfig, userId: string | null | undefined): boolean {
  return !!userId && cfg.adminUserIds.includes(userId);
}

/** ADMIN_EMAILS membership. Only for the owner-bootstrap sign-up; never an authorization check. */
export function isAdminEmail(cfg: BetaGateConfig, email: string | null | undefined): boolean {
  return !!email && cfg.adminEmails.includes(email.trim().toLowerCase());
}
