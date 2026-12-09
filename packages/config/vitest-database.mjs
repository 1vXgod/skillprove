/**
 * Default test timeout for database-backed tests (the database package and the API's *.db.test.ts).
 * Locally these run against the embedded Postgres from `prisma dev`, which serves one connection
 * and slows down a lot when the machine is busy (dev servers, Metro, a build). Whole demo seeds and
 * route tests making dozens of calls then pass Vitest's 5-second default only some of the time.
 * 20 seconds still catches a test that hangs.
 */
export const DATABASE_TEST_TIMEOUT_MS = 20_000;
