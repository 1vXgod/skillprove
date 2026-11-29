import { describe, expect, it } from "vitest";
import { startAttempt } from "../repositories/attempts";
import { createCompany } from "../repositories/companies";
import { getJobForCandidate, listJobFeed, loadFitCandidate, takeableAssessmentsForSkills } from "../repositories/job-feed";
import { createJobPost, publishJobPost, saveJob, followCompany, type JobPostData } from "../repositories/job-posts";
import { recordVerifiedSkillScore } from "../repositories/verified-skill-scores";
import { createCandidate, createCompletedEvaluation, createObjectiveAssessment, createSkill, createUser, hasNoTestDatabase, useTestDatabase } from "./support";

describe.skipIf(hasNoTestDatabase)("job feed (candidates)", () => {
  const db = useTestDatabase();

  async function verifiedCompany() {
    const owner = await createUser(db);
    const company = await createCompany(db, owner.id, { name: `Feed ${crypto.randomUUID().slice(0, 8)}`, description: null, websiteUrl: null, countryCode: "XK" });
    await db.company.update({ where: { id: company.id }, data: { verificationStatus: "VERIFIED", verifiedAt: new Date() } });
    return { companyId: company.id, owner: owner.id };
  }

  const job = (skillId: string, overrides: Partial<JobPostData> = {}): JobPostData => ({
    title: "Job",
    description: "Work.",
    workMode: "REMOTE",
    city: null,
    countryCode: null,
    employmentType: "FULL_TIME",
    language: "sq",
    salaryMin: null,
    salaryMax: null,
    salaryCurrency: null,
    salaryPeriod: null,
    skills: [{ skillId, isRequired: true, minimumLevel: "INTERMEDIATE" }],
    ...overrides,
  });

  async function published(companyId: string, owner: string, data: JobPostData) {
    return publishJobPost(db, owner, (await createJobPost(db, owner, companyId, data)).id);
  }

  it("reads only skills and logistics for fit, whatever else the profile holds", async () => {
    const user = await createCandidate(db);
    const [claimed, proven] = [await createSkill(db), await createSkill(db)];
    const profile = await db.candidateProfile.update({ where: { userId: user.id }, data: { city: "Prizren", countryCode: "XK" } });
    await db.candidateAvailability.create({ data: { profileId: profile.id, workModes: ["REMOTE"], employmentTypes: ["FULL_TIME"] } });
    await db.userSkill.create({ data: { userId: user.id, skillId: claimed.id, selfReportedLevel: "ADVANCED" } });
    const { evaluation } = await createCompletedEvaluation(db, { skillId: proven.id, candidateUserId: user.id, score: 70 });
    await recordVerifiedSkillScore(db, { userId: user.id, skillId: proven.id, score: 70, confidence: 60, highestDifficulty: "INTERMEDIATE", formulaVersion: "test", evidence: [{ evaluationId: evaluation.id, weight: 100 }] });

    const before = await loadFitCandidate(db, user.id);
    expect(Object.keys(before).sort()).toEqual(["city", "countryCode", "employmentTypes", "skills", "workModes"]);
    expect(before).toMatchObject({ city: "Prizren", countryCode: "XK", workModes: ["REMOTE"], employmentTypes: ["FULL_TIME"] });
    expect(before.skills).toEqual(
      expect.arrayContaining([
        { skillId: claimed.id, verified: null, selfReportedLevel: "ADVANCED" },
        { skillId: proven.id, verified: { score: 70, confidence: 60 }, selfReportedLevel: null },
      ]),
    );

    // Everything else on the profile changes; the fit inputs do not.
    await db.candidateProfile.update({ where: { userId: user.id }, data: { fullName: "Someone Else", headline: "Changed", biography: "Changed", contactEmail: "x@y.test" } });
    await db.candidateEducation.create({ data: { profileId: profile.id, institution: "University", degree: "MSc", startDate: new Date("2020-01-01") } });
    expect(await loadFitCandidate(db, user.id)).toEqual(before);
  });

  it("ranks open jobs by live fit, leaves out drafts and paused jobs, and pages through the ranking", async () => {
    const { companyId, owner } = await verifiedCompany();
    const [strong, weak] = [await createSkill(db), await createSkill(db)];
    const user = await createCandidate(db);
    await db.userSkill.create({ data: { userId: user.id, skillId: strong.id, selfReportedLevel: "EXPERT" } });

    const good = await published(companyId, owner, job(strong.id, { title: "Good fit" }));
    const poor = await published(companyId, owner, job(weak.id, { title: "Poor fit" }));
    const draft = await createJobPost(db, owner, companyId, job(strong.id, { title: "Draft" }));

    const all = await listJobFeed(db, user.id, { offset: 0, limit: 500 });
    const ids = all.items.map((e) => e.job.id);
    expect(ids.indexOf(good.id)).toBeLessThan(ids.indexOf(poor.id));
    expect(ids).not.toContain(draft.id);
    const fits = all.items.map((e) => e.fit.fit);
    expect([...fits].sort((a, b) => b - a)).toEqual(fits);
    // Self-reported Expert for an Intermediate minimum: 0.5 × 85, plus logistics (no preferences 0.5 and 0.5, remote 1) 15 × 2/3: 52.5, rounds to 53.
    expect(all.items.find((e) => e.job.id === good.id)!.fit).toMatchObject({ version: "fit-v1", fit: 53 });

    const first = await listJobFeed(db, user.id, { offset: 0, limit: 1 });
    expect(first.items).toHaveLength(1);
    expect(first.nextOffset).toBe(1);

    await db.company.update({ where: { id: companyId }, data: { verificationStatus: "PENDING", verifiedAt: null } });
    const afterPause = (await listJobFeed(db, user.id, { offset: 0, limit: 500 })).items.map((e) => e.job.id);
    expect(afterPause).not.toContain(good.id);
  });

  it("links what would raise the fit to an assessment the candidate can take now", async () => {
    const [skill, untested, inviteOnly] = [await createSkill(db), await createSkill(db), await createSkill(db)];
    const takeable = await createObjectiveAssessment(db, { skillId: skill.id, maxAttempts: 1 });
    await createObjectiveAssessment(db, { skillId: inviteOnly.id, visibility: "INVITE_ONLY" });
    const user = await createCandidate(db);

    const links = await takeableAssessmentsForSkills(db, user.id, [skill.id, untested.id, inviteOnly.id]);
    expect([...links.keys()]).toEqual([skill.id]);
    expect(links.get(skill.id)).toEqual({ assessmentId: takeable.assessment.id, title: "Objective assessment" });

    // An attempt in progress still links (they can continue it); a used-up assessment does not.
    const { attemptId } = await startAttempt(db, user.id, takeable.assessment.id);
    expect((await takeableAssessmentsForSkills(db, user.id, [skill.id])).has(skill.id)).toBe(true);
    await db.assessmentAttempt.update({ where: { id: attemptId }, data: { status: "ABANDONED" } });
    expect((await takeableAssessmentsForSkills(db, user.id, [skill.id])).has(skill.id)).toBe(false);
  });

  it("explains one open job with saved and following flags, and finds no draft", async () => {
    const { companyId, owner } = await verifiedCompany();
    const skill = await createSkill(db);
    await createObjectiveAssessment(db, { skillId: skill.id });
    const user = await createCandidate(db);
    const open = await published(companyId, owner, job(skill.id));
    const draft = await createJobPost(db, owner, companyId, job(skill.id));

    const detail = await getJobForCandidate(db, user.id, open.id);
    expect(detail).toMatchObject({ isSaved: false, isFollowing: false, fit: { version: "fit-v1", raise: [expect.objectContaining({ skillId: skill.id })] } });
    expect(detail!.links.get(skill.id)).toBeDefined();

    await saveJob(db, user.id, open.id);
    await followCompany(db, user.id, companyId);
    expect(await getJobForCandidate(db, user.id, open.id)).toMatchObject({ isSaved: true, isFollowing: true });
    expect(await getJobForCandidate(db, user.id, draft.id)).toBeNull();
  });
});
