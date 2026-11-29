import { describe, expect, it } from "vitest";
import { createCompany } from "../repositories/companies";
import {
  closeJobPost,
  countFollowers,
  createJobPost,
  followCompany,
  getOpenJobPost,
  isFollowing,
  listOpenJobPosts,
  listSavedJobs,
  publishJobPost,
  saveJob,
  unfollowCompany,
  updateJobPost,
  type JobPostData,
} from "../repositories/job-posts";
import { createSkill, createUser, hasNoTestDatabase, useTestDatabase } from "./support";

describe.skipIf(hasNoTestDatabase)("job posts", () => {
  const db = useTestDatabase();

  /** A company with an OWNER, members with the given roles, and its verification status. */
  async function company(status: "VERIFIED" | "UNVERIFIED" = "VERIFIED", ...roles: ("ADMIN" | "RECRUITER" | "VIEWER")[]) {
    const owner = await createUser(db);
    const created = await createCompany(db, owner.id, { name: `Jobs ${crypto.randomUUID().slice(0, 8)}`, description: null, websiteUrl: null, countryCode: "XK" });
    await db.company.update({ where: { id: created.id }, data: { verificationStatus: status, verifiedAt: status === "VERIFIED" ? new Date() : null } });
    const members: Record<string, string> = {};
    for (const role of roles) {
      const user = await createUser(db);
      await db.companyMember.create({ data: { companyId: created.id, userId: user.id, role } });
      members[role] = user.id;
    }
    return { companyId: created.id, owner: owner.id, members };
  }

  async function data(overrides: Partial<JobPostData> = {}): Promise<JobPostData> {
    const [a, b] = [await createSkill(db), await createSkill(db)];
    return {
      title: "Backend developer",
      description: "Build our API.",
      workMode: "HYBRID",
      city: "Prishtinë",
      countryCode: "XK",
      employmentType: "FULL_TIME",
      language: "sq",
      salaryMin: 1200,
      salaryMax: 1800,
      salaryCurrency: "EUR",
      salaryPeriod: "MONTH",
      skills: [
        { skillId: a.id, isRequired: true, minimumLevel: "INTERMEDIATE" },
        { skillId: b.id, isRequired: false, minimumLevel: "BEGINNER" },
      ],
      ...overrides,
    };
  }

  it("lets recruiters draft and edit, but only owners and admins publish and close; audited with IDs", async () => {
    const { companyId, owner, members } = await company("VERIFIED", "RECRUITER", "VIEWER", "ADMIN");
    await expect(createJobPost(db, members.VIEWER!, companyId, await data())).rejects.toMatchObject({ reason: "forbidden" });
    const job = await createJobPost(db, members.RECRUITER!, companyId, await data());
    expect(job).toMatchObject({ status: "DRAFT", createdById: members.RECRUITER, skills: [expect.objectContaining({ isRequired: true }), expect.objectContaining({ isRequired: false })] });

    const edited = await updateJobPost(db, members.RECRUITER!, job.id, await data({ title: "Senior backend developer" }), job.updatedAt);
    expect(edited.title).toBe("Senior backend developer");
    await expect(publishJobPost(db, members.RECRUITER!, job.id)).rejects.toMatchObject({ reason: "forbidden" });

    const open = await publishJobPost(db, members.ADMIN!, job.id);
    expect(open).toMatchObject({ status: "OPEN", publishedAt: expect.any(Date) });
    await expect(closeJobPost(db, members.RECRUITER!, job.id)).rejects.toMatchObject({ reason: "forbidden" });
    expect((await closeJobPost(db, owner, job.id)).status).toBe("CLOSED");

    const actions = (await db.auditLog.findMany({ where: { companyId, targetId: job.id }, orderBy: { createdAt: "asc" } })).map((a) => a.action);
    expect(actions).toEqual(["job_post.created", "job_post.updated", "job_post.published", "job_post.closed"]);
    expect(JSON.stringify(await db.auditLog.findMany({ where: { targetId: job.id } }))).not.toContain("Backend");
  });

  it("refuses publishing for an unverified company, without a required skill, or without remote or a city", async () => {
    const unverified = await company("UNVERIFIED");
    const draft = await createJobPost(db, unverified.owner, unverified.companyId, await data());
    await expect(publishJobPost(db, unverified.owner, draft.id)).rejects.toMatchObject({ reason: "unverified" });

    const { companyId, owner } = await company();
    const base = await data();
    const noRequired = await createJobPost(db, owner, companyId, { ...base, skills: base.skills.map((s) => ({ ...s, isRequired: false })) });
    await expect(publishJobPost(db, owner, noRequired.id)).rejects.toMatchObject({ reason: "required_skill" });

    const noCity = await createJobPost(db, owner, companyId, await data({ city: null }));
    await expect(publishJobPost(db, owner, noCity.id)).rejects.toMatchObject({ reason: "location" });
    const remote = await createJobPost(db, owner, companyId, await data({ workMode: "REMOTE", city: null, countryCode: null }));
    expect((await publishJobPost(db, owner, remote.id)).status).toBe("OPEN");
  });

  it("keeps a published job's required skill and location, refuses stale edits, and never reopens a closed job", async () => {
    const { companyId, owner } = await company();
    const job = await publishJobPost(db, owner, (await createJobPost(db, owner, companyId, await data())).id);
    const base = await data();
    await expect(updateJobPost(db, owner, job.id, { ...base, skills: base.skills.map((s) => ({ ...s, isRequired: false })) }, job.updatedAt)).rejects.toMatchObject({ reason: "required_skill" });
    await expect(updateJobPost(db, owner, job.id, { ...base, city: null }, job.updatedAt)).rejects.toMatchObject({ reason: "location" });

    // Swapping the only required skill for another works: the new one is written before the old one goes.
    const swapped = await updateJobPost(db, owner, job.id, base, job.updatedAt);
    expect(swapped.skills.filter((s) => s.isRequired).map((s) => s.skillId)).toEqual([base.skills[0]!.skillId]);
    await expect(updateJobPost(db, owner, job.id, base, job.updatedAt)).rejects.toMatchObject({ reason: "stale" });

    const closed = await closeJobPost(db, owner, job.id);
    await expect(updateJobPost(db, owner, job.id, base, closed.updatedAt)).rejects.toMatchObject({ reason: "closed" });
    await expect(publishJobPost(db, owner, job.id)).rejects.toMatchObject({ reason: "closed" });
  });

  it("shows candidates OPEN jobs only, and lets them save open ones", async () => {
    const { companyId, owner } = await company();
    const draft = await createJobPost(db, owner, companyId, await data());
    const open = await publishJobPost(db, owner, (await createJobPost(db, owner, companyId, await data())).id);
    const ids = async () => (await listOpenJobPosts(db, { limit: 100 })).items.map((j) => j.id);
    expect(await ids()).toContain(open.id);
    expect(await ids()).not.toContain(draft.id);
    expect(await getOpenJobPost(db, draft.id)).toBeNull();

    const candidate = await createUser(db);
    await saveJob(db, candidate.id, open.id);
    await saveJob(db, candidate.id, open.id);
    await expect(saveJob(db, candidate.id, draft.id)).rejects.toMatchObject({ reason: "not_found" });
    expect((await listSavedJobs(db, candidate.id)).map((j) => j.id)).toEqual([open.id]);
    await closeJobPost(db, owner, open.id);
    expect(await listSavedJobs(db, candidate.id)).toEqual([]);
  });

  it("lets candidates follow a company, which only ever sees the count", async () => {
    const { companyId } = await company("UNVERIFIED");
    const [a, b] = [await createUser(db), await createUser(db)];
    await followCompany(db, a.id, companyId);
    await followCompany(db, a.id, companyId);
    await followCompany(db, b.id, companyId);
    expect(await countFollowers(db, companyId)).toBe(2);
    await unfollowCompany(db, a.id, companyId);
    expect([await isFollowing(db, a.id, companyId), await countFollowers(db, companyId)]).toEqual([false, 1]);
    await expect(followCompany(db, a.id, crypto.randomUUID())).rejects.toMatchObject({ reason: "not_found" });
  });

  describe("database rules (migration 20261201100000_job_posts)", () => {
    it("pauses OPEN jobs when the company loses verification, hides them, and reopens them when verified again", async () => {
      const { companyId, owner } = await company();
      const open = await publishJobPost(db, owner, (await createJobPost(db, owner, companyId, await data())).id);
      const draft = await createJobPost(db, owner, companyId, await data());

      await db.company.update({ where: { id: companyId }, data: { verificationStatus: "PENDING", verifiedAt: null } });
      expect(await db.jobPost.findUniqueOrThrow({ where: { id: open.id } })).toMatchObject({ status: "PAUSED", pausedAt: expect.any(Date), title: open.title });
      expect((await db.jobPost.findUniqueOrThrow({ where: { id: draft.id } })).status).toBe("DRAFT");
      expect(await getOpenJobPost(db, open.id)).toBeNull();

      await db.company.update({ where: { id: companyId }, data: { verificationStatus: "VERIFIED", verifiedAt: new Date() } });
      expect(await db.jobPost.findUniqueOrThrow({ where: { id: open.id } })).toMatchObject({ status: "OPEN", pausedAt: null });
      expect(await getOpenJobPost(db, open.id)).not.toBeNull();
    });

    it("closes a draft that was never published or given a location (migration 20261202100000_job_posts_closed_drafts)", async () => {
      const { companyId, owner } = await company();
      const draft = await createJobPost(db, owner, companyId, await data({ city: null, countryCode: null }));
      expect(await closeJobPost(db, owner, draft.id)).toMatchObject({ status: "CLOSED", publishedAt: null, closedAt: expect.any(Date) });
      // An open job still needs its publish date and location.
      const open = await publishJobPost(db, owner, (await createJobPost(db, owner, companyId, await data())).id);
      await expect(db.jobPost.update({ where: { id: open.id }, data: { publishedAt: null } })).rejects.toThrow(/job_posts_status_dates/);
      await expect(db.jobPost.update({ where: { id: open.id }, data: { city: null } })).rejects.toThrow(/job_posts_location/);
    });

    it("refuses invalid status changes, location, salary and required skills even bypassing the repository", async () => {
      const unverified = await company("UNVERIFIED");
      const { companyId } = await company();
      const skill = await createSkill(db);
      const row = { companyId, title: "X", description: "Y", workMode: "ONSITE" as const, city: null, countryCode: null, employmentType: "FULL_TIME" as const, language: "en" };

      await expect(db.jobPost.create({ data: { ...row, status: "OPEN", publishedAt: new Date() } })).rejects.toThrow(/created as a draft/);
      await expect(db.jobPost.create({ data: { ...row, salaryMin: 100 } })).rejects.toThrow(/job_posts_salary/);
      await expect(db.jobPost.create({ data: { ...row, salaryMin: 2000, salaryMax: 1000, salaryCurrency: "EUR", salaryPeriod: "MONTH" } })).rejects.toThrow(/job_posts_salary/);

      const draft = await db.jobPost.create({ data: row });
      await db.jobPostSkill.create({ data: { jobPostId: draft.id, skillId: skill.id, isRequired: true, minimumLevel: "BEGINNER" } });
      await expect(db.jobPost.update({ where: { id: draft.id }, data: { status: "OPEN", publishedAt: new Date() } })).rejects.toThrow(/job_posts_location/);
      await db.jobPost.update({ where: { id: draft.id }, data: { city: "Prizren", countryCode: "XK" } });
      const open = await db.jobPost.update({ where: { id: draft.id }, data: { status: "OPEN", publishedAt: new Date() } });
      await expect(db.jobPostSkill.update({ where: { jobPostId_skillId: { jobPostId: open.id, skillId: skill.id } }, data: { isRequired: false } })).rejects.toThrow(/required skill/);
      await expect(db.jobPost.update({ where: { id: open.id }, data: { status: "DRAFT" } })).rejects.toThrow(/not allowed/);

      await db.jobPost.update({ where: { id: open.id }, data: { status: "CLOSED", closedAt: new Date() } });
      await expect(db.jobPost.update({ where: { id: open.id }, data: { title: "Reopened" } })).rejects.toThrow(/closed job cannot change/);
      await expect(db.jobPostSkill.deleteMany({ where: { jobPostId: open.id } })).rejects.toThrow(/closed job/);

      const other = await db.jobPost.create({ data: { ...row, companyId: unverified.companyId, workMode: "REMOTE" } });
      await db.jobPostSkill.create({ data: { jobPostId: other.id, skillId: skill.id, isRequired: true, minimumLevel: "BEGINNER" } });
      await expect(db.jobPost.update({ where: { id: other.id }, data: { status: "OPEN", publishedAt: new Date() } })).rejects.toThrow(/verified company/);
      await expect(db.jobPost.update({ where: { id: other.id }, data: { companyId } })).rejects.toThrow(/another company/);
    });
  });
});
