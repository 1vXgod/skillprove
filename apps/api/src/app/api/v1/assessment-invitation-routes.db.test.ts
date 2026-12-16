import { createSign, generateKeyPairSync, randomUUID } from "node:crypto";
import { encodeQuestion } from "@skillprove/assessment-engine";
import { auditInvitationResultRead, createPrismaClient, scoreAttempt, type PrismaClient } from "@skillprove/database";
import {
  applicantDetailSchema,
  applyPreviewSchema,
  candidateAttemptSchema,
  companyAssessmentInvitationDetailSchema,
  companyAssessmentInvitationListSchema,
  companyAssessmentInvitationSchema,
  myAssessmentInvitationDetailSchema,
  myAssessmentInvitationListSchema,
  myApplicationSchema,
  nextStepsSchema,
  questionContentSchema,
} from "@skillprove/validation";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { resetClerkForTests } from "../../../lib/auth/clerk";
import { GET as companyOneRoute } from "./companies/[companyId]/assessment-invitations/[invitationId]/route";
import { POST as startPublicRoute } from "./me/assessments/[assessmentId]/attempts/route";
import { POST as submitRoute } from "./me/attempts/[attemptId]/submit/route";
import { POST as cancelRoute } from "./companies/[companyId]/assessment-invitations/[invitationId]/cancel/route";
import { GET as companyListRoute, POST as inviteRoute } from "./companies/[companyId]/assessment-invitations/route";
import { GET as applicationRoute } from "./companies/[companyId]/applications/[applicationId]/route";
import { GET as previewApplyRoute, POST as applyRoute } from "./jobs/[jobId]/apply/route";
import { POST as acceptRoute } from "./me/assessment-invitations/[invitationId]/accept/route";
import { POST as declineRoute } from "./me/assessment-invitations/[invitationId]/decline/route";
import { GET as myOneRoute } from "./me/assessment-invitations/[invitationId]/route";
import { POST as startRoute } from "./me/assessment-invitations/[invitationId]/start/route";
import { GET as myListRoute } from "./me/assessment-invitations/route";
import { GET as myNotificationsRoute } from "./me/notifications/route";
import { GET as attemptRoute } from "./me/attempts/[attemptId]/route";
import { GET as nextStepsRoute } from "./me/next-steps/route";

/**
 * Assessment invitations (M12 slice 3) with the real route handlers, guards, Clerk token
 * verification and repositories, against a local database. Times in the past are made by inserting
 * rows with an earlier creation time, which the database rules allow; nothing changes a deadline.
 * Only localhost databases.
 */
const url = process.env.TEST_DATABASE_URL;
const isLocal = (() => {
  if (!url) return false;
  const host = new URL(url).hostname;
  if (!["localhost", "127.0.0.1", "[::1]"].includes(host)) {
    throw new Error("Refusing to run API database tests against a non-local database. See docs/database.md.");
  }
  return true;
})();

const holder = vi.hoisted(() => ({ db: null as PrismaClient | null, background: [] as (() => Promise<void>)[] }));
vi.mock("../../../lib/db", () => ({ getDb: () => holder.db }));
// Scoring after submit is collected and run explicitly, so the test controls when it happens.
vi.mock("../../../lib/background", () => ({
  runInBackground: (task: () => Promise<void>) => {
    holder.background.push(task);
  },
}));

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const ISSUER = "https://test-instance.clerk.accounts.dev";
const DAY = 86_400_000;

const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
function tokenFor(subject: string) {
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${encode({ alg: "RS256", typ: "JWT", kid: "k" })}.${encode({ iss: ISSUER, sub: subject, sid: "sess", iat: now - 5, nbf: now - 5, exp: now + 120 })}`;
  return `${unsigned}.${createSign("RSA-SHA256").update(unsigned).sign(privateKey).toString("base64url")}`;
}

type Handler = (request: Request, context: never) => Promise<Response>;

async function call(handler: Handler, options: { token?: string; method?: string; body?: unknown; params?: Record<string, string>; query?: Record<string, string> } = {}) {
  const search = options.query ? `?${new URLSearchParams(options.query).toString()}` : "";
  const request = new Request(`http://localhost:4000/api/v1/test${search}`, {
    method: options.method ?? "GET",
    headers: { ...(options.token ? { authorization: `Bearer ${options.token}` } : {}), "content-type": "application/json" },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const response = await handler(request, { params: Promise.resolve(options.params ?? {}) } as never);
  return { status: response.status, body: (await response.json()) as { success: boolean; data?: unknown; error?: { code: string; details?: { waitUntil?: string } } } };
}

const savedEnv = { ...process.env };

