import type { PrismaClient } from "../generated/prisma/client";
import { UnsafeTestDatabaseError } from "../test-database-guard";
import { CRITERION_TEXT, CRITERION_TITLES, DEMO_ASSESSMENTS, toRow, type DemoAssessment } from "./demo";

/*
 * Platform-owned public assessments for a production database (decided 2026-12-22): only the
 * assessments, owned by SkillProve itself (owner type PLATFORM, no company), published and fully
 * objective, so real candidates have something to take from the first day. Nothing else: no
 * company, users, candidates, applications, jobs or invitations. The questions are the six
 * development assessments' questions, under their own fixed IDs, so this never collides with the
 * demo seed on a database that has both. Never run by tests or CI against a real database.
 *
 * It runs only against PLATFORM_SEED_DATABASE_URL (never DATABASE_URL or DIRECT_URL, so it cannot
 * fall back to the development database from a repo env file), only when --confirm-host names that
 * database's host, and never against a configured application database. See docs/hosting.md.
 */

const ACTION = "run the platform assessments seed";

/** Fixed IDs, one per development assessment, so a second run finds the first run's rows. */
const PLATFORM_IDS: Record<string, string> = {
  "de300000-0000-4000-8000-000000000001": "5a700000-0000-4000-8000-000000000001",
  "de300000-0000-4000-8000-000000000002": "5a700000-0000-4000-8000-000000000002",
  "de300000-0000-4000-8000-000000000003": "5a700000-0000-4000-8000-000000000003",
  "de300000-0000-4000-8000-000000000004": "5a700000-0000-4000-8000-000000000004",
  "de300000-0000-4000-8000-000000000005": "5a700000-0000-4000-8000-000000000005",
  "de300000-0000-4000-8000-000000000006": "5a700000-0000-4000-8000-000000000006",
};

export const PLATFORM_ASSESSMENTS: readonly DemoAssessment[] = DEMO_ASSESSMENTS.map((assessment) => {
  const id = PLATFORM_IDS[assessment.id];
  if (!id) throw new Error("Every development assessment needs a platform ID in PLATFORM_IDS.");
  return { ...assessment, id };
});

/** A Neon endpoint's pooled and direct hosts differ only by the "-pooler" suffix. */
function endpointOf(value: string): string {
  try {
    const host = value.includes("://") ? new URL(value).hostname : value;
    return host.trim().toLowerCase().replace(/^([^.]+)-pooler\./, "$1.");
  } catch {
    throw new UnsafeTestDatabaseError("PLATFORM_SEED_DATABASE_URL could not be parsed.", ACTION);
  }
}

/**
 * Throws unless the target is confirmed. Messages never include a URL or a host, because they may
 * be pasted into a chat or a log; the person running it already knows which host they meant.
 */
export function checkPlatformSeedTarget(options: {
  /** PLATFORM_SEED_DATABASE_URL. */
  url: string | undefined;
  /** The value of --confirm-host. */
  confirmHost: string | undefined;
  /** DATABASE_URL and DIRECT_URL from the shell and the repo's env files (`loadProtectedUrls`). */
  protectedUrls: readonly string[];
}): void {
  if (!options.url) throw new UnsafeTestDatabaseError("set PLATFORM_SEED_DATABASE_URL to the target database.", ACTION);
  if (!options.confirmHost) throw new UnsafeTestDatabaseError("pass --confirm-host=<the target database's host>.", ACTION);
  const endpoint = endpointOf(options.url);
  if (endpointOf(options.confirmHost) !== endpoint) {
    throw new UnsafeTestDatabaseError("--confirm-host does not match the host in PLATFORM_SEED_DATABASE_URL.", ACTION);
  }
  if (options.protectedUrls.some((url) => endpointOf(url) === endpoint)) {
    throw new UnsafeTestDatabaseError(
      "the target is a configured application database (DATABASE_URL or DIRECT_URL in this shell or a repo env file). Open a new shell without them.",
      ACTION,
    );
  }
}

/** What a run would insert, per assessment, for the runbook and for review. */
export function describePlatformAssessments() {
  return PLATFORM_ASSESSMENTS.map((a) => ({
    id: a.id,
    title: a.title,
    language: a.language,
    difficulty: a.difficulty,
    durationMinutes: a.durationMinutes,
    maxAttempts: a.maxAttempts,
    questions: a.questions.length,
    skills: a.skills,
  }));
}

/**
 * Creates what is missing and leaves everything else alone: published versions cannot change, and
 * a second run adds nothing. Each assessment is one transaction, audited as SYSTEM. Needs the skill
 * taxonomy (`pnpm db:seed`) first.
 */
export async function seedPlatformAssessments(client: PrismaClient): Promise<{ created: number; existing: number }> {
  const slugs = [...new Set(PLATFORM_ASSESSMENTS.flatMap((a) => Object.keys(a.skills)))];
  const skills = await client.skill.findMany({ where: { slug: { in: slugs } }, select: { id: true, slug: true } });
  const skillId = new Map(skills.map((s) => [s.slug, s.id]));
  const missing = slugs.filter((slug) => !skillId.has(slug));
  if (missing.length > 0) throw new Error(`Skills ${missing.join(", ")} are missing. Run pnpm db:seed first.`);
  const idOf = (slug: string) => skillId.get(slug)!;

  let created = 0;
  for (const item of PLATFORM_ASSESSMENTS) {
    if (await client.assessment.findUnique({ where: { id: item.id }, select: { id: true } })) continue;
    await client.$transaction(async (tx) => {
      await tx.assessment.create({ data: { id: item.id, ownerType: "PLATFORM", ownerCompanyId: null, visibility: "PUBLIC", creationSource: "HUMAN" } });
      const version = await tx.assessmentVersion.create({
        data: {
          assessmentId: item.id,
          version: 1,
          title: item.title,
          description: item.description,
          language: item.language,
          format: "MULTIPLE_CHOICE",
          difficulty: item.difficulty,
          assessmentType: "KNOWLEDGE",
          durationMinutes: item.durationMinutes,
          maxAttempts: item.maxAttempts,
          questions: { create: item.questions.map((q, i) => ({ position: i + 1, ...toRow(q, idOf(q.skill), item.difficulty) })) },
          skills: { create: Object.entries(item.skills).map(([slug, weight]) => ({ skillId: idOf(slug), weight })) },
        },
      });
      const rubric = await tx.assessmentRubricVersion.create({
        data: {
          assessmentVersionId: version.id,
          version: 1,
          criteria: {
            create: Object.entries(item.skills).map(([slug, weight]) => ({ key: slug, title: CRITERION_TITLES[slug] ?? slug, ...CRITERION_TEXT[item.language], weight, skillId: idOf(slug) })),
          },
        },
      });
      const now = new Date();
      await tx.assessmentRubricVersion.update({ where: { id: rubric.id }, data: { publishedAt: now } });
      await tx.assessmentVersion.update({ where: { id: version.id }, data: { status: "PUBLISHED", publishedAt: now } });
      await tx.auditLog.create({
        data: {
          action: "assessment.platform_seeded",
          actorType: "SYSTEM",
          targetType: "assessment",
          targetId: item.id,
          metadata: { versionId: version.id, questions: item.questions.length, source: "platform_seed" },
        },
      });
    });
    created += 1;
  }
  return { created, existing: PLATFORM_ASSESSMENTS.length - created };
}
