import "server-only";
import { betaGateConfig, isAdminEmail, type BetaGateConfig } from "@alg/core";
import type { Db } from "@alg/db";
import { claimBetaAccess as claim } from "./beta-access";
import { POLICIES, limitByIp } from "./rate-limit";

/** Read per call so tests and deploys that change env take effect without a restart of module state. */
export const getBetaConfig = (): BetaGateConfig => betaGateConfig(process.env);

export { abortBetaAccess, finishBetaAccess, type BetaAccess } from "./beta-access";

/** Claims beta access for a sign-up (see beta-access.ts); per-IP code attempts are rate limited. */
export const claimBetaAccess = (db: Db, input: { betaCode?: string | null; invite?: string | null; email?: string | null }) =>
  claim(db, getBetaConfig(), input, { attemptAllowed: () => limitByIp(POLICIES.betaCode) });

export const isBetaAdmin = (email: string | null | undefined) => isAdminEmail(getBetaConfig(), email);

/** The signed-in viewer's email if they are a beta admin (ADMIN_EMAILS), else null. Works with the gate on or off. */
export async function getBetaAdminEmail(): Promise<string | null> {
  const { headers } = await import("next/headers");
  const { getAuth } = await import("./auth");
  const { getReadyDb } = await import("./db");
  await getReadyDb();
  const session = await getAuth().api.getSession({ headers: await headers() });
  const email = session?.user?.email ?? null;
  return isBetaAdmin(email) ? email : null;
}