describe.skipIf(!isLocal)("assessment invitation API routes", () => {
  beforeAll(() => {
    process.env.CLERK_SECRET_KEY = "test-only-not-a-real-secret";
    process.env.CLERK_PUBLISHABLE_KEY = `pk_test_${Buffer.from("test-instance.clerk.accounts.dev$").toString("base64")}`;
    process.env.CLERK_JWT_KEY = publicKey.export({ type: "spki", format: "pem" }).toString();
    process.env.CORS_ALLOWED_ORIGINS = "http://localhost:3000";
    resetClerkForTests();
    holder.db = createPrismaClient(url ?? "");
  });
  afterAll(async () => {
    await holder.db?.$disconnect();
    process.env = savedEnv;
    resetClerkForTests();
  });

  const db = () => {
    if (!holder.db) throw new Error("No test database.");
    return holder.db;
  };

  async function signedInUser() {
    const subject = `user_${randomUUID().replaceAll("-", "")}`;
    const user = await db().user.create({ data: { authSubject: subject, email: `${randomUUID()}@test.invalid` } });
    return { user, token: tokenFor(subject) };
  }

  /** A published, invite-only objective assessment owned by the company, covering one skill. */
  async function companyAssessment(companyId: string, visibility: "INVITE_ONLY" | "PUBLIC" = "INVITE_ONLY") {
    const category = await db().skillCategory.create({ data: { slug: `category-${randomUUID()}` } });
    const skill = await db().skill.create({ data: { slug: `skill-${randomUUID()}`, categoryId: category.id, translations: { create: { locale: "en", name: "Test skill" } } } });
    const assessment = await db().assessment.create({ data: { ownerType: "COMPANY", ownerCompanyId: companyId, visibility } });
    const version = await db().assessmentVersion.create({
      data: {
        assessmentId: assessment.id,
        version: 1,
        title: "Invited assessment",
        format: "MULTIPLE_CHOICE",
        difficulty: "BEGINNER",
        maxAttempts: 1,
        durationMinutes: 10,
        questions: {
          create: [{ kind: "multiple_choice", prompt: "Pick B.", choices: [{ id: "A", text: "A" }, { id: "B", text: "B" }], correctChoiceId: "B" }].map((question, i) => {
            const row = encodeQuestion(questionContentSchema.parse({ ...question, skillId: skill.id, difficulty: "BEGINNER", estimatedMinutes: 1, explanation: "Because." }));
            return {
              position: i + 1,
              type: "SINGLE_CHOICE" as const,
              prompt: row.prompt,
              options: row.options as object,
              answerKey: row.answerKey as object,
              explanation: row.explanation,
              skillId: row.skillId,
              difficulty: "BEGINNER" as const,
              estimatedMinutes: row.estimatedMinutes,
            };
          }),
        },
        skills: { create: { skillId: skill.id, weight: 100 } },
      },
    });
    const rubric = await db().assessmentRubricVersion.create({
      data: { assessmentVersionId: version.id, version: 1, criteria: { create: { key: "correctness", title: "Correctness", weight: 100 } } },
    });
    await db().assessmentRubricVersion.update({ where: { id: rubric.id }, data: { publishedAt: new Date() } });
    await db().assessmentVersion.update({ where: { id: version.id }, data: { status: "PUBLISHED", publishedAt: new Date() } });
    return { assessmentId: assessment.id, versionId: version.id, skillId: skill.id };
  }

  /** A company (verified unless asked) with one member of each role and one assessment of its own. */
  async function team(options: { verified?: boolean; visibility?: "INVITE_ONLY" | "PUBLIC" } = {}) {
    const company = await db().company.create({
      data: { name: "Teknika", slug: `teknika-${randomUUID()}`, ...(options.verified === false ? {} : { verificationStatus: "VERIFIED" as const, verifiedAt: new Date() }) },
    });
    const member = async (role: "OWNER" | "ADMIN" | "RECRUITER" | "REVIEWER" | "VIEWER") => {
      const signedIn = await signedInUser();
      await db().companyMember.create({ data: { companyId: company.id, userId: signedIn.user.id, role } });
      return signedIn;
    };
    const roles = { owner: await member("OWNER"), admin: await member("ADMIN"), recruiter: await member("RECRUITER"), reviewer: await member("REVIEWER"), viewer: await member("VIEWER") };
    return { companyId: company.id, ...roles, ...(await companyAssessment(company.id, options.visibility)) };
  }

  type CandidateOptions = { discoverable?: boolean; visibility?: "PRIVATE" | "VERIFIED_COMPANIES" | "ALL_COMPANIES" | "PUBLIC"; suspended?: boolean };
  async function candidate(options: CandidateOptions = {}) {
    const signedIn = await signedInUser();
    const profile = await db().candidateProfile.create({
      data: {
        userId: signedIn.user.id,
        fullName: "Arta Krasniqi",
        privacySettings: { create: { isDiscoverable: options.discoverable ?? true, visibility: options.visibility ?? "VERIFIED_COMPANIES" } },
        availability: { create: { workModes: ["ONSITE"], employmentTypes: ["FULL_TIME"] } },
      },
    });
    if (options.suspended) await db().user.update({ where: { id: signedIn.user.id }, data: { status: "SUSPENDED" } });
    return { ...signedIn, profileId: profile.id };
  }

  const invite = (token: string, companyId: string, body: Record<string, unknown>) => call(inviteRoute, { token, method: "POST", params: { companyId }, body });
  const invitationOf = (response: { body: { data?: unknown } }) => companyAssessmentInvitationSchema.parse(response.body.data);
  const notifications = (userId: string, template: string) => db().notification.findMany({ where: { userId, template: `notifications.${template}` } });

  /** An invitation created in the past, straight in the database (the rules allow an earlier creation time). */
  async function pastInvitation(t: { companyId: string; assessmentId: string; versionId: string }, candidateUserId: string, createdDaysAgo: number, deadlineDays: number) {
    const createdAt = new Date(Date.now() - createdDaysAgo * DAY);
    return db().assessmentInvitation.create({
      data: { companyId: t.companyId, assessmentId: t.assessmentId, assessmentVersionId: t.versionId, candidateUserId, createdAt, deadline: new Date(createdAt.getTime() + deadlineDays * DAY) },
    });
  }

  it("lets owners, admins and recruiters of a verified company invite, 14 days by default, and notifies the candidate", async () => {
    const t = await team();
    for (const inviter of [t.owner, t.admin, t.recruiter]) {
      const c = await candidate();
      const response = await invite(inviter.token, t.companyId, { assessmentId: t.assessmentId, profileId: c.profileId });
      expect(response.status).toBe(201);
      const created = invitationOf(response);
      expect(created).toMatchObject({ status: "PENDING", passingScore: null, assessment: { id: t.assessmentId, title: "Invited assessment" }, candidate: { profileId: c.profileId, fullName: "Arta Krasniqi" } });
      expect(Math.round((Date.parse(created.deadline) - Date.parse(created.createdAt)) / DAY)).toBe(14);
      const sent = await notifications(c.user.id, "assessmentInvitationReceived");
      expect(sent).toHaveLength(1);
      expect(sent[0]).toMatchObject({ type: "ASSESSMENT_INVITATION", payload: { invitationId: created.id } });
      expect(await db().auditLog.count({ where: { action: "assessment_invitation.created", targetId: created.id } })).toBe(1);
    }
    const c = await candidate();
    for (const refused of [t.reviewer, t.viewer]) expect((await invite(refused.token, t.companyId, { assessmentId: t.assessmentId, profileId: c.profileId })).status).toBe(403);
    const other = await team();
    expect((await invite(other.owner.token, t.companyId, { assessmentId: t.assessmentId, profileId: c.profileId })).status).toBe(403);
    expect((await invite("", t.companyId, { assessmentId: t.assessmentId, profileId: c.profileId })).status).toBe(401);
    const unverified = await team({ verified: false });
    expect((await invite(unverified.owner.token, unverified.companyId, { assessmentId: unverified.assessmentId, profileId: c.profileId })).body.error?.code).toBe("COMPANY_UNVERIFIED");
    // Only the company's own published assessment: another company's is 404.
    expect((await invite(t.owner.token, t.companyId, { assessmentId: other.assessmentId, profileId: c.profileId })).status).toBe(404);
    // Deadline and passing score bounds.
    for (const body of [{ deadlineDays: 2 }, { deadlineDays: 31 }, { deadlineDays: 2.5 }, { passingScore: 101 }, { passingScore: -1 }]) {
      expect((await invite(t.owner.token, t.companyId, { assessmentId: t.assessmentId, profileId: c.profileId, ...body })).status).toBe(400);
    }
    const custom = invitationOf(await invite(t.owner.token, t.companyId, { assessmentId: t.assessmentId, profileId: c.profileId, deadlineDays: 3, passingScore: 70 }));
    expect(custom.passingScore).toBe(70);
  });

  it("gives the same 404 for anyone the company may not invite, including a private candidate whose IDs it learned from an application", async () => {
    const t = await team();
    const refused = [await candidate({ discoverable: false }), await candidate({ visibility: "PRIVATE" }), await candidate({ suspended: true })];
    for (const c of refused) expect((await invite(t.owner.token, t.companyId, { assessmentId: t.assessmentId, profileId: c.profileId })).status).toBe(404);
    // The company's own active or suspended members, even when discoverable.
    for (const status of ["ACTIVE", "SUSPENDED"] as const) {
      const member = await candidate();
      await db().companyMember.create({ data: { companyId: t.companyId, userId: member.user.id, role: "RECRUITER", status } });
      expect((await invite(t.owner.token, t.companyId, { assessmentId: t.assessmentId, profileId: member.profileId })).status).toBe(404);
    }
    expect((await invite(t.owner.token, t.companyId, { assessmentId: t.assessmentId, profileId: randomUUID() })).status).toBe(404);

    // A discoverable but private candidate applies to the company's job; the company now holds their profile ID.
    const category = await db().skillCategory.create({ data: { slug: `test-${randomUUID()}` } });
    const jobSkill = await db().skill.create({ data: { slug: `test-${randomUUID()}`, categoryId: category.id } });
    const job = await db().jobPost.create({
      data: { companyId: t.companyId, title: "Backend developer", description: "Build our API.", workMode: "REMOTE", employmentType: "FULL_TIME", language: "en", skills: { create: [{ skillId: jobSkill.id, isRequired: true, minimumLevel: "BEGINNER" }] } },
    });
    await db().jobPost.update({ where: { id: job.id }, data: { status: "OPEN", publishedAt: new Date() } });
    const applicant = await candidate({ visibility: "PRIVATE" });
    const preview = applyPreviewSchema.parse((await call(previewApplyRoute, { token: applicant.token, params: { jobId: job.id } })).body.data);
    const applied = myApplicationSchema.parse((await call(applyRoute, { token: applicant.token, method: "POST", params: { jobId: job.id }, body: { confirm: true, previewId: preview.previewId } })).body.data);
    const seen = applicantDetailSchema.parse((await call(applicationRoute, { token: t.recruiter.token, params: { companyId: t.companyId, applicationId: applied.id } })).body.data);
    expect(seen.shared?.profile.id).toBe(applicant.profileId);

    const response = await invite(t.recruiter.token, t.companyId, { assessmentId: t.assessmentId, profileId: seen.shared!.profile.id });
    expect(response.status).toBe(404);
    // And the database refuses it directly too, by user ID.
    await expect(
      db().assessmentInvitation.create({ data: { companyId: t.companyId, assessmentId: t.assessmentId, assessmentVersionId: t.versionId, candidateUserId: applicant.user.id, deadline: new Date(Date.now() + 14 * DAY) } }),
    ).rejects.toThrow(/invitation_candidate/);
    expect(await db().assessmentInvitation.count({ where: { candidateUserId: applicant.user.id } })).toBe(0);
    expect(await notifications(applicant.user.id, "assessmentInvitationReceived")).toHaveLength(0);
  });

  it("allows one open invitation, then waits 30 days after a decline and 7 after an expiry, but not after a cancel", async () => {
    const t = await team();
    const c = await candidate();
    const body = { assessmentId: t.assessmentId, profileId: c.profileId };
    expect((await invite(t.owner.token, t.companyId, body)).status).toBe(201);
    expect((await invite(t.owner.token, t.companyId, body)).body.error?.code).toBe("INVITATION_OPEN");

    const declined = await candidate();
    const d = await pastInvitation(t, declined.user.id, 2, 14);
    const declinedAt = new Date(Date.now() - DAY);
    await db().assessmentInvitation.update({ where: { id: d.id }, data: { status: "DECLINED", declinedAt } });
    const afterDecline = await invite(t.owner.token, t.companyId, { assessmentId: t.assessmentId, profileId: declined.profileId });
    expect(afterDecline).toMatchObject({ status: 409, body: { error: { code: "INVITATION_WAIT" } } });
    // The wait ends exactly 30 days after the decline.
    expect(afterDecline.body.error?.details?.waitUntil).toBe(new Date(declinedAt.getTime() + 30 * DAY).toISOString());

    const expired = await candidate();
    const e = await pastInvitation(t, expired.user.id, 10, 9);
    // The overdue invitation expires on the way, and the 7-day wait starts then.
    const afterExpiry = await invite(t.owner.token, t.companyId, { assessmentId: t.assessmentId, profileId: expired.profileId });
    expect(afterExpiry).toMatchObject({ status: 409, body: { error: { code: "INVITATION_WAIT" } } });
    const expiredAt = (await db().assessmentInvitation.findUniqueOrThrow({ where: { id: e.id } })).expiredAt!;
    expect(afterExpiry.body.error?.details?.waitUntil).toBe(new Date(expiredAt.getTime() + 7 * DAY).toISOString());
    // An open invitation is not a wait: no date.
    expect((await invite(t.owner.token, t.companyId, body)).body.error?.details).toBeUndefined();

    const cancelled = await candidate();
    const first = invitationOf(await invite(t.owner.token, t.companyId, { assessmentId: t.assessmentId, profileId: cancelled.profileId }));
    expect((await call(cancelRoute, { token: t.owner.token, method: "POST", params: { companyId: t.companyId, invitationId: first.id } })).status).toBe(200);
    expect((await invite(t.owner.token, t.companyId, { assessmentId: t.assessmentId, profileId: cancelled.profileId })).status).toBe(201);
  });

  it("refuses the 31st invitation in 24 hours with RATE_LIMITED, counting cancelled ones, without affecting another company", async () => {
    const t = await team();
    const other = await team();
    const candidates = [];
    for (let i = 0; i < 31; i++) candidates.push(await candidate());
    for (const c of candidates.slice(0, 29)) await pastInvitation(t, c.user.id, 0.5, 14);
    // The 30th is sent and then cancelled: it still counts.
    const thirtieth = invitationOf(await invite(t.owner.token, t.companyId, { assessmentId: t.assessmentId, profileId: candidates[29]!.profileId }));
    await call(cancelRoute, { token: t.owner.token, method: "POST", params: { companyId: t.companyId, invitationId: thirtieth.id } });
    const refused = await invite(t.owner.token, t.companyId, { assessmentId: t.assessmentId, profileId: candidates[30]!.profileId });
    expect(refused).toMatchObject({ status: 429, body: { error: { code: "RATE_LIMITED" } } });
    expect((await invite(other.owner.token, other.companyId, { assessmentId: other.assessmentId, profileId: candidates[30]!.profileId })).status).toBe(201);
  }, 120_000);

  it("shows the candidate a preview with what the company will see and the retake notice; accepting confirms exactly that", async () => {
    const t = await team();
    const c = await candidate();
    const created = invitationOf(await invite(t.recruiter.token, t.companyId, { assessmentId: t.assessmentId, profileId: c.profileId, passingScore: 60 }));
    const params = { invitationId: created.id };

    const mine = myAssessmentInvitationListSchema.parse((await call(myListRoute, { token: c.token })).body.data);
    expect(mine.items).toEqual([expect.objectContaining({ id: created.id, status: "PENDING", company: expect.objectContaining({ id: t.companyId, name: "Teknika" }), passingScore: 60 })]);

    const en = myAssessmentInvitationDetailSchema.parse((await call(myOneRoute, { token: c.token, params, query: { locale: "en" } })).body.data);
    expect(en.preview?.content).toMatchObject({
      invitationId: created.id,
      passingScore: 60,
      shown: { overallScore: true, passed: true, answers: false, skills: [{ skillId: t.skillId, name: "Test skill" }], conditions: { questionCount: 1, durationMinutes: 10 } },
      retake: { notice: "Taking this assessment can replace your earlier verified result for the same skills on your Skill Passport.", skillIds: [t.skillId] },
    });
    const sq = myAssessmentInvitationDetailSchema.parse((await call(myOneRoute, { token: c.token, params, query: { locale: "sq" } })).body.data);
    expect(sq.preview?.content.retake.notice).toMatch(/Pasaportën e aftësive/);
    // The notice is part of what is fingerprinted: in another language it is another preview.
    expect(sq.preview?.previewId).not.toBe(en.preview?.previewId);

    expect((await call(acceptRoute, { token: c.token, method: "POST", params, body: { previewId: en.preview!.previewId } })).status).toBe(400);
    expect((await call(acceptRoute, { token: c.token, method: "POST", params, query: { locale: "en" }, body: { confirm: true, previewId: sq.preview!.previewId } })).body.error?.code).toBe("PREVIEW_CHANGED");
    const other = await candidate();
    expect((await call(acceptRoute, { token: other.token, method: "POST", params, body: { confirm: true, previewId: en.preview!.previewId } })).status).toBe(404);
    expect((await call(myOneRoute, { token: other.token, params })).status).toBe(404);

    expect((await call(startRoute, { token: c.token, method: "POST", params })).body.error?.code).toBe("INVITATION_NOT_ACCEPTED");
    const accepted = await call(acceptRoute, { token: c.token, method: "POST", params, query: { locale: "en" }, body: { confirm: true, previewId: en.preview!.previewId } });
    expect(accepted.status).toBe(200);
    const stored = await db().assessmentInvitation.findUniqueOrThrow({ where: { id: created.id } });
    expect(stored.consentShown).toMatchObject({ ...en.preview!.content, consentedAt: expect.any(String) });
    expect(myAssessmentInvitationDetailSchema.parse((await call(myOneRoute, { token: c.token, params })).body.data).preview).toBeNull();
    // Everyone recruiting at the company hears about it, with IDs only.
    for (const member of [t.owner, t.admin, t.recruiter]) {
      const sent = await notifications(member.user.id, "assessmentInvitationAccepted");
      expect(sent.map((n) => n.payload)).toEqual([{ companyId: t.companyId, invitationId: created.id }]);
    }
    expect(await notifications(t.viewer.user.id, "assessmentInvitationAccepted")).toHaveLength(0);

    const started = await call(startRoute, { token: c.token, method: "POST", params });
    expect(started.status).toBe(201);
    const again = await call(startRoute, { token: c.token, method: "POST", params });
    expect(again).toMatchObject({ status: 200, body: { data: { attemptId: (started.body.data as { attemptId: string }).attemptId, created: false } } });
    // Accepting twice, or cancelling once accepted, is refused.
    expect((await call(acceptRoute, { token: c.token, method: "POST", params, body: { confirm: true, previewId: en.preview!.previewId } })).body.error?.code).toBe("INVITATION_FINAL");
    expect((await call(cancelRoute, { token: t.owner.token, method: "POST", params: { companyId: t.companyId, invitationId: created.id } })).body.error?.code).toBe("INVITATION_FINAL");
  });

  it("makes decline final and notifies the company", async () => {
    const t = await team();
    const c = await candidate();
    const created = invitationOf(await invite(t.owner.token, t.companyId, { assessmentId: t.assessmentId, profileId: c.profileId }));
    const params = { invitationId: created.id };
    expect((await call(declineRoute, { token: c.token, method: "POST", params })).body.data).toMatchObject({ status: "DECLINED" });
    expect((await call(declineRoute, { token: c.token, method: "POST", params })).body.error?.code).toBe("INVITATION_FINAL");
    expect((await call(startRoute, { token: c.token, method: "POST", params })).body.error?.code).toBe("INVITATION_FINAL");
    expect(await notifications(t.recruiter.user.id, "assessmentInvitationDeclined")).toHaveLength(1);
  });

  it("lets the company cancel only while pending; the candidate is told, and can no longer accept or start", async () => {
    const t = await team();
    const c = await candidate();
    const created = invitationOf(await invite(t.owner.token, t.companyId, { assessmentId: t.assessmentId, profileId: c.profileId }));
    const cancelParams = { companyId: t.companyId, invitationId: created.id };
    for (const refused of [t.reviewer, t.viewer]) expect((await call(cancelRoute, { token: refused.token, method: "POST", params: cancelParams })).status).toBe(403);
    const other = await team();
    expect((await call(cancelRoute, { token: other.owner.token, method: "POST", params: cancelParams })).status).toBe(403);
    expect((await call(cancelRoute, { token: other.owner.token, method: "POST", params: { companyId: other.companyId, invitationId: created.id } })).status).toBe(404);

    const before = myAssessmentInvitationDetailSchema.parse((await call(myOneRoute, { token: c.token, params: { invitationId: created.id } })).body.data);
    const cancelled = invitationOf(await call(cancelRoute, { token: t.recruiter.token, method: "POST", params: cancelParams }));
    expect(cancelled.status).toBe("CANCELLED");
    expect(cancelled.cancelledAt).not.toBeNull();
    expect(await db().auditLog.count({ where: { action: "assessment_invitation.cancelled", targetId: created.id } })).toBe(1);
    const told = await notifications(c.user.id, "assessmentInvitationCancelled");
    expect(told.map((n) => n.payload)).toEqual([{ invitationId: created.id }]);

    const params = { invitationId: created.id };
    expect((await call(acceptRoute, { token: c.token, method: "POST", params, body: { confirm: true, previewId: before.preview!.previewId } })).body.error?.code).toBe("INVITATION_FINAL");
    expect((await call(startRoute, { token: c.token, method: "POST", params })).body.error?.code).toBe("INVITATION_FINAL");
    expect((await call(declineRoute, { token: c.token, method: "POST", params })).body.error?.code).toBe("INVITATION_FINAL");
    expect((await call(cancelRoute, { token: t.owner.token, method: "POST", params: cancelParams })).body.error?.code).toBe("INVITATION_FINAL");
    expect(myAssessmentInvitationDetailSchema.parse((await call(myOneRoute, { token: c.token, params })).body.data)).toMatchObject({ status: "CANCELLED", preview: null });
  });

  it("expires lazily on every read, accept and start, and tells the company exactly once", async () => {
    const t = await team();
    const readByCandidate = await candidate();
    const acceptLate = await candidate();
    const startLate = await candidate();
    const a = await pastInvitation(t, readByCandidate.user.id, 10, 9);
    const b = await pastInvitation(t, acceptLate.user.id, 10, 9);
    const c = await pastInvitation(t, startLate.user.id, 20, 15);

    expect(myAssessmentInvitationListSchema.parse((await call(myListRoute, { token: readByCandidate.token })).body.data).items[0]).toMatchObject({ id: a.id, status: "EXPIRED" });
    const previewId = "0".repeat(64);
    expect((await call(acceptRoute, { token: acceptLate.token, method: "POST", params: { invitationId: b.id }, body: { confirm: true, previewId } })).body.error?.code).toBe("INVITATION_EXPIRED");
    expect((await call(startRoute, { token: startLate.token, method: "POST", params: { invitationId: c.id } })).body.error?.code).toBe("INVITATION_EXPIRED");

    // Reading again, from both sides and at the same time, never notifies twice.
    await Promise.all([
      call(companyListRoute, { token: t.owner.token, params: { companyId: t.companyId } }),
      call(companyListRoute, { token: t.recruiter.token, params: { companyId: t.companyId } }),
      call(myListRoute, { token: readByCandidate.token }),
    ]);
    for (const id of [a.id, b.id, c.id]) {
      const sent = await db().notification.findMany({ where: { userId: t.owner.user.id, template: "notifications.assessmentInvitationExpired" } });
      expect(sent.filter((n) => (n.payload as { invitationId: string }).invitationId === id)).toHaveLength(1);
    }
    // The candidate is never told about an expiry.
    expect(await notifications(readByCandidate.user.id, "assessmentInvitationExpired")).toHaveLength(0);
    const list = companyAssessmentInvitationListSchema.parse((await call(companyListRoute, { token: t.owner.token, params: { companyId: t.companyId }, query: { status: "EXPIRED" } })).body.data);
    expect(list.items.map((i) => i.id).sort()).toEqual([a.id, b.id, c.id].sort());
  });

  it("lists the company's invitations with only what the candidate's view shows", async () => {
    const t = await team();
    const c = await candidate();
    const created = invitationOf(await invite(t.owner.token, t.companyId, { assessmentId: t.assessmentId, profileId: c.profileId }));
    const read = async () => companyAssessmentInvitationListSchema.parse((await call(companyListRoute, { token: t.recruiter.token, params: { companyId: t.companyId }, query: { assessmentId: t.assessmentId } })).body.data);
    expect((await read()).items).toEqual([expect.objectContaining({ id: created.id, candidate: { profileId: c.profileId, fullName: "Arta Krasniqi" } })]);
    // A candidate who hides their profile keeps the company's record, without a name.
    await db().candidatePrivacySettings.update({ where: { profileId: c.profileId }, data: { visibility: "PRIVATE" } });
    expect((await read()).items[0]).toMatchObject({ id: created.id, status: "PENDING", candidate: { profileId: null, fullName: null } });
    for (const refused of [t.reviewer, t.viewer]) expect((await call(companyListRoute, { token: refused.token, params: { companyId: t.companyId } })).status).toBe(403);
    // Notifications reach the candidate's own list as messages with targets, never raw payloads.
    const listed = (await call(myNotificationsRoute, { token: c.token })).body.data as { items: { message: string; target: unknown }[] };
    expect(listed.items).toEqual([expect.objectContaining({ message: "assessmentInvitationReceived", target: { kind: "myAssessmentInvitation", invitationId: created.id } })]);
  });

  /** Invites, accepts the preview, starts, answers and scores: the invitation ends COMPLETED. */
  async function completedInvitation(t: Awaited<ReturnType<typeof team>>, c: Awaited<ReturnType<typeof candidate>>, body: Record<string, unknown>, answer: string) {
    const created = invitationOf(await invite(t.owner.token, t.companyId, { assessmentId: t.assessmentId, profileId: c.profileId, ...body }));
    const params = { invitationId: created.id };
    const detail = myAssessmentInvitationDetailSchema.parse((await call(myOneRoute, { token: c.token, params })).body.data);
    expect((await call(acceptRoute, { token: c.token, method: "POST", params, body: { confirm: true, previewId: detail.preview!.previewId } })).status).toBe(200);
    const { attemptId } = (await call(startRoute, { token: c.token, method: "POST", params })).body.data as { attemptId: string };
    const [question] = await db().assessmentQuestion.findMany({ where: { assessmentVersionId: t.versionId }, select: { id: true } });
    expect((await call(submitRoute, { token: c.token, method: "POST", params: { attemptId }, body: { answers: { [question!.id]: answer } } })).status).toBe(200);
    for (const task of holder.background.splice(0)) await task();
    return { id: created.id, attemptId };
  }

  it("tells the candidate where the invited attempt stands, names the company on it, and lists it in what to do next", async () => {
    const t = await team();
    const c = await candidate();
    const created = invitationOf(await invite(t.owner.token, t.companyId, { assessmentId: t.assessmentId, profileId: c.profileId }));
    const params = { invitationId: created.id };
    const mine = async () => myAssessmentInvitationDetailSchema.parse((await call(myOneRoute, { token: c.token, params })).body.data);
    const steps = async () => nextStepsSchema.parse((await call(nextStepsRoute, { token: c.token })).body.data).items;

    // Pending: no attempt, and "what to do next" asks for an answer with the company and deadline.
    const pending = await mine();
    expect(pending.attempt).toBeNull();
    expect(await steps()).toContainEqual({ kind: "assessmentInvitation", invitationId: created.id, companyName: "Teknika", assessmentTitle: "Invited assessment", deadline: created.deadline });

    // Accepted, not started: nothing to continue yet, and no longer an invitation to answer.
    expect((await call(acceptRoute, { token: c.token, method: "POST", params, body: { confirm: true, previewId: pending.preview!.previewId } })).status).toBe(200);
    expect((await mine()).attempt).toBeNull();
    expect((await steps()).filter((s) => s.kind === "assessmentInvitation" || s.kind === "continueAttempt")).toEqual([]);

    // Started: the attempt names the company, the invitation shows it in progress, and "Continue" comes first.
    const { attemptId } = (await call(startRoute, { token: c.token, method: "POST", params })).body.data as { attemptId: string };
    const attempt = candidateAttemptSchema.parse((await call(attemptRoute, { token: c.token, params: { attemptId } })).body.data);
    expect(attempt.invitation).toEqual({ id: created.id, companyName: "Teknika" });
    expect((await mine()).attempt).toEqual({ id: attemptId, status: "IN_PROGRESS" });
    expect((await steps())[0]).toEqual({ kind: "continueAttempt", attemptId, title: "Invited assessment" });
    const list = myAssessmentInvitationListSchema.parse((await call(myListRoute, { token: c.token })).body.data);
    expect(list.items.find((i) => i.id === created.id)?.attempt).toEqual({ id: attemptId, status: "IN_PROGRESS" });

    // Submitted and scored: completed, and nothing left in "what to do next".
    const [question] = await db().assessmentQuestion.findMany({ where: { assessmentVersionId: t.versionId }, select: { id: true } });
    expect((await call(submitRoute, { token: c.token, method: "POST", params: { attemptId }, body: { answers: { [question!.id]: "B" } } })).status).toBe(200);
    for (const task of holder.background.splice(0)) await task();
    expect(await mine()).toMatchObject({ status: "COMPLETED", attempt: { id: attemptId, status: "SUBMITTED" } });
    expect((await steps()).filter((s) => s.kind === "assessmentInvitation" || s.kind === "continueAttempt")).toEqual([]);

    // A public attempt has no invitation.
    const open = await team({ visibility: "PUBLIC" });
    const started = await call(startPublicRoute, { token: c.token, method: "POST", params: { assessmentId: open.assessmentId } });
    expect(started.status).toBe(201);
    const publicAttemptId = (started.body.data as { id: string }).id;
    expect(candidateAttemptSchema.parse((await call(attemptRoute, { token: c.token, params: { attemptId: publicAttemptId } })).body.data).invitation).toBeNull();
  }, 30_000);

  it("shows the company the frozen result only once completed, through the consent, and notifies recruiting roles once", async () => {
    const t = await team();
    const c = await candidate();
    const created = invitationOf(await invite(t.owner.token, t.companyId, { assessmentId: t.assessmentId, profileId: c.profileId, passingScore: 60 }));
    const params = { companyId: t.companyId, invitationId: created.id };
    const detail = async () => companyAssessmentInvitationDetailSchema.parse((await call(companyOneRoute, { token: t.recruiter.token, params })).body.data);
    // Before completion there is no result, and reading it is not audited.
    expect(await detail()).toMatchObject({ status: "PENDING", result: null, consentedAt: null });
    for (const refused of [t.reviewer, t.viewer]) expect((await call(companyOneRoute, { token: refused.token, params })).status).toBe(403);
    const other = await team();
    expect((await call(companyOneRoute, { token: other.owner.token, params: { companyId: other.companyId, invitationId: created.id } })).status).toBe(404);
    expect((await call(companyOneRoute, { token: t.owner.token, params: { companyId: t.companyId, invitationId: "x" } })).status).toBe(404);
    expect((await call(companyOneRoute, { token: t.owner.token, params: { companyId: t.companyId, invitationId: randomUUID() } })).status).toBe(404);
    await call(cancelRoute, { token: t.owner.token, method: "POST", params });
    expect(await detail()).toMatchObject({ status: "CANCELLED", result: null });
    expect(await db().auditLog.count({ where: { action: "assessment_invitation.result_viewed", targetId: created.id } })).toBe(0);

    const done = await completedInvitation(t, c, { passingScore: 60 }, "B");
    const doneParams = { companyId: t.companyId, invitationId: done.id };
    const read = async () => {
      const response = await call(companyOneRoute, { token: t.recruiter.token, params: doneParams });
      return { raw: JSON.stringify(response.body), parsed: companyAssessmentInvitationDetailSchema.parse(response.body.data) };
    };
    const first = await read();
    expect(first.parsed).toMatchObject({
      status: "COMPLETED",
      consentedAt: expect.any(String),
      // "How this score was produced": the test's own question count and time limit.
      conditions: { questionCount: 1, durationMinutes: 10 },
      result: { overallScore: 100, passed: true, skills: [{ skillId: t.skillId, name: "Test skill", status: expect.any(String) }], completedAt: expect.any(String) },
    });
    // Nothing from the attempt itself: no attempt, questions, answers or evidence.
    const question = await db().assessmentQuestion.findFirstOrThrow({ where: { assessmentVersionId: t.versionId } });
    for (const leak of [done.attemptId, question.id, "answerKey", "correctChoiceId", "evidence", "responses"]) expect(first.raw).not.toContain(leak);
    // The list carries the compact result from the same guard.
    const list = companyAssessmentInvitationListSchema.parse((await call(companyListRoute, { token: t.owner.token, params: { companyId: t.companyId }, query: { status: "COMPLETED" } })).body.data);
    expect(list.items.map((i) => [i.id, i.result])).toEqual([[done.id, { overallScore: 100, passed: true }]]);

    // Scoring the same attempt again changes nothing and notifies no one again.
    await scoreAttempt(db(), done.attemptId);
    expect((await read()).parsed.result).toEqual(first.parsed.result);
    for (const member of [t.owner, t.admin, t.recruiter]) {
      const sent = await notifications(member.user.id, "assessmentInvitationCompleted");
      expect(sent.map((n) => n.payload)).toEqual([{ companyId: t.companyId, invitationId: done.id }]);
    }
    for (const member of [t.reviewer, t.viewer, c]) expect(await notifications(member.user.id, "assessmentInvitationCompleted")).toHaveLength(0);
  }, 30_000);

  it("audits reading a result once per person, invitation and day, with IDs only, never shown to the candidate", async () => {
    const t = await team();
    const c = await candidate();
    const done = await completedInvitation(t, c, {}, "A");
    const params = { companyId: t.companyId, invitationId: done.id };
    const result = companyAssessmentInvitationDetailSchema.parse((await call(companyOneRoute, { token: t.recruiter.token, params })).body.data).result;
    // No passing score: there is no pass/fail to show.
    expect(result).toMatchObject({ overallScore: 0 });
    expect(result).not.toHaveProperty("passed");
    await Promise.all([call(companyOneRoute, { token: t.recruiter.token, params }), call(companyOneRoute, { token: t.recruiter.token, params })]);
    await call(companyOneRoute, { token: t.owner.token, params });
    const entries = () => db().auditLog.findMany({ where: { action: "assessment_invitation.result_viewed", targetId: done.id }, orderBy: { createdAt: "asc" } });
    expect((await entries()).map((e) => e.actorId).sort()).toEqual([t.owner.user.id, t.recruiter.user.id].sort());
    expect((await entries())[0]).toMatchObject({ companyId: t.companyId, targetType: "assessment_invitation", metadata: {} });
    // The next day the same person reading is one new entry.
    await auditInvitationResultRead(db(), t.recruiter.user.id, t.companyId, done.id, new Date(Date.now() + DAY));
    await auditInvitationResultRead(db(), t.recruiter.user.id, t.companyId, done.id, new Date(Date.now() + DAY));
    expect((await entries()).filter((e) => e.actorId === t.recruiter.user.id)).toHaveLength(2);
    // The candidate's own views carry nothing about who read it.
    const mine = JSON.stringify((await call(myOneRoute, { token: c.token, params: { invitationId: done.id } })).body) + JSON.stringify((await call(myNotificationsRoute, { token: c.token })).body);
    expect(mine).not.toContain(t.recruiter.user.id);
    expect(mine).not.toContain(t.owner.user.id);
    expect(mine).not.toContain("result_viewed");
  }, 30_000);

  it("keeps the company's result byte-identical after a worse public retake of the same assessment", async () => {
    const t = await team({ visibility: "PUBLIC" });
    const c = await candidate();
    const done = await completedInvitation(t, c, { passingScore: 60 }, "B");
    const snapshot = async () => ({
      detail: JSON.stringify((await call(companyOneRoute, { token: t.recruiter.token, params: { companyId: t.companyId, invitationId: done.id } })).body),
      list: JSON.stringify((await call(companyListRoute, { token: t.recruiter.token, params: { companyId: t.companyId } })).body),
    });
    const before = await snapshot();
    expect(JSON.parse(before.detail).data.result).toMatchObject({ overallScore: 100, passed: true });
    const verifiedBefore = await db().verifiedSkillScore.findUniqueOrThrow({ where: { userId_skillId: { userId: c.user.id, skillId: t.skillId } } });

    // A normal public attempt, outside the invitation, answered wrong and scored.
    const started = await call(startPublicRoute, { token: c.token, method: "POST", params: { assessmentId: t.assessmentId } });
    expect(started.status).toBe(201);
    const attemptId = (started.body.data as { id: string }).id;
    const question = await db().assessmentQuestion.findFirstOrThrow({ where: { assessmentVersionId: t.versionId } });
    expect((await call(submitRoute, { token: c.token, method: "POST", params: { attemptId }, body: { answers: { [question.id]: "A" } } })).status).toBe(200);
    for (const task of holder.background.splice(0)) await task();
    expect(await db().assessmentAttempt.findUniqueOrThrow({ where: { id: attemptId } })).toMatchObject({ invitationId: null });
    expect(await db().evaluation.findFirstOrThrow({ where: { attemptId } })).toMatchObject({ status: "COMPLETED" });
    // The retake did replace the verified score on the passport, so the frozen result is what stays.
    const verifiedAfter = await db().verifiedSkillScore.findUniqueOrThrow({ where: { userId_skillId: { userId: c.user.id, skillId: t.skillId } } });
    expect(Number(verifiedAfter.score)).toBeLessThan(Number(verifiedBefore.score));

    expect(await snapshot()).toEqual(before);
  }, 30_000);

  it("filters the company's invitations by candidate, only while the company can see them", async () => {
    const t = await team();
    const a = await candidate();
    const b = await candidate();
    const first = invitationOf(await invite(t.owner.token, t.companyId, { assessmentId: t.assessmentId, profileId: a.profileId }));
    await call(cancelRoute, { token: t.owner.token, method: "POST", params: { companyId: t.companyId, invitationId: first.id } });
    const second = invitationOf(await invite(t.owner.token, t.companyId, { assessmentId: t.assessmentId, profileId: a.profileId }));
    invitationOf(await invite(t.owner.token, t.companyId, { assessmentId: t.assessmentId, profileId: b.profileId }));
    const byProfile = async (profileId: string, token = t.recruiter.token, companyId = t.companyId) => {
      const response = await call(companyListRoute, { token, params: { companyId }, query: { profileId } });
      return response.status === 200 ? companyAssessmentInvitationListSchema.parse(response.body.data).items.map((i) => i.id) : response.status;
    };
    expect(await byProfile(a.profileId)).toEqual([second.id, first.id]);
    expect((await call(companyListRoute, { token: t.recruiter.token, params: { companyId: t.companyId }, query: { profileId: a.profileId, status: "CANCELLED" } })).body.data).toMatchObject({ items: [{ id: first.id }] });
    // Unknown and malformed IDs; another company sees nothing of this one's invitations.
    expect(await byProfile(randomUUID())).toEqual([]);
    expect(await byProfile("not-a-uuid")).toBe(400);
    const other = await team();
    expect(await byProfile(a.profileId, other.owner.token, other.companyId)).toEqual([]);
    for (const refused of [t.reviewer, t.viewer]) expect(await byProfile(a.profileId, refused.token)).toBe(403);
    // Once the candidate hides their profile, the filter finds nothing, so it never links them back;
    // the unfiltered list still shows the invitations, without a name.
    await db().candidatePrivacySettings.update({ where: { profileId: a.profileId }, data: { visibility: "PRIVATE" } });
    expect(await byProfile(a.profileId)).toEqual([]);
    const all = companyAssessmentInvitationListSchema.parse((await call(companyListRoute, { token: t.recruiter.token, params: { companyId: t.companyId } })).body.data);
    expect(all.items.filter((i) => [first.id, second.id].includes(i.id)).map((i) => i.candidate)).toEqual([{ profileId: null, fullName: null }, { profileId: null, fullName: null }]);
  }, 30_000);
});
