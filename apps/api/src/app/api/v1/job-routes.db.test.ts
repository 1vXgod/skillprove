import { createSign, generateKeyPairSync, randomUUID } from "node:crypto";
import { createPrismaClient, type PrismaClient } from "@skillprove/database";
import { companySchema, followerCountSchema, jobDetailSchema, jobFeedSchema, jobPostListSchema, jobPostSchema, savedJobListSchema } from "@skillprove/validation";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { resetClerkForTests } from "../../../lib/auth/clerk";
import { POST as postCompanyRoute } from "./companies/route";
import { POST as closeJobRoute } from "./companies/[companyId]/jobs/[jobId]/close/route";
import { POST as publishJobRoute } from "./companies/[companyId]/jobs/[jobId]/publish/route";
import { GET as getJobRoute, PUT as putJobRoute } from "./companies/[companyId]/jobs/[jobId]/route";
import { GET as listJobsRoute, POST as createJobRoute } from "./companies/[companyId]/jobs/route";
import { DELETE as unfollowRoute, POST as followRoute } from "./companies/[companyId]/follow/route";
import { GET as followersRoute } from "./companies/[companyId]/followers/route";
import { GET as jobDetailRoute } from "./jobs/[jobId]/route";
import { DELETE as unsaveRoute, POST as saveRoute } from "./jobs/[jobId]/save/route";
import { GET as feedRoute } from "./jobs/route";
import { GET as savedJobsRoute } from "./me/saved-jobs/route";

