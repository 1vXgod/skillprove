import { companyViewFit } from "@skillprove/shared";
import { describe, expect, it } from "vitest";
import { discoverCandidates, getDiscoveredCandidate } from "../repositories/candidate-discovery";
import { toFitJob } from "../repositories/job-feed";
import { getCompanyJobForFit } from "../repositories/job-posts";
import { recordVerifiedSkillScore } from "../repositories/verified-skill-scores";
import { createCandidate, createCompletedEvaluation, createSkill, createUser, hasNoTestDatabase, useTestDatabase } from "./support";

/**
 * Discovery with real verified scores (M12 slice 2): hidden verified skills never show, never match
 * a filter and never change fit. The API route tests cover the rest.
 */
describe.skipIf(hasNoTestDatabase)("candidate discovery", () => {
  const db = useTestDatabase();

  async function verifiedCompanyWithJob(skillId: string) {
    const recruiter = await createUser(db);
    const company = await db.company.create({ data: { name: "Teknika", slug: `teknika-${crypto.randomUUID()}`, verificationStatus: "VERIFIED", verifiedAt: new Date() } });
    await db.companyMember.create({ data: { companyId: company.id, userId: recruiter.id, role: "RECRUITER" } });
    const job = await db.jobPost.create({
      data: {
        companyId: company.id,
        title: "Backend developer",
        description: "Build our API.",
        workMode: "REMOTE",
        employmentType: "FULL_TIME",
        language: "en",
        skills: { create: [{ skillId, isRequired: true, minimumLevel: "ADVANCED" }] },
      },
    });
    return { recruiterId: recruiter.id, companyId: company.id, jobId: job.id };
  }

  /** A discoverable candidate with a high verified score in the skill and no self-reported level. */
  async function verifiedCandidate(skillId: string, showVerifiedSkills: boolean) {
    const user = await createCandidate(db);
    const profile = await db.candidateProfile.findUniqueOrThrow({ where: { userId: user.id }, select: { id: true } });
    await db.candidatePrivacySettings.update({ where: { profileId: profile.id }, data: { isDiscoverable: true, visibility: "VERIFIED_COMPANIES", showVerifiedSkills } });
    const { evaluation } = await createCompletedEvaluation(db, { skillId, candidateUserId: user.id, score: 95 });
    await recordVerifiedSkillScore(db, {
      userId: user.id,
      skillId,
      score: 95,
      confidence: 80,
      highestDifficulty: "ADVANCED",
      formulaVersion: "test",
      evidence: [{ evaluationId: evaluation.id, weight: 100 }],
    });
    return { userId: user.id, profileId: profile.id };
  }

  /** A discoverable candidate who never entered the skill at all. */
  async function blankCandidate() {
    const user = await createCandidate(db);
    const profile = await db.candidateProfile.findUniqueOrThrow({ where: { userId: user.id }, select: { id: true } });
    await db.candidatePrivacySettings.update({ where: { profileId: profile.id }, data: { isDiscoverable: true, visibility: "VERIFIED_COMPANIES" } });
    return { userId: user.id, profileId: profile.id };
  }

  it("never shows, filters on or ranks by hidden verified skills", async () => {
    const skill = await createSkill(db);
    const t = await verifiedCompanyWithJob(skill.id);
    const shows = await verifiedCandidate(skill.id, true);
    const hides = await verifiedCandidate(skill.id, false);
    const blank = await blankCandidate();
    const page = { page: 1, pageSize: 50 };

    // A skill filter counts a verified skill only when it is shown; so does "verified only".
    const bySkill = await discoverCandidates(db, t.recruiterId, t.companyId, { skillIds: [skill.id] }, page, "en");
    expect(bySkill.items.map((i) => i.view.id)).toEqual([shows.profileId]);
    const verifiedOnly = await discoverCandidates(db, t.recruiterId, t.companyId, { skillIds: [skill.id], verifiedOnly: true }, page, "en");
    expect(verifiedOnly.items.map((i) => i.view.id)).toEqual([shows.profileId]);

    // Hidden verified skills are null in the view, and fit treats them as never entered.
    const job = (await getCompanyJobForFit(db, t.companyId, t.jobId))!;
    const hidden = (await getDiscoveredCandidate(db, t.recruiterId, t.companyId, hides.profileId, t.jobId, "en"))!;
    const never = (await getDiscoveredCandidate(db, t.recruiterId, t.companyId, blank.profileId, t.jobId, "en"))!;
    const shown = (await getDiscoveredCandidate(db, t.recruiterId, t.companyId, shows.profileId, t.jobId, "en"))!;
    expect(hidden.view.verifiedSkills).toBeNull();
    expect(hidden.fit).toEqual(never.fit);
    expect(shown.fit!.fit).toBeGreaterThan(hidden.fit!.fit);
    // The fit is exactly the company-view fit of what the view shows.
    for (const item of [hidden, never, shown]) expect(item.fit).toEqual(companyViewFit(toFitJob(job), item.view));
  });

  it("ranks at most the cap of matching candidates and says when there were more", async () => {
    const skill = await createSkill(db);
    const t = await verifiedCompanyWithJob(skill.id);
    for (let i = 0; i < 3; i++) {
      const c = await blankCandidate();
      await db.userSkill.create({ data: { userId: c.userId, skillId: skill.id, selfReportedLevel: "ADVANCED" } });
    }
    const filters = { skillIds: [skill.id], jobId: t.jobId };
    const capped = await discoverCandidates(db, t.recruiterId, t.companyId, filters, { page: 1, pageSize: 50 }, "en", 2);
    expect(capped).toMatchObject({ total: 2, truncated: true });
    expect(capped.items).toHaveLength(2);
    const all = await discoverCandidates(db, t.recruiterId, t.companyId, filters, { page: 1, pageSize: 50 }, "en", 3);
    expect(all).toMatchObject({ total: 3, truncated: false });
  });
});
