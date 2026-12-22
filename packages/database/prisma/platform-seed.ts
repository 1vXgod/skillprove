import { createPrismaClient } from "../src/index";
import { checkPlatformSeedTarget, describePlatformAssessments, seedPlatformAssessments } from "../src/seed/platform-assessments";
import { loadProtectedUrls } from "../src/test-database-guard";

/*
 * Platform-owned public assessments for production (docs/hosting.md). Reads only
 * PLATFORM_SEED_DATABASE_URL, and does not load any .env file into the environment, so it cannot
 * reach the development database by accident. Prints no URL and no host.
 *
 *   pnpm db:seed:platform --confirm-host=<host of PLATFORM_SEED_DATABASE_URL>
 *   pnpm db:seed:platform --dry-run        lists what it would insert, without connecting
 */

const args = process.argv.slice(2);
const flagValue = (name: string): string | undefined => {
  const index = args.findIndex((a) => a === name || a.startsWith(`${name}=`));
  if (index === -1) return undefined;
  const arg = args[index]!;
  return arg.includes("=") ? arg.slice(arg.indexOf("=") + 1) : args[index + 1];
};

if (args.includes("--dry-run")) {
  console.table(describePlatformAssessments().map(({ skills, ...rest }) => ({ ...rest, skills: Object.keys(skills).join(", ") })));
  console.log("Dry run: nothing was connected to or written.");
  process.exit(0);
}

const url = process.env.PLATFORM_SEED_DATABASE_URL;
// Checked before any connection, so a refused database is never contacted.
checkPlatformSeedTarget({ url, confirmHost: flagValue("--confirm-host"), protectedUrls: loadProtectedUrls() });

const client = createPrismaClient(url!);
try {
  console.log("Seeding platform assessments into the confirmed host.");
  const { created, existing } = await seedPlatformAssessments(client);
  console.log(`Done: ${created} assessments created, ${existing} already there.`);
} finally {
  await client.$disconnect();
}
