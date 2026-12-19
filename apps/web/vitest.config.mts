import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { environment: "node", include: ["src/**/*.test.ts"], exclude: ["e2e/**", "node_modules/**"], testTimeout: 60_000, hookTimeout: 60_000, setupFiles: ["@alg/db/testing-setup"] },
});
