import { describe, expect, it } from "vitest";
import { candidateViewSchema } from "@skillprove/validation";
import { listTakeableAssessments } from "../repositories/attempts";
import { getProfilePreview } from "../repositories/candidate-view";
import { listJobFeed } from "../repositories/job-feed";
import { addDemoMember, DEMO_ASSESSMENTS, DEMO_CANDIDATES, DEMO_COMPANY_SLUG, DEMO_JOBS, seedDemoApplications, seedDemoData, seedDemoJobs } from "../seed/demo";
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

  it("adds applications from demo candidates once, with the consent record the API stores, ending at each status", async () => {
    await seedSkillTaxonomy(db);
    await seedDemoData(db);
    await seedDemoJobs(db);
    // The test database is not reset between runs: the first call may find them there, or skip a
    // demo job the next test closed in an earlier run.
    const first = await seedDemoApplications(db);
    expect(first.created + first.existing + first.skipped).toBe(DEMO_CANDIDATES.length);
    const again = await seedDemoApplications(db);
    expect(again.created).toBe(0);
    expect(again.existing + again.skipped).toBe(DEMO_CANDIDATES.length);

    const statuses = new Set<string>();
    for (const candidate of DEMO_CANDIDATES) {
      const user = await db.user.findUniqueOrThrow({ where: { email: candidate.email }, include: { candidateProfile: true } });
      // No sign-in: no Clerk subject, so no session can ever belong to a demo candidate.
      expect(user).toMatchObject({ authSubject: null, status: "ACTIVE" });
      expect(user.candidateProfile?.fullName).toBe(candidate.fullName);
      const application = await db.jobApplication.findUnique({ where: { jobPostId_candidateUserId: { jobPostId: candidate.jobId, candidateUserId: user.id } } });
      if (!application) continue;
      statuses.add(application.status);
      expect(application.status).toBe(candidate.outcome);
      expect(application.fitVersion).toBe("fit-v1");
      // Exactly what the API preview shows: the candidate view as verified companies see it.
      const preview = await getProfilePreview(db, user.id, "sq");
      expect(application.consentShown).toMatchObject({ jobId: candidate.jobId, shown: JSON.parse(JSON.stringify(candidateViewSchema.parse(preview?.view))) });
      expect(application.fitBreakdown).toMatchObject({ version: "fit-v1", fit: application.fit });
      expect(await db.auditLog.count({ where: { action: "job_application.submitted", targetId: application.id, actorId: user.id } })).toBe(1);
      const companySteps = { SUBMITTED: [], VIEWED: ["viewed"], SHORTLISTED: ["viewed", "shortlisted"], DECLINED: ["viewed", "declined"], WITHDRAWN: [] }[candidate.outcome];
      for (const step of companySteps) {
        expect(await db.auditLog.count({ where: { action: `job_application.${step}`, targetId: application.id, actorType: "SYSTEM" } })).toBe(1);
      }
      if (candidate.outcome === "WITHDRAWN") expect(application.withdrawnAt).not.toBeNull();
    }
    if (first.skipped === 0 && again.skipped === 0) expect(statuses).toEqual(new Set(["SUBMITTED", "VIEWED", "SHORTLISTED", "DECLINED", "WITHDRAWN"]));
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

