import { describe, expect, it } from "vitest";
import { listTakeableAssessments } from "../repositories/attempts";
import { listJobFeed } from "../repositories/job-feed";
import { addDemoMember, DEMO_ASSESSMENTS, DEMO_COMPANY_SLUG, DEMO_JOBS, seedDemoData, seedDemoJobs } from "../seed/demo";
import { seedSkillTaxonomy } from "../seed/skill-taxonomy";
import { createCandidate, createUser, hasNoTestDatabase, useTestDatabase } from "./support";

describe.skipIf(hasNoTestDatabase)("demo seed", () => {
  const db = useTestDatabase();
  const ids = DEMO_ASSESSMENTS.map((a) => a.id);

  it("creates the demo company and takeable assessments once, and nothing more on a second run", async () => {
    await seedSkillTaxonomy(db);
    await seedDemoData(db);
    const again = await seedDemoData(db);

    expect(again).toEqual({ created: 0, existing: DEMO_ASSESSMENTS.length });
    expect(await db.company.count({ where: { slug: DEMO_COMPANY_SLUG } })).toBe(1);
    expect(await db.assessment.count({ where: { id: { in: ids } } })).toBe(DEMO_ASSESSMENTS.length);
    expect(await db.assessmentVersion.count({ where: { assessmentId: { in: ids } } })).toBe(DEMO_ASSESSMENTS.length);

    // A candidate sees every demo assessment as takeable.
    const candidate = await createCandidate(db);
    const listed = (await listTakeableAssessments(db, candidate.id, "en")).map((a) => a.assessmentId);
    for (const id of ids) expect(listed).toContain(id);
  });

  it("adds a user to the demo company as ADMIN once, and refuses an unknown email", async () => {
    await seedSkillTaxonomy(db);
    await seedDemoData(db);
    const user = await createUser(db);
    const company = await db.company.findUniqueOrThrow({ where: { slug: DEMO_COMPANY_SLUG } });

    expect(await addDemoMember(db, `  ${user.email!.toUpperCase()} `)).toBe("added");
    expect(await addDemoMember(db, user.email!)).toBe("existing");
    const members = await db.companyMember.findMany({ where: { companyId: company.id, userId: user.id } });
    expect(members).toEqual([expect.objectContaining({ role: "ADMIN", status: "ACTIVE" })]);

    await expect(addDemoMember(db, "nobody@test.invalid")).rejects.toThrow(/Sign in to SkillProve once/);
  });

  it("brings back a member who left as an active ADMIN, and leaves a suspended viewer alone", async () => {
    await seedSkillTaxonomy(db);
    await seedDemoData(db);
    const company = await db.company.findUniqueOrThrow({ where: { slug: DEMO_COMPANY_SLUG } });
    const left = await createUser(db);
    await db.companyMember.create({ data: { companyId: company.id, userId: left.id, role: "RECRUITER", status: "REMOVED", removedAt: new Date() } });
    expect(await addDemoMember(db, left.email!)).toBe("rejoined");
    expect(await db.companyMember.findUniqueOrThrow({ where: { companyId_userId: { companyId: company.id, userId: left.id } } })).toMatchObject({ role: "ADMIN", status: "ACTIVE", removedAt: null });

    const suspended = await createUser(db);
    await db.companyMember.create({ data: { companyId: company.id, userId: suspended.id, role: "VIEWER", status: "SUSPENDED" } });
    expect(await addDemoMember(db, suspended.email!)).toBe("existing");
    expect(await db.companyMember.findUniqueOrThrow({ where: { companyId_userId: { companyId: company.id, userId: suspended.id } } })).toMatchObject({ role: "VIEWER", status: "SUSPENDED" });
  });

  it("verifies only the demo company, opens its jobs once, and a candidate's feed lists them", async () => {
    await seedSkillTaxonomy(db);
    await seedDemoData(db);
    // The test database is not reset between runs, so the first call may find everything there.
    const other = await db.company.create({ data: { slug: `not-the-demo-${crypto.randomUUID()}`, name: "Other" } });

    const first = await seedDemoJobs(db);
    expect(first.created + first.existing).toBe(DEMO_JOBS.length);
    expect(await seedDemoJobs(db)).toEqual({ created: 0, existing: DEMO_JOBS.length, companyVerified: false });

    const company = await db.company.findUniqueOrThrow({ where: { slug: DEMO_COMPANY_SLUG } });
    expect(company.verificationStatus).toBe("VERIFIED");
    expect((await db.company.findUniqueOrThrow({ where: { id: other.id } })).verificationStatus).toBe("UNVERIFIED");
    expect(await db.auditLog.count({ where: { action: "company.demo_verified", companyId: company.id, actorType: "SYSTEM" } })).toBe(1);

    const jobs = await db.jobPost.findMany({ where: { id: { in: DEMO_JOBS.map((j) => j.id) } }, include: { skills: true } });
    expect(jobs).toHaveLength(DEMO_JOBS.length);
    for (const job of jobs) {
      // OPEN, or CLOSED by the test below in an earlier run: closed is final.
      expect(job).toMatchObject({ companyId: company.id, createdById: null });
      expect(["OPEN", "CLOSED"]).toContain(job.status);
      expect(job.publishedAt).not.toBeNull();
      expect(job.skills.some((s) => s.isRequired)).toBe(true);
    }
    expect(await db.auditLog.count({ where: { action: "job_post.published", targetId: { in: DEMO_JOBS.map((j) => j.id) }, actorType: "SYSTEM" } })).toBe(DEMO_JOBS.length);

    const candidate = await createCandidate(db);
    const feed = await listJobFeed(db, candidate.id, { offset: 0, limit: 20 });
    const open = jobs.filter((j) => j.status === "OPEN").map((j) => j.id);
    expect(open.length).toBeGreaterThan(0);
    expect(feed.items.map((e) => e.job.id)).toEqual(expect.arrayContaining(open));
  });

  it("leaves a demo job someone closed closed on the next run", async () => {
    await seedSkillTaxonomy(db);
    await seedDemoData(db);
    await seedDemoJobs(db);
    const id = DEMO_JOBS[0]!.id;
    const before = await db.jobPost.findUniqueOrThrow({ where: { id } });
    if (before.status !== "CLOSED") await db.jobPost.update({ where: { id }, data: { status: "CLOSED", closedAt: new Date() } });
    expect(await seedDemoJobs(db)).toMatchObject({ created: 0 });
    expect((await db.jobPost.findUniqueOrThrow({ where: { id } })).status).toBe("CLOSED");
  });
});

