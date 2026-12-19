// Which Better Auth endpoints the public HTTP route `/api/auth/*` serves. The app itself calls Better Auth
// in-process from server actions (sign-up, sign-in, sign-out) and server components (session), so almost nothing
// needs to be reachable over HTTP. Everything not listed here returns 404, including `update-user`,
// `change-email`, `change-password` and `delete-user` (audit S-03): profile changes go through app actions only.
// Raw `sign-up/*` is refused: account creation must go through `signUpAction`, which checks case-insensitive
// name uniqueness, the 18+ box, the beta gate, invites and referrals.

const ALLOWED: Record<"GET" | "POST", readonly string[]> = {
  GET: ["/get-session"],
  POST: ["/sign-in/email", "/sign-out"],
};

export type AuthRouteDecision = { ok: true } | { ok: false; status: 403 | 404; message: string };

/** `pathname` is the full request path, e.g. `/api/auth/update-user`. */
export function authRouteDecision(method: "GET" | "POST", pathname: string): AuthRouteDecision {
  const sub = pathname.replace(/^\/api\/auth/, "").replace(/\/+$/, "") || "/";
  if (sub.startsWith("/sign-up/")) return { ok: false, status: 403, message: "Create an account at /sign-up." };
  if (ALLOWED[method].includes(sub)) return { ok: true };
  return { ok: false, status: 404, message: "Not found" };
}
