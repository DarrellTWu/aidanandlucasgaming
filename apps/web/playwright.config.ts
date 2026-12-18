import path from "node:path";
import os from "node:os";
import { defineConfig, devices } from "@playwright/test";

// With E2E_BASE_URL set, tests run against that (already running) site and no server is started.
// Otherwise the app is built and started on a fixed port against a fresh temp PGlite directory.
const external = process.env.E2E_BASE_URL;
const PORT = Number(process.env.E2E_PORT ?? 3210);
const baseURL = external ?? `http://localhost:${PORT}`;
const dataDir = path.join(os.tmpdir(), `alg-e2e-pglite-${PORT}`);

export const CRON_SECRET = process.env.E2E_CRON_SECRET ?? "e2e-cron-secret";

export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  outputDir: "test-results",
  use: {
    baseURL,
    trace: "retain-on-failure",
    launchOptions: process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {},
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: external
    ? undefined
    : {
        // Wipe the DB dir inside the server command: this config is also loaded by test workers while the server runs.
        command: `node -e "require('node:fs').rmSync(process.argv[1],{recursive:true,force:true})" "${dataDir}" && pnpm build && pnpm start`,
        url: baseURL,
        timeout: 300_000,
        reuseExistingServer: false,
        stdout: process.env.E2E_SERVER_LOGS ? "pipe" : "ignore",
        stderr: "pipe",
        env: {
          PORT: String(PORT),
          DATABASE_URL: `pglite:${dataDir}`,
          BETTER_AUTH_SECRET: "e2e-secret-e2e-secret-e2e-secret-0123456789",
          BETTER_AUTH_URL: baseURL,
          ODDS_SEED: "e2e",
          CRON_SECRET,
        },
      },
});
