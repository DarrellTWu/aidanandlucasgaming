import fs from "node:fs";
import { defineConfig } from "@playwright/test";

// Two modes:
// - Local / CI (default): e2e/serve.mjs builds the app, seeds a fresh temp PGlite and starts it on E2E_PORT;
//   the full suite plus the smoke specs not already covered by it run against that.
// - E2E_BASE_URL set (e.g. a Vercel preview or staging): no server is started and only e2e/smoke.spec.ts runs.
//   The smoke suite signs up fresh e2e_* players, so it is safe against a shared database.
const external = process.env.E2E_BASE_URL;
const port = process.env.E2E_PORT ?? "3100";
const baseURL = external ?? `http://localhost:${port}`;

// E2E_BETA_GATE=1: server started with BETA_GATE=on, runs only the gate spec. Otherwise the gate stays off and that spec is skipped.
const betaGate = process.env.E2E_BETA_GATE === "1";

export const CRON_SECRET = process.env.E2E_CRON_SECRET ?? "e2e-cron-secret";

// Use the pre-installed Chromium when present (cloud sandboxes); CI uses `playwright install`.
const preinstalled = process.env.E2E_CHROMIUM_PATH ?? process.env.PW_CHROMIUM_PATH ?? "/opt/pw-browsers/chromium";
const executablePath = fs.existsSync(preinstalled) ? preinstalled : undefined;

export default defineConfig({
  testDir: "./e2e",
  testMatch: external ? "smoke.spec.ts" : betaGate ? "beta-gate.spec.ts" : "**/*.spec.ts",
  testIgnore: betaGate ? undefined : "beta-gate.spec.ts",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: process.env.CI ? [["github"], ["list"], ["html", { open: "never" }]] : "list",
  outputDir: "test-results",
  use: {
    baseURL,
    trace: process.env.CI ? "retain-on-failure" : "off",
    launchOptions: { executablePath },
    // In CI, run full Chromium in new headless mode rather than the stripped headless shell, which reports
    // notification permission as denied and so breaks the push opt-in spec. Locally the pre-installed binary is full Chromium.
    ...(executablePath ? {} : { channel: "chromium" }),
  },
  webServer: external
    ? undefined
    : {
        command: "node e2e/serve.mjs",
        url: `http://localhost:${port}/sign-in`,
        timeout: 600_000,
        reuseExistingServer: false,
        stdout: "pipe",
        env: { E2E_CRON_SECRET: CRON_SECRET, E2E_BETA_GATE: betaGate ? "1" : "" },
      },
});
