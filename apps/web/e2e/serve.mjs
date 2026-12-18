// Starts the e2e server: fresh temp PGlite dir, dev seed, `next build` (unless E2E_REUSE_BUILD=1 and a
// build exists), then `next start` on E2E_PORT. Playwright's webServer runs this and waits for the port.
import { spawn, spawnSync } from "node:child_process";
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
  ODDS_SEED: "e2e",
  CRON_SECRET: "",
};
delete env.NODE_ENV;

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
