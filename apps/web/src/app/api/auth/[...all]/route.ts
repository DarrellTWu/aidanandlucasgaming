import { toNextJsHandler } from "better-auth/next-js";
import { getAuth } from "@/server/auth";
import { getBetaConfig } from "@/server/beta";
import { dbReady } from "@/server/db";
import { POLICIES, getLimiter, ipFromHeaders } from "@/server/rate-limit";

export const dynamic = "force-dynamic";

async function handler(req: Request, which: "GET" | "POST") {
  if (which === "POST") {
    // Direct hits on the auth API bypass the server actions, so throttle them here too (credential stuffing).
    const path = new URL(req.url).pathname;
    // With the private beta gate on, account creation only goes through the sign-up server action (which checks the
    // invite); the raw Better Auth endpoint would bypass it.
    if (/\/sign-up\//.test(path) && getBetaConfig().enabled) {
      return new Response(JSON.stringify({ message: "Sign-up is invite-only during the private beta." }), {
        status: 403,
        headers: { "content-type": "application/json" },
      });
    }
    const policy = /\/sign-up\//.test(path) ? POLICIES.signUp : /\/sign-in\//.test(path) ? POLICIES.signIn : POLICIES.authApi;
    const r = await getLimiter().consume(policy, `ip:${ipFromHeaders(req.headers)}`);
    if (!r.allowed) {
      return new Response(JSON.stringify({ message: "Too many requests" }), {
        status: 429,
        headers: { "content-type": "application/json", "retry-after": String(r.retryAfterSec) },
      });
    }
  }
  await dbReady();
  return toNextJsHandler(getAuth())[which](req);
}

export const GET = (req: Request) => handler(req, "GET");
export const POST = (req: Request) => handler(req, "POST");
