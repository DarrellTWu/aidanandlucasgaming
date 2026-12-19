import { createTestDb } from "@alg/db/testing";
import { schema, type Db } from "@alg/db";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { buildAuth, type Auth } from "./auth-config";
import { authRouteDecision } from "./auth-routes";

// Audit S-03: Better Auth's own endpoints must not be a way around the sign-up rules.
const ORIGIN = "http://localhost:3000";
let db: Db;
let auth: Auth;
let ip = 0;

const post = (path: string, body: unknown, cookie?: string) =>
  auth.handler(
    new Request(`${ORIGIN}/api/auth${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN, "x-forwarded-for": `10.0.0.${++ip}`, ...(cookie ? { cookie } : {}) },
      body: JSON.stringify(body),
    }),
  );

const cookieOf = (res: Response) => res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
const userRow = async (email: string) => (await db.select().from(schema.user).where(eq(schema.user.email, email)))[0]!;

async function signUp(displayName: string, extra: Record<string, unknown> = { ageAttested: true }) {
  const email = `${displayName.toLowerCase()}@x.test`;
  return post("/sign-up/email", { email, password: "password123", name: displayName, displayName, ...extra });
}

beforeEach(async () => {
  db = await createTestDb();
  auth = buildAuth(db, { secret: "test-secret-test-secret-test-secret-0123", baseURL: ORIGIN, isProd: false });
});

describe("sign-up (create hook)", () => {
  it("stamps ageAttestedAt server-side and keeps the name", async () => {
    const res = await signUp("Aidan");
    expect(res.status).toBe(200);
    const u = await userRow("aidan@x.test");
    expect(u.displayName).toBe("Aidan");
    expect(u.ageAttestedAt).toBeInstanceOf(Date);
  });

  it("works in-process, the way signUpAction calls it", async () => {
    const body = { email: "kai@x.test", password: "password123", name: "Kai", displayName: "Kai", ageAttested: true };
    await auth.api.signUpEmail({ body });
    expect((await userRow("kai@x.test")).ageAttestedAt).toBeInstanceOf(Date);
    const noAge = { email: "k2@x.test", password: "password123", name: "Kai2", displayName: "Kai2" };
    await expect(auth.api.signUpEmail({ body: noAge })).rejects.toThrow(/18 or older/);
  });

  it("refuses without the 18+ attestation, and a client-supplied ageAttestedAt", async () => {
    expect((await signUp("NoAge", {})).status).toBe(400);
    expect((await signUp("Backdated", { ageAttestedAt: "2000-01-01T00:00:00Z", ageAttested: true })).status).toBe(400);
    expect(await db.select().from(schema.user)).toHaveLength(0);
  });

  it("refuses names that break the rules, including case collisions", async () => {
    expect((await signUp("Aidan")).status).toBe(200);
    const collide = await post("/sign-up/email", { email: "other@x.test", password: "password123", name: "aIDAN", displayName: "aIDAN", ageAttested: true });
    expect(collide.status).toBe(400);
    expect(await collide.json()).toMatchObject({ message: "That display name is taken. Please pick another." });
    expect((await post("/sign-up/email", { email: "h@x.test", password: "password123", name: "x", displayName: "\u0430idan", ageAttested: true })).status).toBe(400);
    expect(await db.select().from(schema.user)).toHaveLength(1);
  });
});

describe("update-user (update hook + input rules)", () => {
  let cookie: string;
  beforeEach(async () => {
    await signUp("Aidan");
    const res = await signUp("Lucas");
    cookie = cookieOf(res);
    expect(cookie).toContain("session_token");
  });

  const invalidNames = [
    ["homoglyph + RTL override + markup", "\u0430idan\u202e <img src=x>"],
    ["over 300 characters", "W".repeat(319)],
    ["case collision with an existing player", "aidan"],
    ["too short", "ab"],
  ] as const;

  for (const [label, displayName] of invalidNames) {
    it(`cannot set a display name: ${label}`, async () => {
      const res = await post("/update-user", { displayName }, cookie);
      expect(res.status).toBe(400);
      expect((await userRow("lucas@x.test")).displayName).toBe("Lucas");
    });
  }

  it("cannot clear or back-date the 18+ attestation", async () => {
    const before = (await userRow("lucas@x.test")).ageAttestedAt;
    expect(before).toBeInstanceOf(Date);
    expect((await post("/update-user", { ageAttestedAt: "1990-01-01T00:00:00Z" }, cookie)).status).toBe(400);
    // A null is dropped by Better Auth for input:false fields; either way nothing changes.
    await post("/update-user", { ageAttestedAt: null, name: "Lucas" }, cookie);
    expect((await userRow("lucas@x.test")).ageAttestedAt).toEqual(before);
  });

  it("a valid rename still follows the rules (own name in another case is fine)", async () => {
    expect((await post("/update-user", { displayName: "LUCAS" }, cookie)).status).toBe(200);
    expect((await userRow("lucas@x.test")).displayName).toBe("LUCAS");
  });
});

describe("public /api/auth route allowlist", () => {
  it("serves only session, sign-in and sign-out", () => {
    expect(authRouteDecision("GET", "/api/auth/get-session")).toEqual({ ok: true });
    expect(authRouteDecision("POST", "/api/auth/sign-in/email")).toEqual({ ok: true });
    expect(authRouteDecision("POST", "/api/auth/sign-out")).toEqual({ ok: true });
  });

  it("closes update-user, other account endpoints and raw sign-up", () => {
    for (const p of ["/update-user", "/change-password", "/change-email", "/delete-user", "/list-sessions", "/update-user/"]) {
      expect(authRouteDecision("POST", `/api/auth${p}`)).toMatchObject({ ok: false, status: 404 });
    }
    expect(authRouteDecision("GET", "/api/auth/sign-out")).toMatchObject({ ok: false, status: 404 });
    expect(authRouteDecision("POST", "/api/auth/sign-up/email")).toMatchObject({ ok: false, status: 403 });
  });
});
