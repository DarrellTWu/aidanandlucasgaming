import { defineConfig } from "vitest/config";

export default defineConfig({
  // testing-setup closes (and on real Postgres drops) each test's database from createTestDb.
  test: { environment: "node", include: ["src/**/*.test.ts"], setupFiles: ["./src/testing-setup.ts"] },
});
