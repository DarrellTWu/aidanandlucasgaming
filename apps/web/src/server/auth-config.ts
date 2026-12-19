// Better Auth configuration, kept free of `server-only` and env reads so tests can build it against a PGlite db.
// The app gets its instance from `getAuth()` in ./auth.ts.
import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { schema, type Db } from "@alg/db";
import { and, ne, sql } from "drizzle-orm";
import { DISPLAY_NAME_HELP, DISPLAY_NAME_RE } from "../lib/validation";

export interface AuthOptions {
  secret: string;
  baseURL?: string;
  /** Origins allowed to call the auth API from a browser; defaults to the baseURL's origin. */
  trustedOrigins?: string[];
  isProd: boolean;
}

const NAME_TAKEN = "That display name is taken. Please pick another.";

/** Display-name rules, the same for sign-up and any later change: the ASCII regex and case-insensitive uniqueness. */
async function assertDisplayNameOk(db: Db, name: unknown, exceptUserId?: string): Promise<string> {
  if (typeof name !== "string" || !DISPLAY_NAME_RE.test(name)) {
    throw new APIError("BAD_REQUEST", { message: `Display name: ${DISPLAY_NAME_HELP}` });
  }
  const sameName = sql`lower(${schema.user.displayName}) = ${name.toLowerCase()}`;
  const taken = await db
    .select({ id: schema.user.id })
    .from(schema.user)
    .where(exceptUserId ? and(sameName, ne(schema.user.id, exceptUserId)) : sameName)
    .limit(1);
  if (taken.length > 0) throw new APIError("BAD_REQUEST", { message: NAME_TAKEN });
  return name;
}

/** Endpoint context passed to database hooks (null for calls made outside an auth endpoint). */
type HookContext = { body?: unknown; context?: { session?: { user?: { id?: string } } | null } } | null | undefined;

export function buildAuth(db: Db, opts: AuthOptions) {
  const { baseURL, isProd } = opts;
  return betterAuth({
    secret: opts.secret,
    baseURL,
    // CSRF/origin checks: only the configured site origin may call the auth API from a browser.
    trustedOrigins: opts.trustedOrigins ?? (baseURL ? [new URL(baseURL).origin] : undefined),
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
    database: drizzleAdapter(db, {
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
        // Accepted as input (sign-up needs it); the database hooks below validate it on create AND update.
        displayName: { type: "string", required: true },
        // Stamped server-side by the create hook when the sign-up body carries `ageAttested: true`; never input,
        // so `update-user` cannot clear or back-date it (audit S-03).
        ageAttestedAt: { type: "date", required: false, input: false },
        // Written server-side only (recordInviteSignup); never accepted from sign-up input.
        referredByUserId: { type: "string", required: false, input: false },
        signupInviteCode: { type: "string", required: false, input: false },
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user, ctx) => {
            const u = user as { displayName?: unknown };
            const displayName = await assertDisplayNameOk(db, u.displayName);
            const body = (ctx as HookContext)?.body as { ageAttested?: unknown } | undefined;
            if (body?.ageAttested !== true) {
              throw new APIError("BAD_REQUEST", { message: "You must confirm you are 18 or older." });
            }
            return { data: { ...user, displayName, ageAttestedAt: new Date() } };
          },
        },
        update: {
          // Any path that updates the user (e.g. POST /update-user, if it were reachable) gets the sign-up rules.
          before: async (data, ctx) => {
            const d = data as { displayName?: unknown; ageAttestedAt?: unknown };
            if ("ageAttestedAt" in d && !(d.ageAttestedAt instanceof Date)) {
              throw new APIError("BAD_REQUEST", { message: "The age confirmation cannot be removed." });
            }
            if ("displayName" in d) {
              const self = (ctx as HookContext)?.context?.session?.user?.id;
              await assertDisplayNameOk(db, d.displayName, self);
            }
            return { data };
          },
        },
      },
    },
    plugins: [nextCookies()],
  });
}

export type Auth = ReturnType<typeof buildAuth>;
