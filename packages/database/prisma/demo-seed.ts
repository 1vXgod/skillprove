import { existsSync } from "node:fs";
import { createPrismaClient } from "../src/index";
import { addDemoMember, assertDemoBranch, checkDemoDatabaseUrl, parseProductionHosts, seedDemoApplications, seedDemoData, seedDemoDiscovery, seedDemoJobs } from "../src/seed/demo";
import { loadProtectedUrls } from "../src/test-database-guard";

/*
 * Development-only demo data. Targets DEMO_DATABASE_URL, or, with DEMO_ALLOW_DEV_DATABASE=1, the
 * configured development database (DIRECT_URL, else DATABASE_URL). Production is always refused:
 * NODE_ENV=production or a host in PRODUCTION_DATABASE_HOSTS. Only the host is ever printed.
 * It also adds demo candidates (no sign-in) and their applications to the demo jobs.
 * With DEMO_MEMBER_EMAIL, that existing user also becomes an ADMIN of the demo company.
 * See docs/database.md.
 */
if (existsSync(".env")) process.loadEnvFile(".env");

const allowDevDatabase = process.env.DEMO_ALLOW_DEV_DATABASE === "1";
const url = process.env.DEMO_DATABASE_URL ?? (allowDevDatabase ? (process.env.DIRECT_URL ?? process.env.DATABASE_URL) : undefined);
if (!url) {
  throw new Error("Set DEMO_DATABASE_URL, or DEMO_ALLOW_DEV_DATABASE=1 to seed the configured development database.");
}

// Checked before any connection, so a refused database is never contacted.
const guard = checkDemoDatabaseUrl({
  url,
  protectedUrls: loadProtectedUrls(),
  allowedBranchId: process.env.DEMO_NEON_BRANCH_ID,
  nodeEnv: process.env.NODE_ENV,
  allowDevDatabase,
  productionHosts: parseProductionHosts(process.env.PRODUCTION_DATABASE_HOSTS),
});

const client = createPrismaClient(url);
try {
  if (guard.requiredBranchId) await assertDemoBranch(client, guard.requiredBranchId);
  console.log(`Seeding demo data into ${new URL(url).hostname}`);
  const { created, existing } = await seedDemoData(client);
  console.log(`Done: ${created} assessments created, ${existing} already there.`);
  const jobs = await seedDemoJobs(client);
  if (jobs.companyVerified) console.log("Marked the demo company VERIFIED (audit log: company.demo_verified, SYSTEM).");
  console.log(`Jobs: ${jobs.created} open jobs created, ${jobs.existing} already there.`);
  const applications = await seedDemoApplications(client);
  console.log(`Applications from demo candidates: ${applications.created} created, ${applications.existing} already there, ${applications.skipped} skipped (job no longer open).`);
  const discovery = await seedDemoDiscovery(client);
  console.log(discovery.created ? "Discovery: 5 candidates discoverable, verified scores from real attempts, 4 invitations (completed, pending, declined, expired), 2 saved." : "Discovery: already there.");
  const memberEmail = process.env.DEMO_MEMBER_EMAIL;
  if (memberEmail) {
    const membership = await addDemoMember(client, memberEmail);
    console.log(
      {
        added: "Added the user to the demo company as ADMIN.",
        rejoined: "The user had left the demo company; they are an active ADMIN again.",
        existing: "The user is already a member of the demo company (left unchanged).",
      }[membership],
    );
  }
} finally {
  await client.$disconnect();
}
