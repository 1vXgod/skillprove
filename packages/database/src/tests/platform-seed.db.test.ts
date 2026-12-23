import { describe, expect, it } from "vitest";
import { listTakeableAssessments } from "../repositories/attempts";
import { PLATFORM_ASSESSMENTS, seedPlatformAssessments } from "../seed/platform-assessments";
import { seedSkillTaxonomy } from "../seed/skill-taxonomy";
import { createCandidate, hasNoTestDatabase, useTestDatabase } from "./support";

describe.skipIf(hasNoTestDatabase)("platform assessments seed", () => {
  const db = useTestDatabase();
  const ids = PLATFORM_ASSESSMENTS.map((a) => a.id);

  it("creates platform-owned, published, takeable assessments once, and nothing else", async () => {
    await seedSkillTaxonomy(db);
    const before = { companies: await db.company.count(), users: await db.user.count(), jobs: await db.jobPost.count() };

    expect(await seedPlatformAssessments(db)).toEqual({ created: PLATFORM_ASSESSMENTS.length, existing: 0 });
    expect(await seedPlatformAssessments(db)).toEqual({ created: 0, existing: PLATFORM_ASSESSMENTS.length });

    const rows = await db.assessment.findMany({ where: { id: { in: ids } } });
    expect(rows).toHaveLength(PLATFORM_ASSESSMENTS.length);
    for (const row of rows) expect(row).toMatchObject({ ownerType: "PLATFORM", ownerCompanyId: null, visibility: "PUBLIC", createdById: null });
    expect(await db.assessmentVersion.count({ where: { assessmentId: { in: ids }, status: "PUBLISHED" } })).toBe(PLATFORM_ASSESSMENTS.length);
    expect(await db.auditLog.count({ where: { action: "assessment.platform_seeded", targetId: { in: ids } } })).toBe(PLATFORM_ASSESSMENTS.length);

    // No company, user or job came with it.
    expect({ companies: await db.company.count(), users: await db.user.count(), jobs: await db.jobPost.count() }).toEqual(before);

    // A candidate sees every one as takeable, with no company name.
    const candidate = await createCandidate(db);
    const listed = (await listTakeableAssessments(db, candidate.id, "en")).filter((a) => ids.includes(a.assessmentId));
    expect(listed).toHaveLength(PLATFORM_ASSESSMENTS.length);
    for (const item of listed) expect(item.ownerCompanyName).toBeNull();
  });
});