/**
 * The company jobs API (M9 slice 3) with the real route handlers, guards, Clerk token verification
 * and repositories, against a local database. Tokens are signed with a throwaway key, so Clerk is
 * never contacted. Only localhost databases are accepted here.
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

const holder = vi.hoisted(() => ({ db: null as PrismaClient | null }));
vi.mock("../../../lib/db", () => ({ getDb: () => holder.db }));

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const ISSUER = "https://test-instance.clerk.accounts.dev";

const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
function tokenFor(subject: string) {
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${encode({ alg: "RS256", typ: "JWT", kid: "k" })}.${encode({ iss: ISSUER, sub: subject, sid: "sess", iat: now - 5, nbf: now - 5, exp: now + 120 })}`;
  return `${unsigned}.${createSign("RSA-SHA256").update(unsigned).sign(privateKey).toString("base64url")}`;
}

type Handler = (request: Request, context: never) => Promise<Response>;

async function call(handler: Handler, options: { token?: string; method?: string; path?: string; body?: unknown; params?: Record<string, string> } = {}) {
  const request = new Request(`http://localhost:4000/api/v1${options.path ?? "/test"}`, {
    method: options.method ?? "GET",
    headers: { ...(options.token ? { authorization: `Bearer ${options.token}` } : {}), "content-type": "application/json" },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const response = await handler(request, { params: Promise.resolve(options.params ?? {}) } as never);
  return { status: response.status, body: (await response.json()) as { success: boolean; data?: unknown; error?: { code: string; fields?: Record<string, string> } } };
}

const savedEnv = { ...process.env };

describe.skipIf(!isLocal)("company jobs API routes", () => {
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

  /** A company with its owner and one member of each given role; verified unless asked otherwise. */
  async function team(options: { verified?: boolean } = {}) {
    const owner = await signedInUser();
    const created = await call(postCompanyRoute, { token: owner.token, method: "POST", body: { name: `Punë ${randomUUID().slice(0, 8)}` } });
    expect(created.status).toBe(201);
    const company = companySchema.parse(created.body.data);
    if (options.verified !== false) await db().company.update({ where: { id: company.id }, data: { verificationStatus: "VERIFIED", verifiedAt: new Date() } });
    const member = async (role: "ADMIN" | "RECRUITER" | "VIEWER") => {
      const user = await signedInUser();
      await db().companyMember.create({ data: { companyId: company.id, userId: user.user.id, role } });
      return user;
    };
    return { owner, company, admin: await member("ADMIN"), recruiter: await member("RECRUITER"), viewer: await member("VIEWER") };
  }

  async function skills() {
    const category = await db().skillCategory.create({ data: { slug: `test-${randomUUID()}` } });
    const make = () => db().skill.create({ data: { slug: `test-${randomUUID()}`, categoryId: category.id } });
    return [await make(), await make()];
  }

  async function body(overrides: Record<string, unknown> = {}) {
    const [a, b] = await skills();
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
        { skillId: a!.id, isRequired: true, minimumLevel: "INTERMEDIATE" },
        { skillId: b!.id, isRequired: false, minimumLevel: "BEGINNER" },
      ],
      ...overrides,
    };
  }

  it("requires a session", async () => {
    expect((await call(listJobsRoute, { params: { companyId: randomUUID() } })).status).toBe(401);
  });

  it("lets recruiters create drafts, every member read them, and nobody outside the company", async () => {
    const { company, recruiter, viewer } = await team();
    const params = { companyId: company.id };
    expect((await call(createJobRoute, { token: viewer.token, method: "POST", params, body: await body() })).status).toBe(403);

    const created = await call(createJobRoute, { token: recruiter.token, method: "POST", params, body: await body() });
    expect(created.status).toBe(201);
    const job = jobPostSchema.parse(created.body.data);
    expect(job).toMatchObject({ status: "DRAFT", companyId: company.id, salaryCurrency: "EUR", skills: [expect.objectContaining({ isRequired: true }), expect.objectContaining({ isRequired: false })] });
    expect(job.skills[0]!.name).toMatch(/^test-/);

    const list = jobPostListSchema.parse((await call(listJobsRoute, { token: viewer.token, params })).body.data);
    expect(list.items.map((j) => j.id)).toEqual([job.id]);
    expect((await call(getJobRoute, { token: viewer.token, params: { ...params, jobId: job.id } })).status).toBe(200);
    const outsider = await signedInUser();
    expect((await call(listJobsRoute, { token: outsider.token, params })).status).toBe(403);
  });

  it("validates the body with field errors", async () => {
    const { company, recruiter } = await team();
    const params = { companyId: company.id };
    const bad = await call(createJobRoute, { token: recruiter.token, method: "POST", params, body: await body({ salaryMin: 3000, countryCode: null }) });
    expect(bad.status).toBe(400);
    expect(bad.body.error?.fields).toEqual({ salaryMax: "salaryRange", countryCode: "required" });
    const unknownSkill = await call(createJobRoute, { token: recruiter.token, method: "POST", params, body: await body({ skills: [{ skillId: randomUUID(), isRequired: true, minimumLevel: "BEGINNER" }] }) });
    expect(unknownSkill.status).toBe(400);
    expect(unknownSkill.body.error?.fields).toEqual({ skills: "invalidChoice" });
  });

  it("edits with expectedUpdatedAt and refuses a stale edit with CONFLICT", async () => {
    const { company, recruiter } = await team();
    const params = { companyId: company.id };
    const job = jobPostSchema.parse((await call(createJobRoute, { token: recruiter.token, method: "POST", params, body: await body() })).body.data);
    const edited = await call(putJobRoute, { token: recruiter.token, method: "PUT", params: { ...params, jobId: job.id }, body: { ...(await body({ title: "Senior backend developer" })), expectedUpdatedAt: job.updatedAt } });
    expect(edited.status).toBe(200);
    expect(jobPostSchema.parse(edited.body.data).title).toBe("Senior backend developer");
    const stale = await call(putJobRoute, { token: recruiter.token, method: "PUT", params: { ...params, jobId: job.id }, body: { ...(await body()), expectedUpdatedAt: job.updatedAt } });
    expect(stale.status).toBe(409);
    expect(stale.body.error?.code).toBe("CONFLICT");
  });

  it("publishes only for owners and admins, with named errors for an unverified company, no required skill and no location; audited", async () => {
    const unverified = await team({ verified: false });
    const draft = jobPostSchema.parse((await call(createJobRoute, { token: unverified.owner.token, method: "POST", params: { companyId: unverified.company.id }, body: await body() })).body.data);
    const refused = await call(publishJobRoute, { token: unverified.owner.token, method: "POST", params: { companyId: unverified.company.id, jobId: draft.id } });
    expect([refused.status, refused.body.error?.code]).toEqual([403, "COMPANY_UNVERIFIED"]);

    const { company, owner, admin, recruiter } = await team();
    const params = { companyId: company.id };
    const create = async (overrides: Record<string, unknown> = {}) =>
      jobPostSchema.parse((await call(createJobRoute, { token: recruiter.token, method: "POST", params, body: await body(overrides) })).body.data);
    const publish = (token: string, jobId: string) => call(publishJobRoute, { token, method: "POST", params: { ...params, jobId } });

    const job = await create();
    expect((await publish(recruiter.token, job.id)).status).toBe(403);
    const base = await body();
    const noRequired = await create({ skills: (base.skills as { isRequired: boolean }[]).map((s) => ({ ...s, isRequired: false })) });
    expect((await publish(owner.token, noRequired.id)).body.error?.code).toBe("JOB_REQUIRED_SKILL");
    const noLocation = await create({ city: null, countryCode: null });
    const location = await publish(owner.token, noLocation.id);
    expect([location.status, location.body.error?.code]).toEqual([409, "JOB_LOCATION_REQUIRED"]);

    const published = await publish(admin.token, job.id);
    expect(published.status).toBe(200);
    expect(jobPostSchema.parse(published.body.data)).toMatchObject({ status: "OPEN", publishedAt: expect.any(String) });
    expect(await db().auditLog.findFirst({ where: { action: "job_post.published", targetId: job.id } })).toMatchObject({ actorId: admin.user.id, companyId: company.id });
    expect((await publish(admin.token, job.id)).body.error?.code).toBe("CONFLICT");
    expect(jobPostListSchema.parse((await call(listJobsRoute, { token: recruiter.token, path: "/test?status=OPEN", params })).body.data).items.map((j) => j.id)).toEqual([job.id]);
    expect((await call(listJobsRoute, { token: recruiter.token, path: "/test?status=LIVE", params })).status).toBe(400);
  });

  it("closes for owners and admins only, after which nothing changes (JOB_CLOSED)", async () => {
    const { company, owner, recruiter } = await team();
    const params = { companyId: company.id };
    const job = jobPostSchema.parse((await call(createJobRoute, { token: recruiter.token, method: "POST", params, body: await body() })).body.data);
    const jobParams = { ...params, jobId: job.id };
    expect((await call(closeJobRoute, { token: recruiter.token, method: "POST", params: jobParams })).status).toBe(403);
    const closed = await call(closeJobRoute, { token: owner.token, method: "POST", params: jobParams });
    expect(jobPostSchema.parse(closed.body.data).status).toBe("CLOSED");

    const edit = await call(putJobRoute, { token: recruiter.token, method: "PUT", params: jobParams, body: { ...(await body()), expectedUpdatedAt: jobPostSchema.parse(closed.body.data).updatedAt } });
    expect([edit.status, edit.body.error?.code]).toEqual([409, "JOB_CLOSED"]);
    expect((await call(publishJobRoute, { token: owner.token, method: "POST", params: jobParams })).body.error?.code).toBe("JOB_CLOSED");
    expect((await call(closeJobRoute, { token: owner.token, method: "POST", params: jobParams })).body.error?.code).toBe("JOB_CLOSED");
  });

  it("treats another company's job and a malformed ID as not found", async () => {
    const first = await team();
    const second = await team();
    const job = jobPostSchema.parse((await call(createJobRoute, { token: first.owner.token, method: "POST", params: { companyId: first.company.id }, body: await body() })).body.data);
    // The second company's owner, asking through their own company's URL for the first company's job.
    const other = { companyId: second.company.id, jobId: job.id };
    expect((await call(getJobRoute, { token: second.owner.token, params: other })).status).toBe(404);
    expect((await call(publishJobRoute, { token: second.owner.token, method: "POST", params: other })).status).toBe(404);
    expect((await call(closeJobRoute, { token: second.owner.token, method: "POST", params: other })).status).toBe(404);
    expect((await call(getJobRoute, { token: first.owner.token, params: { companyId: first.company.id, jobId: "x" } })).status).toBe(404);
  });
  describe("candidates", () => {
    /** An open job in a verified company, requiring one skill at Intermediate. */
    async function openJob(skillId: string, title: string) {
      const { company, owner } = await team();
      const created = await call(createJobRoute, {
        token: owner.token,
        method: "POST",
        params: { companyId: company.id },
        body: { ...(await body({ title, workMode: "REMOTE", city: null, countryCode: null })), skills: [{ skillId, isRequired: true, minimumLevel: "INTERMEDIATE" }] },
      });
      const job = jobPostSchema.parse(created.body.data);
      expect((await call(publishJobRoute, { token: owner.token, method: "POST", params: { companyId: company.id, jobId: job.id } })).status).toBe(200);
      return { job, company, owner };
    }

    it("is for signed-in users only", async () => {
      expect((await call(feedRoute)).status).toBe(401);
      expect((await call(jobDetailRoute, { params: { jobId: randomUUID() } })).status).toBe(401);
    });

    it("ranks the feed by the user's live fit and explains a job, linking a takeable assessment", async () => {
      const [known, unknown] = await skills();
      const candidate = await signedInUser();
      await db().userSkill.create({ data: { userId: candidate.user.id, skillId: known!.id, selfReportedLevel: "EXPERT" } });
      const good = await openJob(known!.id, "Fits");
      const poor = await openJob(unknown!.id, "Does not fit");

      const feed = jobFeedSchema.parse((await call(feedRoute, { token: candidate.token, path: "/jobs?limit=50" })).body.data);
      const ids = feed.items.map((j) => j.id);
      expect(ids.indexOf(good.job.id)).toBeLessThan(ids.indexOf(poor.job.id));
      expect(feed.items.find((j) => j.id === good.job.id)).toMatchObject({ fit: 53, fitVersion: "fit-v1", company: { id: good.company.id } });
      expect(JSON.stringify(feed)).not.toContain('"status"');

      const detail = jobDetailSchema.parse((await call(jobDetailRoute, { token: candidate.token, params: { jobId: good.job.id } })).body.data);
      expect(detail.fit).toMatchObject({ version: "fit-v1", fit: 53, skills: [expect.objectContaining({ evidence: "self_reported", candidateLevel: "EXPERT", credit: 0.5 })] });
      expect(detail.fit.raise).toEqual([expect.objectContaining({ skillId: known!.id, gain: 42, assessment: null })]);

      // Once an assessment for that skill can be taken, "what would raise it" links to it.
      const assessment = await db().assessment.create({ data: { ownerType: "PLATFORM", visibility: "PUBLIC" } });
      const version = await db().assessmentVersion.create({
        data: {
          assessmentId: assessment.id,
          version: 1,
          title: "SQL check",
          format: "MULTIPLE_CHOICE",
          difficulty: "INTERMEDIATE",
          maxAttempts: 2,
          // Takeable versions need a time limit.
          durationMinutes: 15,
          questions: { create: { position: 1, type: "SINGLE_CHOICE", prompt: "Pick one.", options: [{ id: "A", text: "A" }, { id: "B", text: "B" }], answerKey: { correctChoiceId: "A" } } },
          skills: { create: { skillId: known!.id, weight: 100 } },
        },
      });
      const rubric = await db().assessmentRubricVersion.create({ data: { assessmentVersionId: version.id, version: 1, criteria: { create: { key: "correctness", title: "Correctness", weight: 100, skillId: known!.id } } } });
      await db().assessmentRubricVersion.update({ where: { id: rubric.id }, data: { publishedAt: new Date() } });
      await db().assessmentVersion.update({ where: { id: version.id }, data: { status: "PUBLISHED", publishedAt: new Date() } });
      const linked = jobDetailSchema.parse((await call(jobDetailRoute, { token: candidate.token, params: { jobId: good.job.id } })).body.data);
      expect(linked.fit.raise[0]!.assessment).toEqual({ assessmentId: assessment.id, title: "SQL check" });
    });

    it("finds no draft, paused or closed job", async () => {
      const [skill] = await skills();
      const candidate = await signedInUser();
      const { job, company, owner } = await openJob(skill!.id, "Soon closed");
      const draft = jobPostSchema.parse((await call(createJobRoute, { token: owner.token, method: "POST", params: { companyId: company.id }, body: await body() })).body.data);
      expect((await call(jobDetailRoute, { token: candidate.token, params: { jobId: draft.id } })).status).toBe(404);
      await db().company.update({ where: { id: company.id }, data: { verificationStatus: "PENDING", verifiedAt: null } });
      expect((await call(jobDetailRoute, { token: candidate.token, params: { jobId: job.id } })).status).toBe(404);
      await db().company.update({ where: { id: company.id }, data: { verificationStatus: "VERIFIED", verifiedAt: new Date() } });
      expect((await call(jobDetailRoute, { token: candidate.token, params: { jobId: job.id } })).status).toBe(200);
      await call(closeJobRoute, { token: owner.token, method: "POST", params: { companyId: company.id, jobId: job.id } });
      expect((await call(jobDetailRoute, { token: candidate.token, params: { jobId: job.id } })).status).toBe(404);
      expect((await call(jobDetailRoute, { token: candidate.token, params: { jobId: "x" } })).status).toBe(404);
    });

    it("saves and unsaves jobs privately, listing saved jobs that are still open with their fit", async () => {
      const [skill] = await skills();
      const candidate = await signedInUser();
      const { job, company, owner } = await openJob(skill!.id, "Save me");
      expect((await call(saveRoute, { token: candidate.token, method: "POST", params: { jobId: job.id } })).status).toBe(200);
      expect((await call(saveRoute, { token: candidate.token, method: "POST", params: { jobId: job.id } })).status).toBe(200);
      const saved = savedJobListSchema.parse((await call(savedJobsRoute, { token: candidate.token })).body.data);
      expect(saved.items.map((j) => [j.id, j.fitVersion])).toEqual([[job.id, "fit-v1"]]);
      expect(jobDetailSchema.parse((await call(jobDetailRoute, { token: candidate.token, params: { jobId: job.id } })).body.data).isSaved).toBe(true);

      expect((await call(unsaveRoute, { token: candidate.token, method: "DELETE", params: { jobId: job.id } })).status).toBe(200);
      expect(savedJobListSchema.parse((await call(savedJobsRoute, { token: candidate.token })).body.data).items).toEqual([]);
      await call(saveRoute, { token: candidate.token, method: "POST", params: { jobId: job.id } });
      await call(closeJobRoute, { token: owner.token, method: "POST", params: { companyId: company.id, jobId: job.id } });
      expect(savedJobListSchema.parse((await call(savedJobsRoute, { token: candidate.token })).body.data).items).toEqual([]);
      expect((await call(saveRoute, { token: candidate.token, method: "POST", params: { jobId: job.id } })).status).toBe(404);
    });

    it("lets anyone follow a company, which sees only how many follow it", async () => {
      const { company, viewer } = await team({ verified: false });
      const [a, b] = [await signedInUser(), await signedInUser()];
      const params = { companyId: company.id };
      expect((await call(followRoute, { token: a.token, method: "POST", params })).status).toBe(200);
      expect((await call(followRoute, { token: b.token, method: "POST", params })).status).toBe(200);
      expect((await call(unfollowRoute, { token: b.token, method: "DELETE", params })).status).toBe(200);

      const count = await call(followersRoute, { token: viewer.token, params });
      expect(followerCountSchema.parse(count.body.data)).toEqual({ count: 1 });
      expect(JSON.stringify(count.body)).not.toContain(a.user.id);
      expect((await call(followersRoute, { token: a.token, params })).status).toBe(403);
      expect((await call(followRoute, { token: a.token, method: "POST", params: { companyId: randomUUID() } })).status).toBe(404);
    });
  });
});
