import fs from "node:fs";
import { defineConfig } from "@playwright/test";

const port = process.env.E2E_PORT ?? "3100";
// Use the pre-installed Chromium when present (cloud sandboxes); CI uses `playwright install`.
const preinstalled = process.env.E2E_CHROMIUM_PATH ?? "/opt/pw-browsers/chromium";
const executablePath = fs.existsSync(preinstalled) ? preinstalled : undefined;

export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.spec.ts",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: {
    baseURL: `http://localhost:${port}`,
    trace: "off",
    launchOptions: { executablePath },
    // In CI, run full Chromium in new headless mode rather than the stripped headless shell, which reports
    // notification permission as denied and so breaks the push opt-in spec. Locally the pre-installed binary is full Chromium.
    ...(executablePath ? {} : { channel: "chromium" }),
  },
  webServer: {
    command: "node e2e/serve.mjs",
    url: `http://localhost:${port}/sign-in`,
    timeout: 600_000,
    reuseExistingServer: false,
    stdout: "pipe",
  },
});
