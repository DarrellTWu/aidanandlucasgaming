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

function create() {
  return betterAuth({
    secret: resolveSecret(),
    baseURL: process.env.BETTER_AUTH_URL,
    database: drizzleAdapter(getDb(), {
      provider: "pg",
      schema: {
        user: schema.user,
        session: schema.session,
        account: schema.account,
        verification: schema.verification,
      },
    }),
    emailAndPassword: { enabled: true, requireEmailVerification: false, minPasswordLength: 8 },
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
