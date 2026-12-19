// Starts the e2e server: fresh temp PGlite dir, dev seed, `next build` (unless E2E_REUSE_BUILD=1 and a
// build exists), then `next start` on E2E_PORT. Playwright's webServer runs this and waits for the port.
import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const webDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const port = process.env.E2E_PORT ?? "3100";
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "alg-e2e-"));
const env = {
  ...process.env,
  DATABASE_URL: `pglite:${path.join(dataDir, "pglite")}`,
  BETTER_AUTH_SECRET: "e2e-secret-e2e-secret-e2e-secret-0123456789",
  BETTER_AUTH_URL: `http://localhost:${port}`,
  // `next start` runs as production, which refuses a short or public seed: use a fresh random one per run.
  ODDS_SEED: crypto.randomBytes(32).toString("hex"),
  CRON_SECRET: process.env.E2E_CRON_SECRET ?? "e2e-cron-secret",
  // Throwaway VAPID pair for tests only (never used to deliver anything real).
  VAPID_PUBLIC_KEY: "BBz4KzC5NdVCcDzTKOroe4xtCHJ-1BvLx0X0RoRcnT9FntWww5p7ne_1CIN1oUC2-bj63Km7IpgD2iKmPrmuf6o",
  VAPID_PRIVATE_KEY: "PA7CSdCutmghuI4OMKyihxWCr1A4oinXmig6mK0wWwI",
  VAPID_SUBJECT: "mailto:e2e@example.com",
};
// E2E_BETA_GATE=1 runs the invite-only gate spec: gate on, SharpShooter22 (a seeded demo player) is the admin.
if (process.env.E2E_BETA_GATE === "1") {
  env.BETA_GATE = "on";
  env.ADMIN_USER_IDS = "demo_sharpshooter22";
}
delete env.NODE_ENV;
// Run the seed and the server on a clock shifted to noon New York time (see fixed-clock.cjs). The shift is
// computed once here so both processes agree. E2E_REAL_CLOCK=1 opts out.
if (process.env.E2E_REAL_CLOCK !== "1") {
  const preload = path.join(webDir, "e2e", "fixed-clock.cjs");
  env.NODE_OPTIONS = `${env.NODE_OPTIONS ?? ""} --require ${JSON.stringify(preload)}`.trim();
  const shiftProbe = spawnSync(process.execPath, ["--require", preload, "-e", "process.stdout.write(process.env.E2E_CLOCK_SHIFT_MS)"], { env: { ...process.env, E2E_CLOCK_SHIFT_MS: "" } });
  env.E2E_CLOCK_SHIFT_MS = shiftProbe.stdout.toString() || "0";
}

function run(cmd, args) {
  const r = spawnSync(cmd, args, { cwd: webDir, env, stdio: "inherit" });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

const reuse = process.env.E2E_REUSE_BUILD === "1" && fs.existsSync(path.join(webDir, ".next", "BUILD_ID"));
if (!reuse) run("pnpm", ["exec", "next", "build"]);
run("pnpm", ["exec", "tsx", "scripts/seed.ts"]);

const child = spawn("pnpm", ["exec", "next", "start", "-p", port], { cwd: webDir, env, stdio: "inherit" });
const stop = () => {
  child.kill("SIGTERM");
  fs.rmSync(dataDir, { recursive: true, force: true });
};
process.on("SIGTERM", () => { stop(); process.exit(0); });
process.on("SIGINT", () => { stop(); process.exit(0); });
child.on("exit", (c) => { fs.rmSync(dataDir, { recursive: true, force: true }); process.exit(c ?? 0); });
