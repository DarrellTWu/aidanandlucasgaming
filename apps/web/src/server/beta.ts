import "server-only";
import { betaGateConfig, isAdminUser, type BetaGateConfig } from "@alg/core";
import type { Db } from "@alg/db";
import { claimBetaAccess as claim } from "./beta-access";
import { POLICIES, limitByIp } from "./rate-limit";

/** Read per call so tests and deploys that change env take effect without a restart of module state. */
export const getBetaConfig = (): BetaGateConfig => betaGateConfig(process.env);

export { abortBetaAccess, finishBetaAccess, type BetaAccess } from "./beta-access";

/** Claims beta access for a sign-up (see beta-access.ts); per-IP code attempts are rate limited. */
export const claimBetaAccess = (db: Db, input: { betaCode?: string | null; invite?: string | null; email?: string | null }) =>
  claim(db, getBetaConfig(), input, { attemptAllowed: () => limitByIp(POLICIES.betaCode) });

export const isBetaAdmin = (userId: string | null | undefined) => isAdminUser(getBetaConfig(), userId);

/**
 * The signed-in viewer if they are a beta admin, else null. Works with the gate on or off.
 * Admin is by user ID (ADMIN_USER_IDS), never by email: emails are not verified, so anyone could register an
 * ADMIN_EMAILS address the owner has not claimed yet (audit S-02).
 */
export async function getBetaAdmin(): Promise<{ userId: string; email: string } | null> {
  const { headers } = await import("next/headers");
  const { getAuth } = await import("./auth");
  const { getReadyDb } = await import("./db");
  await getReadyDb();
  const session = await getAuth().api.getSession({ headers: await headers() });
  const user = session?.user;
  return user && isBetaAdmin(user.id) ? { userId: user.id, email: user.email } : null;
}
