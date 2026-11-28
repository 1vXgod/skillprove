import { existsSync } from "node:fs";
import { createPrismaClient } from "../src/index";
import { listPendingVerificationRequests, reviewVerificationRequest } from "../src/repositories/company-verification";
import { parseProductionHosts } from "../src/seed/demo";

/*
 * The SkillProve team's manual verification tool until the admin tools exist (M15). Checklist:
 * docs/companies.md.
 *
 *   pnpm db:verify-company list
 *   pnpm db:verify-company decide <company-slug> VERIFIED
 *   pnpm db:verify-company decide <company-slug> REJECTED "What to fix, shown to the owners"
 *
 * Targets the configured development database (DIRECT_URL, else DATABASE_URL) only with
 * VERIFY_ALLOW_DEV_DATABASE=1. NODE_ENV=production and any host in PRODUCTION_DATABASE_HOSTS are
 * refused. Decisions are recorded as SYSTEM in the audit log. Only the host is printed, never the URL.
 */
if (existsSync(".env")) process.loadEnvFile(".env");

const [command, slug, decision, ...noteParts] = process.argv.slice(2);
const url = process.env.DIRECT_URL ?? process.env.DATABASE_URL;

if (process.env.VERIFY_ALLOW_DEV_DATABASE !== "1") throw new Error("Set VERIFY_ALLOW_DEV_DATABASE=1 to use the configured development database.");
if (!url) throw new Error("Set DIRECT_URL or DATABASE_URL.");
if (process.env.NODE_ENV === "production") throw new Error("Refused: NODE_ENV is production.");
const host = new URL(url).hostname;
if (parseProductionHosts(process.env.PRODUCTION_DATABASE_HOSTS).includes(host)) throw new Error(`Refused: ${host} is a production host.`);

const client = createPrismaClient(url);
try {
  console.log(`Database: ${host}`);
  if (command === "list") {
    const pending = await listPendingVerificationRequests(client);
    if (pending.length === 0) console.log("No pending verification requests.");
    for (const r of pending) {
      console.log(
        [
          `\n${r.companyName} (${r.companySlug}), requested ${r.createdAt.toISOString()}`,
          `  Legal name:          ${r.legalName}`,
          `  Registration (NUI):  ${r.registrationNumber}`,
          `  Website:             ${r.websiteUrl}`,
          `  Company email:       ${r.contactEmail}`,
        ].join("\n"),
      );
    }
  } else if (command === "decide" && slug && (decision === "VERIFIED" || decision === "REJECTED")) {
    const company = await client.company.findFirst({ where: { slug, deletedAt: null }, select: { id: true, name: true } });
    if (!company) throw new Error(`No company with the slug "${slug}".`);
    const note = noteParts.join(" ").trim() || null;
    if (note && note.length > 500) throw new Error("The note is longer than 500 characters.");
    await reviewVerificationRequest(client, { type: "SYSTEM" }, company.id, decision, note);
    console.log(`${company.name}: ${decision}.`);
  } else {
    console.log('Usage: list | decide <company-slug> VERIFIED|REJECTED ["note for the owners"]');
    process.exitCode = 1;
  }
} finally {
  await client.$disconnect();
}
