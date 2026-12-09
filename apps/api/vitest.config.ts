import { DATABASE_TEST_TIMEOUT_MS } from "@skillprove/config/vitest-database";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Database-backed route tests share one test database. The local PGlite server used without
    // Docker serves a single connection, so files run one after another to stay reliable there.
    fileParallelism: false,
    // The *.db.test.ts files need it; it does not slow the unit tests here, which finish far sooner.
    testTimeout: DATABASE_TEST_TIMEOUT_MS,
  },
});
