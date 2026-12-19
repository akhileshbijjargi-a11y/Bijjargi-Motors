import { defineConfig } from "vitest/config";

// Tests run against a dedicated database (`dealership_test`) on the same
// embedded Postgres used for development, so the dev data is never touched.
// tests/globalSetup.ts drops, recreates, migrates and seeds it on every run.
export const TEST_DATABASE_URL = "postgresql://postgres:postgres@localhost:55432/dealership_test?schema=public";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    globalSetup: ["tests/globalSetup.ts"],
    env: {
      DATABASE_URL: TEST_DATABASE_URL,
      JWT_SECRET: "test-secret",
      ALLOW_NEGATIVE_INVENTORY: "false",
      // Tests log in many times; the limiter itself is covered in loginRateLimit.test.ts.
      LOGIN_RATE_LIMIT: "1000",
    },
    // Integration tests share one database, so files must not run concurrently.
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 120_000,
  },
});
