import { toNextJsHandler } from "better-auth/next-js";
import { getAuth } from "@/server/auth";
import { authRouteDecision } from "@/server/auth-routes";
import { dbReady } from "@/server/db";
import { POLICIES, getLimiter, ipFromHeaders } from "@/server/rate-limit";

export const dynamic = "force-dynamic";

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

async function handler(req: Request, which: "GET" | "POST") {
  const path = new URL(req.url).pathname;
  // Only the few endpoints the app needs are served; update-user, raw sign-up etc. are closed (see auth-routes.ts).
  const decision = authRouteDecision(which, path);
  if (!decision.ok) return json(decision.status, { message: decision.message });
  if (which === "POST") {
    // Direct hits on the auth API bypass the server actions, so throttle them here too (credential stuffing).
    const policy = /\/sign-in\//.test(path) ? POLICIES.signIn : POLICIES.authApi;
    const r = await getLimiter().consume(policy, `ip:${ipFromHeaders(req.headers)}`);
    if (!r.allowed) return json(429, { message: "Too many requests" }, { "retry-after": String(r.retryAfterSec) });
  }
  await dbReady();
  return toNextJsHandler(getAuth())[which](req);
}

export const GET = (req: Request) => handler(req, "GET");
export const POST = (req: Request) => handler(req, "POST");
