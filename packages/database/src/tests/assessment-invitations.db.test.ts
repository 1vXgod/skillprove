import { describe, expect, it } from "vitest";
import {
  acceptAssessmentInvitation,
  cancelAssessmentInvitation,
  expireInvitations,
  createAssessmentInvitation,
  declineAssessmentInvitation,
  getCandidateInvitation,
  InvitationError,
  listCandidateInvitations,
  startInvitedAttempt,
} from "../repositories/assessment-invitations";
import {
  discoverableCandidateUserId,
  discoverCandidates,
  DiscoveryError,
  getDiscoveredCandidate,
  listSavedDiscoveredCandidates,
  saveDiscoveredCandidate,
  unsaveDiscoveredCandidate,
} from "../repositories/candidate-discovery";
import { scoreAttempt } from "../repositories/attempt-scoring";
import { startAttempt, submitAttempt } from "../repositories/attempts";
import { anonymizeIdentity } from "../repositories/identity";
import { createCandidate, createObjectiveAssessment, createSkill, createUser, hasNoTestDatabase, useTestDatabase } from "./support";

const DAY = 86_400_000;
const consent = { shown: ["overallScore", "passed", "level", "medal"] };

describe.skipIf(hasNoTestDatabase)("assessment invitations", () => {
  const db = useTestDatabase();

  /** A verified company with an owner, a recruiter and a viewer, and one published objective assessment it owns. */
  async function team(options: { visibility?: "PUBLIC" | "INVITE_ONLY"; verified?: boolean; maxAttempts?: number; extraSkillIds?: string[] } = {}) {
    const owner = await createUser(db);
    const recruiter = await createUser(db);
    const viewer = await createUser(db);
    const company = await db.company.create({
      data: { name: "Teknika", slug: `teknika-${crypto.randomUUID()}`, ...(options.verified === false ? {} : { verificationStatus: "VERIFIED" as const, verifiedAt: new Date() }) },
    });
    await db.companyMember.createMany({
      data: [
        { companyId: company.id, userId: owner.id, role: "OWNER" },
        { companyId: company.id, userId: recruiter.id, role: "RECRUITER" },
        { companyId: company.id, userId: viewer.id, role: "VIEWER" },
      ],
    });
    const skill = await createSkill(db);
    const { assessment, version } = await createObjectiveAssessment(db, { skillId: skill.id, visibility: options.visibility ?? "INVITE_ONLY", maxAttempts: options.maxAttempts ?? 3, extraSkillIds: options.extraSkillIds });
    await db.assessment.update({ where: { id: assessment.id }, data: { ownerType: "COMPANY", ownerCompanyId: company.id } });
    return { company, owner, recruiter, viewer, skill, assessmentId: assessment.id, versionId: version.id };
  }

  async function discoverable() {
    const user = await createCandidate(db);
    const profile = await db.candidateProfile.findUniqueOrThrow({ where: { userId: user.id }, select: { id: true } });
    await db.candidatePrivacySettings.update({ where: { profileId: profile.id }, data: { isDiscoverable: true, visibility: "VERIFIED_COMPANIES" } });
    return Object.assign(user, { profileId: profile.id });
  }

  const reason = (promise: Promise<unknown>) => promise.then(() => "ok", (e: unknown) => (e instanceof InvitationError ? e.reason : String(e)));

  async function answerAll(userId: string, attemptId: string, versionId: string, answers: Record<number, unknown>) {
    const questions = await db.assessmentQuestion.findMany({ where: { assessmentVersionId: versionId }, orderBy: { position: "asc" } });
    await submitAttempt(db, userId, attemptId, Object.fromEntries(questions.map((q) => [q.id, answers[q.position]])));
  }
  const ALL_CORRECT = { 1: "B", 2: false, 3: ["A", "C"] };
  const ONE_CORRECT = { 1: "B", 2: true, 3: ["A"] };

  it("lets owners, admins and recruiters of a verified company invite a discoverable candidate, 14 days by default", async () => {
    const t = await team();
    const candidate = await discoverable();
    const now = new Date();
    const invitation = await createAssessmentInvitation(db, t.recruiter.id, t.company.id, { assessmentId: t.assessmentId, candidateUserId: candidate.id }, now);
    expect(invitation).toMatchObject({ status: "PENDING", assessmentVersionId: t.versionId, passingScore: null, invitedById: t.recruiter.id });
    expect(invitation.deadline.getTime() - now.getTime()).toBe(14 * DAY);
    expect(await db.auditLog.count({ where: { action: "assessment_invitation.created", targetId: invitation.id } })).toBe(1);

    expect(await reason(createAssessmentInvitation(db, t.viewer.id, t.company.id, { assessmentId: t.assessmentId, candidateUserId: (await discoverable()).id }))).toBe("forbidden");
    expect(await reason(createAssessmentInvitation(db, t.owner.id, t.company.id, { assessmentId: t.assessmentId, candidateUserId: (await createCandidate(db)).id }))).toBe("candidate");
    for (const deadlineDays of [2, 31, 2.5]) {
      expect(await reason(createAssessmentInvitation(db, t.owner.id, t.company.id, { assessmentId: t.assessmentId, candidateUserId: (await discoverable()).id, deadlineDays }))).toBe("deadline");
    }
    const other = await team();
    expect(await reason(createAssessmentInvitation(db, t.owner.id, t.company.id, { assessmentId: other.assessmentId, candidateUserId: (await discoverable()).id }))).toBe("assessment");
    const unverified = await team({ verified: false });
    expect(await reason(createAssessmentInvitation(db, unverified.owner.id, unverified.company.id, { assessmentId: unverified.assessmentId, candidateUserId: (await discoverable()).id }))).toBe("company");
  });

  it("allows one open invitation, then waits 30 days after a decline and 7 after an expiry", async () => {
    const t = await team();
    const candidate = await discoverable();
    const invite = (now: Date) => createAssessmentInvitation(db, t.owner.id, t.company.id, { assessmentId: t.assessmentId, candidateUserId: candidate.id, deadlineDays: 3 }, now);
    const t0 = new Date();
    const first = await invite(t0);
    expect(await reason(invite(t0))).toBe("duplicate");

    await declineAssessmentInvitation(db, candidate.id, first.id, t0);
    expect(await reason(invite(new Date(t0.getTime() + 29 * DAY)))).toBe("wait");
    const second = await invite(new Date(t0.getTime() + 31 * DAY));

    // Left until after its deadline, it expires the next time it is read.
    const afterDeadline = new Date(second.deadline.getTime() + 1000);
    expect((await getCandidateInvitation(db, candidate.id, second.id, afterDeadline))?.status).toBe("EXPIRED");
    expect(await reason(invite(new Date(afterDeadline.getTime() + 6 * DAY)))).toBe("wait");
    expect((await invite(new Date(afterDeadline.getTime() + 8 * DAY))).status).toBe("PENDING");
  });

  it("stops a company at 30 invitations in 24 hours", async () => {
    const t = await team();
    const now = new Date();
    for (let i = 0; i < 30; i++) await createAssessmentInvitation(db, t.recruiter.id, t.company.id, { assessmentId: t.assessmentId, candidateUserId: (await discoverable()).id }, now);
    const candidate = await discoverable();
    expect(await reason(createAssessmentInvitation(db, t.recruiter.id, t.company.id, { assessmentId: t.assessmentId, candidateUserId: candidate.id }, now))).toBe("limit");
    expect((await createAssessmentInvitation(db, t.recruiter.id, t.company.id, { assessmentId: t.assessmentId, candidateUserId: candidate.id }, new Date(now.getTime() + 25 * 3_600_000))).status).toBe("PENDING");
  });

  it("expires lazily on read, accept and start, and refuses to start an attempt after the deadline", async () => {
    const t = await team();
    const [a, b, c] = [await discoverable(), await discoverable(), await discoverable()];
    const now = new Date();
    const inviteFor = (userId: string) => createAssessmentInvitation(db, t.owner.id, t.company.id, { assessmentId: t.assessmentId, candidateUserId: userId, deadlineDays: 3 }, now);
    const [ia, ib, ic] = [await inviteFor(a.id), await inviteFor(b.id), await inviteFor(c.id)];
    const late = new Date(now.getTime() + 4 * DAY);

    expect((await listCandidateInvitations(db, a.id, late)).map((i) => i.status)).toEqual(["EXPIRED"]);
    expect(await reason(acceptAssessmentInvitation(db, b.id, ib.id, consent, late))).toBe("expired");
    await acceptAssessmentInvitation(db, c.id, ic.id, consent, now);
    expect(await reason(startInvitedAttempt(db, c.id, ic.id, late))).toBe("expired");
    expect(await db.assessmentAttempt.count({ where: { invitationId: ic.id } })).toBe(0);

    // The database refuses it too, even for an invitation still marked accepted.
    const d = await discoverable();
    const id = await inviteFor(d.id);
    await acceptAssessmentInvitation(db, d.id, id.id, consent, now);
    const rubric = await db.assessmentRubricVersion.findFirstOrThrow({ where: { assessmentVersionId: t.versionId } });
    await expect(
      db.assessmentAttempt.create({ data: { assessmentVersionId: t.versionId, rubricVersionId: rubric.id, candidateUserId: d.id, attemptNumber: 1, startedAt: late, invitationId: id.id } }),
    ).rejects.toThrow(/attempt_invitation_deadline/);
    expect(ia.status).toBe("PENDING");
  });

  it("starts one attempt for an accepted invitation, never past its deadline, and only after accepting", async () => {
    const t = await team();
    const candidate = await discoverable();
    const now = new Date();
    const invitation = await createAssessmentInvitation(db, t.owner.id, t.company.id, { assessmentId: t.assessmentId, candidateUserId: candidate.id, deadlineDays: 3 }, now);
    expect(await reason(startInvitedAttempt(db, candidate.id, invitation.id, now))).toBe("not_accepted");
    expect(await reason(acceptAssessmentInvitation(db, (await discoverable()).id, invitation.id, consent, now))).toBe("not_found");

    const accepted = await acceptAssessmentInvitation(db, candidate.id, invitation.id, consent, now);
    expect(accepted).toMatchObject({ status: "ACCEPTED", consentShown: consent });
    const first = await startInvitedAttempt(db, candidate.id, invitation.id, now);
    expect(first.created).toBe(true);
    expect(await startInvitedAttempt(db, candidate.id, invitation.id, now)).toEqual({ attemptId: first.attemptId, created: false });
    const attempt = await db.assessmentAttempt.findUniqueOrThrow({ where: { id: first.attemptId } });
    expect(attempt.invitationId).toBe(invitation.id);
    expect(attempt.expiresAt!.getTime()).toBeLessThanOrEqual(invitation.deadline.getTime());
    await expect(db.assessmentInvitation.update({ where: { id: invitation.id }, data: { consentShown: { other: true } } })).rejects.toThrow(/invitation_frozen/);
  });

  it("freezes the result when the invited attempt is scored, and a later retake never changes it", async () => {
    const t = await team({ visibility: "PUBLIC" });
    const candidate = await discoverable();
    const invitation = await createAssessmentInvitation(db, t.owner.id, t.company.id, { assessmentId: t.assessmentId, candidateUserId: candidate.id, passingScore: 70 });
    await acceptAssessmentInvitation(db, candidate.id, invitation.id, consent);
    const { attemptId } = await startInvitedAttempt(db, candidate.id, invitation.id);
    await answerAll(candidate.id, attemptId, t.versionId, ALL_CORRECT);
    await scoreAttempt(db, attemptId);

    const frozen = await db.assessmentInvitation.findUniqueOrThrow({ where: { id: invitation.id } });
    expect(frozen).toMatchObject({ status: "COMPLETED", resultPassed: true });
    expect(Number(frozen.resultScore)).toBe(100);
    expect(frozen.completedAt).not.toBeNull();
    expect(frozen.resultSkills).toEqual([expect.objectContaining({ skillId: t.skill.id })]);

    // A worse public retake lowers the verified score, but the invitation keeps its frozen result.
    const retake = await startAttempt(db, candidate.id, t.assessmentId);
    await answerAll(candidate.id, retake.attemptId, t.versionId, ONE_CORRECT);
    await scoreAttempt(db, retake.attemptId);
    const after = await db.assessmentInvitation.findUniqueOrThrow({ where: { id: invitation.id } });
    expect(after.resultScore?.toString()).toBe(frozen.resultScore?.toString());
    expect(after.resultPassed).toBe(true);
    expect(after.resultSkills).toEqual(frozen.resultSkills);
    expect(after.completedAt).toEqual(frozen.completedAt);
    await expect(db.assessmentInvitation.update({ where: { id: invitation.id }, data: { resultScore: 10 } })).rejects.toThrow(/invitation_final/);
  });

  it("does not count the invited attempt toward maxAttempts, and allows exactly one per invitation", async () => {
    const t = await team({ visibility: "PUBLIC", maxAttempts: 1 });
    const candidate = await discoverable();
    // The candidate uses the assessment's only public attempt first.
    const own = await startAttempt(db, candidate.id, t.assessmentId);
    await answerAll(candidate.id, own.attemptId, t.versionId, ONE_CORRECT);
    await scoreAttempt(db, own.attemptId);
    await expect(startAttempt(db, candidate.id, t.assessmentId)).rejects.toMatchObject({ reason: "attempts_exhausted" });

    const invitation = await createAssessmentInvitation(db, t.owner.id, t.company.id, { assessmentId: t.assessmentId, candidateUserId: candidate.id });
    await acceptAssessmentInvitation(db, candidate.id, invitation.id, consent);
    const invited = await startInvitedAttempt(db, candidate.id, invitation.id);
    expect(invited.created).toBe(true);
    // An invited attempt in progress is not offered as a public one, and public attempts stay used up.
    await expect(startAttempt(db, candidate.id, t.assessmentId)).rejects.toMatchObject({ reason: "attempts_exhausted" });
    await answerAll(candidate.id, invited.attemptId, t.versionId, ALL_CORRECT);
    await scoreAttempt(db, invited.attemptId);
    expect((await db.assessmentInvitation.findUniqueOrThrow({ where: { id: invitation.id } })).status).toBe("COMPLETED");

    // A second attempt on the same invitation is refused, by the repository and by the database.
    expect(await reason(startInvitedAttempt(db, candidate.id, invitation.id))).toBe("final");
    const rubric = await db.assessmentRubricVersion.findFirstOrThrow({ where: { assessmentVersionId: t.versionId } });
    await expect(
      db.assessmentAttempt.create({
        data: { assessmentVersionId: t.versionId, rubricVersionId: rubric.id, candidateUserId: candidate.id, attemptNumber: 9, startedAt: new Date(), invitationId: invitation.id },
      }),
    ).rejects.toThrow();
    // Public attempts are still limited by the database too.
    await expect(
      db.assessmentAttempt.create({ data: { assessmentVersionId: t.versionId, rubricVersionId: rubric.id, candidateUserId: candidate.id, attemptNumber: 10, startedAt: new Date() } }),
    ).rejects.toThrow(/maximum attempts exceeded/);
  });

  it("freezes a level and medal per covered skill, with low confidence or no score stored as pending", async () => {
    const extra = await createSkill(db);
    const t = await team({ extraSkillIds: [extra.id] });
    const unrelated = await createSkill(db);
    const candidate = await discoverable();
    const invitation = await createAssessmentInvitation(db, t.owner.id, t.company.id, { assessmentId: t.assessmentId, candidateUserId: candidate.id, passingScore: 50 });
    await acceptAssessmentInvitation(db, candidate.id, invitation.id, consent);
    const { attemptId } = await startInvitedAttempt(db, candidate.id, invitation.id);
    await answerAll(candidate.id, attemptId, t.versionId, ALL_CORRECT);
    await scoreAttempt(db, attemptId);

    const frozen = await db.assessmentInvitation.findUniqueOrThrow({ where: { id: invitation.id } });
    const skills = frozen.resultSkills as { skillId: string; status: string; level: string | null; medal: string | null }[];
    // Only the skills the assessment covers, never another skill the candidate has.
    expect(skills.map((s) => s.skillId).sort()).toEqual([t.skill.id, extra.id].sort());
    expect(skills.some((s) => s.skillId === unrelated.id)).toBe(false);
    const score = await db.verifiedSkillScore.findUniqueOrThrow({ where: { userId_skillId: { userId: candidate.id, skillId: t.skill.id } } });
    const main = skills.find((s) => s.skillId === t.skill.id)!;
    if (Number(score.confidence) < 50) expect(main).toEqual({ skillId: t.skill.id, status: "pending", level: null, medal: null });
    else expect(main).toMatchObject({ status: "verified", level: expect.any(String) });
    // The extra skill has no verified score from this attempt: pending, with no level or medal.
    expect(skills.find((s) => s.skillId === extra.id)).toEqual({ skillId: extra.id, status: "pending", level: null, medal: null });
    expect(frozen).toMatchObject({ status: "COMPLETED", resultPassed: true });
    await expect(db.assessmentInvitation.update({ where: { id: invitation.id }, data: { resultSkills: [] } })).rejects.toThrow(/invitation_final/);
  });

  it("records a fail against the passing score, and no pass or fail without one", async () => {
    const t = await team();
    const [failing, noBar] = [await discoverable(), await discoverable()];
    const run = async (userId: string, passingScore: number | null) => {
      const invitation = await createAssessmentInvitation(db, t.owner.id, t.company.id, { assessmentId: t.assessmentId, candidateUserId: userId, passingScore });
      await acceptAssessmentInvitation(db, userId, invitation.id, consent);
      const { attemptId } = await startInvitedAttempt(db, userId, invitation.id);
      await answerAll(userId, attemptId, t.versionId, ONE_CORRECT);
      await scoreAttempt(db, attemptId);
      return db.assessmentInvitation.findUniqueOrThrow({ where: { id: invitation.id } });
    };
    expect(await run(failing.id, 70)).toMatchObject({ status: "COMPLETED", resultPassed: false });
    expect(await run(noBar.id, null)).toMatchObject({ status: "COMPLETED", resultPassed: null });
  });

  it("makes decline final", async () => {
    const t = await team();
    const candidate = await discoverable();
    const invitation = await createAssessmentInvitation(db, t.owner.id, t.company.id, { assessmentId: t.assessmentId, candidateUserId: candidate.id });
    expect((await declineAssessmentInvitation(db, candidate.id, invitation.id)).status).toBe("DECLINED");
    expect(await reason(acceptAssessmentInvitation(db, candidate.id, invitation.id, consent))).toBe("final");
    await expect(db.assessmentInvitation.update({ where: { id: invitation.id }, data: { status: "ACCEPTED", acceptedAt: new Date(), consentShown: consent } })).rejects.toThrow(/invitation_final/);
  });

  it("saves candidates privately, for verified companies and recruiting roles only, without notifying anyone", async () => {
    const t = await team();
    const candidate = await discoverable();
    const notificationsBefore = await db.notification.count({ where: { userId: candidate.id } });
    await saveDiscoveredCandidate(db, t.recruiter.id, t.company.id, candidate.profileId);
    await saveDiscoveredCandidate(db, t.recruiter.id, t.company.id, candidate.profileId);
    const saved = await listSavedDiscoveredCandidates(db, t.owner.id, t.company.id, undefined, "en");
    expect(saved.items.map((s) => s.candidateUserId)).toEqual([candidate.id]);
    expect(await db.notification.count({ where: { userId: candidate.id } })).toBe(notificationsBefore);
    const why = (p: Promise<unknown>) => p.then(() => "ok", (e: unknown) => (e instanceof DiscoveryError ? e.reason : String(e)));
    expect(await why(saveDiscoveredCandidate(db, t.viewer.id, t.company.id, candidate.profileId))).toBe("forbidden");
    const unverified = await team({ verified: false });
    expect(await why(saveDiscoveredCandidate(db, unverified.owner.id, unverified.company.id, candidate.profileId))).toBe("unverified");
    // The database refuses an unverified company too.
    await expect(db.savedCandidate.create({ data: { companyId: unverified.company.id, candidateUserId: candidate.id } })).rejects.toThrow(/saved_candidate_company/);
    await unsaveDiscoveredCandidate(db, t.recruiter.id, t.company.id, candidate.profileId);
    expect((await listSavedDiscoveredCandidates(db, t.owner.id, t.company.id, undefined, "en")).items).toEqual([]);
  });

  it("refuses a discoverable but private candidate, however the company got their ID", async () => {
    const t = await team();
    const candidate = await discoverable();
    await db.candidatePrivacySettings.update({ where: { profileId: candidate.profileId }, data: { visibility: "PRIVATE" } });
    expect(await reason(createAssessmentInvitation(db, t.owner.id, t.company.id, { assessmentId: t.assessmentId, candidateUserId: candidate.id }))).toBe("candidate");
    await expect(
      db.assessmentInvitation.create({ data: { companyId: t.company.id, assessmentId: t.assessmentId, assessmentVersionId: t.versionId, candidateUserId: candidate.id, deadline: new Date(Date.now() + 14 * DAY) } }),
    ).rejects.toThrow(/invitation_candidate/);
    // Visible to verified companies, all companies or everyone: allowed.
    for (const visibility of ["VERIFIED_COMPANIES", "ALL_COMPANIES", "PUBLIC"] as const) {
      const other = await discoverable();
      await db.candidatePrivacySettings.update({ where: { profileId: other.profileId }, data: { visibility } });
      expect((await createAssessmentInvitation(db, t.owner.id, t.company.id, { assessmentId: t.assessmentId, candidateUserId: other.id })).status).toBe("PENDING");
    }
  });

  it("never treats the company's own active or suspended members as candidates; a removed member can appear again", async () => {
    const t = await team();
    const why = (p: Promise<unknown>) => p.then(() => "ok", (e: unknown) => (e instanceof DiscoveryError ? e.reason : String(e)));
    // Each candidate has a self-reported skill nobody else has, so the search sees only them.
    const skill = await createSkill(db);
    const person = async (status?: "ACTIVE" | "SUSPENDED" | "REMOVED") => {
      const c = await discoverable();
      await db.userSkill.create({ data: { userId: c.id, skillId: skill.id, selfReportedLevel: "ADVANCED" } });
      // Saved while still an outsider, to show the saved list drops them once they join.
      await saveDiscoveredCandidate(db, t.recruiter.id, t.company.id, c.profileId);
      if (status) await db.companyMember.create({ data: { companyId: t.company.id, userId: c.id, role: "VIEWER", status, removedAt: status === "REMOVED" ? new Date() : null } });
      return c;
    };
    const [active, suspended, removed, outsider] = [await person("ACTIVE"), await person("SUSPENDED"), await person("REMOVED"), await person()];
    const visible = [removed.id, outsider.id].sort();

    const found = await discoverCandidates(db, t.recruiter.id, t.company.id, { skillIds: [skill.id] }, { page: 1, pageSize: 50 }, "en");
    expect(found.items.map((i) => i.candidateUserId).sort()).toEqual(visible);
    const saved = await listSavedDiscoveredCandidates(db, t.recruiter.id, t.company.id, undefined, "en");
    expect(saved.items.map((i) => i.candidateUserId).sort()).toEqual(visible);
    for (const member of [active, suspended]) {
      // The same answer as an unknown profile, everywhere.
      expect(await getDiscoveredCandidate(db, t.recruiter.id, t.company.id, member.profileId, undefined, "en")).toBeNull();
      expect(await discoverableCandidateUserId(db, t.company.id, member.profileId)).toBeNull();
      expect(await why(saveDiscoveredCandidate(db, t.recruiter.id, t.company.id, member.profileId))).toBe("not_found");
      expect(await reason(createAssessmentInvitation(db, t.owner.id, t.company.id, { assessmentId: t.assessmentId, candidateUserId: member.id }))).toBe("candidate");
      // The database refuses it too, however the company got the ID.
      await expect(
        db.assessmentInvitation.create({ data: { companyId: t.company.id, assessmentId: t.assessmentId, assessmentVersionId: t.versionId, candidateUserId: member.id, deadline: new Date(Date.now() + 14 * DAY) } }),
      ).rejects.toThrow(/invitation_candidate: a company cannot invite its own members/);
    }
    // The company's existing members (owner, recruiter, viewer) are refused like any other member.
    expect(await reason(createAssessmentInvitation(db, t.owner.id, t.company.id, { assessmentId: t.assessmentId, candidateUserId: t.recruiter.id }))).toBe("candidate");
    // A removed member, and a member of another company, are candidates like anyone else.
    expect(await getDiscoveredCandidate(db, t.recruiter.id, t.company.id, removed.profileId, undefined, "en")).not.toBeNull();
    expect((await createAssessmentInvitation(db, t.owner.id, t.company.id, { assessmentId: t.assessmentId, candidateUserId: removed.id })).status).toBe("PENDING");
    const other = await team();
    expect(await getDiscoveredCandidate(db, other.recruiter.id, other.company.id, active.profileId, undefined, "en")).not.toBeNull();
    expect((await createAssessmentInvitation(db, other.owner.id, other.company.id, { assessmentId: other.assessmentId, candidateUserId: active.id })).status).toBe("PENDING");
  });

  it("leaves an invitation sent before the candidate joined the company to finish normally", async () => {
    const t = await team();
    const candidate = await discoverable();
    const invitation = await createAssessmentInvitation(db, t.owner.id, t.company.id, { assessmentId: t.assessmentId, candidateUserId: candidate.id });
    await db.companyMember.create({ data: { companyId: t.company.id, userId: candidate.id, role: "VIEWER" } });
    expect((await acceptAssessmentInvitation(db, candidate.id, invitation.id, consent)).status).toBe("ACCEPTED");
    const { attemptId } = await startInvitedAttempt(db, candidate.id, invitation.id);
    await answerAll(candidate.id, attemptId, t.versionId, ALL_CORRECT);
    await scoreAttempt(db, attemptId);
    expect((await getCandidateInvitation(db, candidate.id, invitation.id))?.status).toBe("COMPLETED");
  });

  it("lets the company cancel only a pending invitation: final, dated, no wait after it, and the candidate is told", async () => {
    const t = await team();
    const candidate = await discoverable();
    const invitation = await createAssessmentInvitation(db, t.recruiter.id, t.company.id, { assessmentId: t.assessmentId, candidateUserId: candidate.id });
    expect(await reason(cancelAssessmentInvitation(db, t.viewer.id, t.company.id, invitation.id))).toBe("forbidden");
    const other = await team();
    expect(await reason(cancelAssessmentInvitation(db, other.owner.id, other.company.id, invitation.id))).toBe("not_found");
    expect(await reason(cancelAssessmentInvitation(db, other.owner.id, t.company.id, invitation.id))).toBe("forbidden");

    const cancelled = await cancelAssessmentInvitation(db, t.recruiter.id, t.company.id, invitation.id);
    expect(cancelled.status).toBe("CANCELLED");
    expect(cancelled.cancelledAt).not.toBeNull();
    expect(await db.notification.count({ where: { userId: candidate.id, template: "notifications.assessmentInvitationCancelled" } })).toBe(1);
    expect(await reason(acceptAssessmentInvitation(db, candidate.id, invitation.id, consent))).toBe("final");
    expect(await reason(startInvitedAttempt(db, candidate.id, invitation.id))).toBe("final");
    expect(await reason(cancelAssessmentInvitation(db, t.recruiter.id, t.company.id, invitation.id))).toBe("final");
    await expect(db.assessmentInvitation.update({ where: { id: invitation.id }, data: { status: "PENDING" } })).rejects.toThrow(/invitation_final/);
    // No wait after a cancel.
    expect((await createAssessmentInvitation(db, t.recruiter.id, t.company.id, { assessmentId: t.assessmentId, candidateUserId: candidate.id })).status).toBe("PENDING");

    // Once accepted, it cannot be cancelled, by the repository or the database.
    const accepter = await discoverable();
    const accepted = await createAssessmentInvitation(db, t.recruiter.id, t.company.id, { assessmentId: t.assessmentId, candidateUserId: accepter.id });
    await acceptAssessmentInvitation(db, accepter.id, accepted.id, consent);
    expect(await reason(cancelAssessmentInvitation(db, t.recruiter.id, t.company.id, accepted.id))).toBe("final");
    await expect(db.assessmentInvitation.update({ where: { id: accepted.id }, data: { status: "CANCELLED", cancelledAt: new Date() } })).rejects.toThrow(/invitation_transition/);
    // A cancel date only with the cancelled status, and the status only with its date.
    const third = await discoverable();
    const pending = await createAssessmentInvitation(db, t.recruiter.id, t.company.id, { assessmentId: t.assessmentId, candidateUserId: third.id });
    await expect(db.assessmentInvitation.update({ where: { id: pending.id }, data: { cancelledAt: new Date() } })).rejects.toThrow(/invitation_frozen/);
    await expect(db.assessmentInvitation.update({ where: { id: pending.id }, data: { status: "CANCELLED" } })).rejects.toThrow(/status_dates/);
  });

  it("notifies both ways: the candidate on a new invitation, the company's recruiting roles on accept, decline and expiry (once)", async () => {
    const t = await team();
    const recruiting = [t.owner.id, t.recruiter.id];
    const count = (userId: string, template: string) => db.notification.count({ where: { userId, template: `notifications.${template}` } });
    const accepter = await discoverable();
    const decliner = await discoverable();
    const late = await discoverable();
    const a = await createAssessmentInvitation(db, t.owner.id, t.company.id, { assessmentId: t.assessmentId, candidateUserId: accepter.id });
    const d = await createAssessmentInvitation(db, t.owner.id, t.company.id, { assessmentId: t.assessmentId, candidateUserId: decliner.id });
    const now = new Date();
    await createAssessmentInvitation(db, t.owner.id, t.company.id, { assessmentId: t.assessmentId, candidateUserId: late.id, deadlineDays: 3 }, now);
    for (const c of [accepter, decliner, late]) expect(await count(c.id, "assessmentInvitationReceived")).toBe(1);

    await acceptAssessmentInvitation(db, accepter.id, a.id, consent);
    await declineAssessmentInvitation(db, decliner.id, d.id);
    const later = new Date(now.getTime() + 4 * DAY);
    // Expiring twice, even at the same time, notifies once.
    const [first, second] = await Promise.all([expireInvitations(db, { companyId: t.company.id }, later), expireInvitations(db, { companyId: t.company.id }, later)]);
    expect(first + second).toBeGreaterThanOrEqual(1);
    expect(await expireInvitations(db, { companyId: t.company.id }, later)).toBe(0);
    for (const userId of recruiting) {
      expect(await count(userId, "assessmentInvitationAccepted")).toBe(1);
      expect(await count(userId, "assessmentInvitationDeclined")).toBe(1);
      expect(await count(userId, "assessmentInvitationExpired")).toBe(1);
    }
    // Viewers are not told; candidates are never told about an expiry.
    expect(await db.notification.count({ where: { userId: t.viewer.id } })).toBe(0);
    expect(await count(late.id, "assessmentInvitationExpired")).toBe(0);
    const payloads = await db.notification.findMany({ where: { userId: t.owner.id, type: "ASSESSMENT_INVITATION" }, select: { payload: true } });
    for (const { payload } of payloads) expect(Object.keys(payload as object).sort()).toEqual(["companyId", "invitationId"]);
  });

  it("keeps a lazy expiry, and its notification, when the action that found it is refused", async () => {
    const t = await team();
    const now = new Date();
    const later = new Date(now.getTime() + 4 * DAY);
    const cases = [
      (id: string, userId: string) => acceptAssessmentInvitation(db, userId, id, consent, later),
      (id: string, userId: string) => declineAssessmentInvitation(db, userId, id, later),
      (id: string, userId: string) => startInvitedAttempt(db, userId, id, later),
      (id: string) => cancelAssessmentInvitation(db, t.owner.id, t.company.id, id, later),
    ];
    for (const act of cases) {
      const candidate = await discoverable();
      const invitation = await createAssessmentInvitation(db, t.owner.id, t.company.id, { assessmentId: t.assessmentId, candidateUserId: candidate.id, deadlineDays: 3 }, now);
      expect(await reason(act(invitation.id, candidate.id))).toBe("expired");
      expect(await db.assessmentInvitation.findUniqueOrThrow({ where: { id: invitation.id } })).toMatchObject({ status: "EXPIRED", expiredAt: later });
      const told = await db.notification.findMany({ where: { userId: t.owner.id, template: "notifications.assessmentInvitationExpired" } });
      expect(told.filter((n) => (n.payload as { invitationId: string }).invitationId === invitation.id)).toHaveLength(1);
    }
    // Inviting again right after an expiry: refused with the wait, and the expiry stays.
    const candidate = await discoverable();
    const first = await createAssessmentInvitation(db, t.owner.id, t.company.id, { assessmentId: t.assessmentId, candidateUserId: candidate.id, deadlineDays: 3 }, now);
    const refused = await createAssessmentInvitation(db, t.owner.id, t.company.id, { assessmentId: t.assessmentId, candidateUserId: candidate.id }, later).catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(InvitationError);
    expect(refused).toMatchObject({ reason: "wait", waitUntil: new Date(later.getTime() + 7 * DAY) });
    expect((await db.assessmentInvitation.findUniqueOrThrow({ where: { id: first.id } })).status).toBe("EXPIRED");
  });

  it("deletes the candidate's invitations and saved entries with the account, keeping their attempts", async () => {
    const t = await team();
    const subject = `user_${crypto.randomUUID().replaceAll("-", "")}`;
    const candidate = await db.user.create({ data: { authSubject: subject, email: `${subject}@test.invalid` } });
    const profile = await db.candidateProfile.create({ data: { userId: candidate.id, fullName: "Test", privacySettings: { create: { isDiscoverable: true, visibility: "VERIFIED_COMPANIES" } } }, select: { id: true } });
    const invitation = await createAssessmentInvitation(db, t.owner.id, t.company.id, { assessmentId: t.assessmentId, candidateUserId: candidate.id });
    await acceptAssessmentInvitation(db, candidate.id, invitation.id, consent);
    const { attemptId } = await startInvitedAttempt(db, candidate.id, invitation.id);
    await saveDiscoveredCandidate(db, t.owner.id, t.company.id, profile.id);

    expect(await anonymizeIdentity(db, subject)).not.toBeNull();
    expect(await db.assessmentInvitation.count({ where: { candidateUserId: candidate.id } })).toBe(0);
    expect(await db.savedCandidate.count({ where: { candidateUserId: candidate.id } })).toBe(0);
    expect((await db.assessmentAttempt.findUniqueOrThrow({ where: { id: attemptId } })).invitationId).toBeNull();
  });
});
