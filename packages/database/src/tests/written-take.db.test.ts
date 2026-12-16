import { afterEach, describe, expect, it, vi } from "vitest";
import { acceptAssessmentInvitation, createAssessmentInvitation, InvitationError, startInvitedAttempt } from "../repositories/assessment-invitations";
import { AttemptDataError } from "../repositories/attempt-errors";
import { scoreAttempt } from "../repositories/attempt-scoring";
import { getAttemptResult, getCandidateAttempt, listTakeableAssessments, startAttempt, submitAttempt } from "../repositories/attempts";
import { takeableAssessmentsForSkills } from "../repositories/job-feed";
import { createCandidate, createObjectiveAssessment, createSkill, createUser, hasNoTestDatabase, SECRET, useTestDatabase } from "./support";

/*
 * Milestone 13, slice 3: taking short answer and scenario questions, behind WRITTEN_ANSWERS_TAKEABLE.
 */
describe.skipIf(hasNoTestDatabase)("taking written questions", () => {
  const db = useTestDatabase();
  const switchOn = () => vi.stubEnv("WRITTEN_ANSWERS_TAKEABLE", "true");
  const switchOff = () => vi.stubEnv("WRITTEN_ANSWERS_TAKEABLE", "false");
  afterEach(() => vi.unstubAllEnvs());

  const attemptReason = (promise: Promise<unknown>) =>
    promise.then(
      () => "ok",
      (error: unknown) => (error instanceof AttemptDataError ? `${error.reason}${error.questionId ? `:${error.questionId}` : ""}` : String(error)),
    );
  const invitationReason = (promise: Promise<unknown>) => promise.then(() => "ok", (e: unknown) => (e instanceof InvitationError ? e.reason : String(e)));

  /** A verified company with a recruiter, and a company-owned assessment with written questions. */
  async function companyWithWritten(options: { visibility?: "PUBLIC" | "INVITE_ONLY"; objective?: boolean; written?: ("short_answer" | "scenario")[] } = {}) {
    const recruiter = await createUser(db);
    const company = await db.company.create({
      data: { name: "Teknika", slug: `teknika-${crypto.randomUUID()}`, verificationStatus: "VERIFIED", verifiedAt: new Date() },
    });
    await db.companyMember.create({ data: { companyId: company.id, userId: recruiter.id, role: "RECRUITER" } });
    const skill = await createSkill(db);
    const created = await createObjectiveAssessment(db, {
      skillId: skill.id,
      ownerCompanyId: company.id,
      visibility: options.visibility ?? "PUBLIC",
      objective: options.objective,
      written: options.written ?? ["short_answer", "scenario"],
    });
    return { company, recruiter, skill, ...created };
  }

  async function discoverable() {
    const user = await createCandidate(db);
    const profile = await db.candidateProfile.findUniqueOrThrow({ where: { userId: user.id }, select: { id: true } });
    await db.candidatePrivacySettings.update({ where: { profileId: profile.id }, data: { isDiscoverable: true, visibility: "VERIFIED_COMPANIES" } });
    return user;
  }

  const questionsOf = (versionId: string) => db.assessmentQuestion.findMany({ where: { assessmentVersionId: versionId }, orderBy: { position: "asc" } });

  describe("the WRITTEN_ANSWERS_TAKEABLE switch", () => {
    it("list: not takeable when off, takeable when on, with who reads the answers", async () => {
      const [user, t] = [await createCandidate(db), await companyWithWritten()];
      switchOff();
      expect((await listTakeableAssessments(db, user.id, "en")).map((a) => a.assessmentId)).not.toContain(t.assessment.id);
      switchOn();
      const listed = (await listTakeableAssessments(db, user.id, "en")).find((a) => a.assessmentId === t.assessment.id);
      expect(listed).toMatchObject({ questionCount: 5, writtenQuestionCount: 2, ownerCompanyName: "Teknika" });
    });

    it("start: not takeable when off, takeable when on", async () => {
      const [user, t] = [await createCandidate(db), await companyWithWritten()];
      switchOff();
      expect(await attemptReason(startAttempt(db, user.id, t.assessment.id))).toBe("not_found");
      switchOn();
      expect((await startAttempt(db, user.id, t.assessment.id)).created).toBe(true);
    });

    it("invitations: cannot be sent or started when off; can when on", async () => {
      const t = await companyWithWritten({ visibility: "INVITE_ONLY" });
      const candidate = await discoverable();
      switchOff();
      expect(await invitationReason(createAssessmentInvitation(db, t.recruiter.id, t.company.id, { assessmentId: t.assessment.id, candidateUserId: candidate.id }))).toBe("assessment");
      switchOn();
      const invitation = await createAssessmentInvitation(db, t.recruiter.id, t.company.id, { assessmentId: t.assessment.id, candidateUserId: candidate.id });
      await acceptAssessmentInvitation(db, candidate.id, invitation.id, {});
      // Turned off after the invitation was accepted: it cannot be started until it is on again.
      switchOff();
      expect(await invitationReason(startInvitedAttempt(db, candidate.id, invitation.id))).toBe("assessment");
      switchOn();
      expect((await startInvitedAttempt(db, candidate.id, invitation.id)).created).toBe(true);
    });

    it("job feed: no link to it when off, a link when on", async () => {
      const [user, t] = [await createCandidate(db), await companyWithWritten()];
      switchOff();
      expect((await takeableAssessmentsForSkills(db, user.id, [t.skill.id])).get(t.skill.id)).toBeUndefined();
      switchOn();
      expect((await takeableAssessmentsForSkills(db, user.id, [t.skill.id])).get(t.skill.id)).toMatchObject({ assessmentId: t.assessment.id });
    });

    it("never makes written questions takeable in platform assessments, nor practical tasks anywhere", async () => {
      switchOn();
      const [user, skill] = [await createCandidate(db), await createSkill(db)];
      const platform = await createObjectiveAssessment(db, { skillId: skill.id, written: ["short_answer"] });
      const company = await db.company.create({ data: { name: "Other", slug: `other-${crypto.randomUUID()}` } });
      const practical = await createObjectiveAssessment(db, { skillId: skill.id, ownerCompanyId: company.id, withWrittenQuestion: true });
      const objectiveOnly = await createObjectiveAssessment(db, { skillId: skill.id });
      const ids = (await listTakeableAssessments(db, user.id, "en")).map((a) => a.assessmentId);
      expect(ids).not.toContain(platform.assessment.id);
      expect(ids).not.toContain(practical.assessment.id);
      expect(ids).toContain(objectiveOnly.assessment.id);
    });
  });

  it("shows written questions with their limits and never their expected criteria", async () => {
    switchOn();
    const [user, t] = [await createCandidate(db), await companyWithWritten()];
    const { attemptId } = await startAttempt(db, user.id, t.assessment.id);
    const attempt = await getCandidateAttempt(db, user.id, attemptId);
    const written = attempt!.questions.filter((q) => q.kind === "short_answer" || q.kind === "scenario");
    expect(written).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: "short_answer", prompt: "Explain an index.", maxChars: 1500 }),
        expect.objectContaining({ kind: "scenario", scenario: "A customer is waiting.", prompt: "Write your reply.", maxChars: 4000 }),
      ]),
    );
    expect(JSON.stringify(attempt)).not.toContain(SECRET);
  });

  describe("submitting written answers", () => {
    async function started(options: Parameters<typeof companyWithWritten>[0] = {}) {
      switchOn();
      const [user, t] = [await createCandidate(db), await companyWithWritten(options)];
      const { attemptId } = await startAttempt(db, user.id, t.assessment.id);
      const questions = await questionsOf(t.version.id);
      const id = (kind: string) => questions.find((q) => (q.options as { kind?: string }).kind === kind)!.id;
      return { user, t, attemptId, short: id("short_answer"), scenario: id("scenario"), tf: id("true_false") };
    }
    const stored = async (attemptId: string) =>
      (await db.assessmentSubmission.findFirstOrThrow({ where: { attemptId }, select: { responses: true } })).responses as Record<string, unknown>;

    it("stores the cleaned text and drops a blank answer, so it counts as unanswered", async () => {
      const s = await started();
      await submitAttempt(db, s.user.id, s.attemptId, { [s.short]: "  Add an index​ on customer_id. \n", [s.scenario]: " \n\t ", [s.tf]: false });
      expect(await stored(s.attemptId)).toEqual({ [s.short]: "Add an index on customer_id.", [s.tf]: false });
    });

    it("accepts exactly the limit, counted after cleaning, including Albanian letters", async () => {
      const s = await started();
      const short = "ë".repeat(1500);
      const scenario = `  ${"Ç".repeat(4000)}  `;
      expect(await attemptReason(submitAttempt(db, s.user.id, s.attemptId, { [s.short]: short, [s.scenario]: scenario }))).toBe("ok");
      expect(await stored(s.attemptId)).toEqual({ [s.short]: short, [s.scenario]: "Ç".repeat(4000) });
    });

    it("refuses text over the limit and anything but text for a written question, naming the question, and stores nothing", async () => {
      const s = await started();
      expect(await attemptReason(submitAttempt(db, s.user.id, s.attemptId, { [s.short]: "x".repeat(1501) }))).toBe(`answer_too_long:${s.short}`);
      expect(await attemptReason(submitAttempt(db, s.user.id, s.attemptId, { [s.scenario]: "x".repeat(4001) }))).toBe(`answer_too_long:${s.scenario}`);
      expect(await attemptReason(submitAttempt(db, s.user.id, s.attemptId, { [s.short]: ["A"] }))).toBe(`invalid_answer:${s.short}`);
      expect(await attemptReason(submitAttempt(db, s.user.id, s.attemptId, { [s.short]: true }))).toBe(`invalid_answer:${s.short}`);
      expect(await db.assessmentSubmission.count({ where: { attemptId: s.attemptId } })).toBe(0);
    });
  });

  describe("scoring and the result", () => {
    it("scores only the objective part, feeds verified scores, and does not freeze an invitation's result", async () => {
      switchOn();
      const t = await companyWithWritten({ visibility: "INVITE_ONLY" });
      const candidate = await discoverable();
      const invitation = await createAssessmentInvitation(db, t.recruiter.id, t.company.id, { assessmentId: t.assessment.id, candidateUserId: candidate.id });
      await acceptAssessmentInvitation(db, candidate.id, invitation.id, {});
      const { attemptId } = await startInvitedAttempt(db, candidate.id, invitation.id);
      const questions = await questionsOf(t.version.id);
      const answers: Record<number, unknown> = { 1: "B", 2: false, 3: ["A", "C"], 4: "Indexes slow writes.", 5: "" };
      await submitAttempt(db, candidate.id, attemptId, Object.fromEntries(questions.map((q) => [q.id, answers[q.position]])));

      expect(await scoreAttempt(db, attemptId)).toMatchObject({ status: "COMPLETED", created: true });
      const evaluation = await db.evaluation.findFirstOrThrow({ where: { attemptId, evaluatorType: "AUTOMATIC" }, include: { skillResults: true } });
      expect(Number(evaluation.overallScore)).toBe(100);
      expect(evaluation.skillResults).toEqual([expect.objectContaining({ questionCount: 3, answeredCount: 3, correctCount: 3 })]);
      expect(await db.verifiedSkillScore.count({ where: { userId: candidate.id, skillId: t.skill.id } })).toBe(1);
      // Frozen only after the written answers are reviewed (slice 5).
      expect((await db.assessmentInvitation.findUniqueOrThrow({ where: { id: invitation.id } })).status).toBe("ACCEPTED");

      const { result, retryScoring } = await getAttemptResult(db, candidate.id, attemptId, "en");
      expect(result).toMatchObject({ state: "awaitingReview", percent: null, skills: [], scoredAt: null, written: { questionCount: 2, answeredCount: 1 }, companyName: "Teknika" });
      expect(retryScoring).toBe(false);
    });

    it("gives an attempt with only written questions no automatic evaluation, and never retries scoring it", async () => {
      switchOn();
      const user = await createCandidate(db);
      const t = await companyWithWritten({ objective: false });
      const { attemptId } = await startAttempt(db, user.id, t.assessment.id);
      const [short] = await questionsOf(t.version.id);
      await submitAttempt(db, user.id, attemptId, { [short!.id]: "An answer." });
      expect(await scoreAttempt(db, attemptId)).toBeNull();
      expect(await db.evaluation.count({ where: { attemptId } })).toBe(0);
      // Long after submit, an objective attempt would be scored again; this one has nothing to score.
      await db.assessmentAttempt.update({ where: { id: attemptId }, data: { submittedAt: new Date(Date.now() - 3_600_000) } });
      const { result, retryScoring } = await getAttemptResult(db, user.id, attemptId, "en");
      expect(result).toMatchObject({ state: "awaitingReview", written: { questionCount: 2, answeredCount: 1 }, companyName: null });
      expect(retryScoring).toBe(false);
    });
  });
});
