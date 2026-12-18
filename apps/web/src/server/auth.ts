import "server-only";
import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { schema } from "@alg/db";
import { DISPLAY_NAME_HELP, DISPLAY_NAME_RE } from "@/lib/validation";
import { getDb } from "./db";

const DEV_SECRET = "dev-only-insecure-secret-change-me-0123456789";

function resolveSecret(): string {
  const s = process.env.BETTER_AUTH_SECRET;
  if (s) return s;
  if (process.env.NODE_ENV === "production") {
    throw new Error("BETTER_AUTH_SECRET must be set in production.");
  }
  console.warn("[auth] BETTER_AUTH_SECRET is not set; using an insecure dev-only secret.");
  return DEV_SECRET;
}

function resolveBaseUrl(): string | undefined {
  const url = process.env.BETTER_AUTH_URL;
  if (url) return url;
  // Vercel preview deploys each get their own URL; derive it from Vercel's system env vars so
  // previews (staging) work without a fixed BETTER_AUTH_URL. Production must still set it.
  if (process.env.VERCEL_ENV === "preview") {
    const host = process.env.VERCEL_BRANCH_URL ?? process.env.VERCEL_URL;
    if (host) return `https://${host}`;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("BETTER_AUTH_URL must be set in production (it also defines the trusted origin).");
  }
  return undefined;
}

/** The configured origin, plus (on Vercel previews) the per-deployment URL alongside the branch URL. */
function trustedOrigins(baseURL: string): string[] {
  const origins = new Set([new URL(baseURL).origin]);
  if (process.env.VERCEL_ENV === "preview" && process.env.VERCEL_URL) origins.add(`https://${process.env.VERCEL_URL}`);
  return [...origins];
}

function create() {
  const baseURL = resolveBaseUrl();
  const isProd = process.env.NODE_ENV === "production";
  return betterAuth({
    secret: resolveSecret(),
    baseURL,
    // CSRF/origin checks: only the configured site origin may call the auth API from a browser.
    trustedOrigins: baseURL ? trustedOrigins(baseURL) : undefined,
    advanced: {
      useSecureCookies: isProd,
      defaultCookieAttributes: { httpOnly: true, sameSite: "lax", secure: isProd },
    },
    // Better Auth's own limiter (per-process memory by default); our edge limiter in the route
    // handler adds an IP bucket in front. Tight caps on credential endpoints.
    rateLimit: {
      enabled: true,
      window: 60,
      max: 60,
      customRules: {
        "/sign-in/email": { window: 60, max: 5 },
        "/sign-up/email": { window: 3600, max: 5 },
      },
    },
    database: drizzleAdapter(getDb(), {
      provider: "pg",
      schema: {
        user: schema.user,
        session: schema.session,
        account: schema.account,
        verification: schema.verification,
      },
    }),
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: false,
      minPasswordLength: 8,
      maxPasswordLength: 128,
    },
    user: {
      additionalFields: {
        displayName: { type: "string", required: true },
        ageAttestedAt: { type: "date", required: false },
        // Written server-side only (recordInviteSignup); never accepted from sign-up input.
        referredByUserId: { type: "string", required: false, input: false },
        signupInviteCode: { type: "string", required: false, input: false },
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            const u = user as { displayName?: unknown; ageAttestedAt?: unknown };
            if (typeof u.displayName !== "string" || !DISPLAY_NAME_RE.test(u.displayName)) {
              throw new APIError("BAD_REQUEST", { message: `Display name: ${DISPLAY_NAME_HELP}` });
            }
            if (!u.ageAttestedAt) {
              throw new APIError("BAD_REQUEST", { message: "You must confirm you are 18 or older." });
            }
            return { data: user };
          },
        },
      },
    },
    plugins: [nextCookies()],
  });
}

type Auth = ReturnType<typeof create>;
const g = globalThis as unknown as { __algAuth?: Auth };

export function getAuth(): Auth {
  return (g.__algAuth ??= create());
}
