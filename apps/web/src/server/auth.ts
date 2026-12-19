import "server-only";
import { buildAuth, type Auth } from "./auth-config";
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

function create(): Auth {
  const baseURL = resolveBaseUrl();
  return buildAuth(getDb(), {
    secret: resolveSecret(),
    baseURL,
    trustedOrigins: baseURL ? trustedOrigins(baseURL) : undefined,
    isProd: process.env.NODE_ENV === "production",
  });
}

const g = globalThis as unknown as { __algAuth?: Auth };

export function getAuth(): Auth {
  return (g.__algAuth ??= create());
}
