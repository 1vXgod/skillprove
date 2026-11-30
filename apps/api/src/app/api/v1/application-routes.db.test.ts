import { createSign, generateKeyPairSync, randomUUID } from "node:crypto";
import { createPrismaClient, type PrismaClient } from "@skillprove/database";
import { applyPreviewSchema, myApplicationListSchema, myApplicationSchema } from "@skillprove/validation";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { resetClerkForTests } from "../../../lib/auth/clerk";
import { GET as previewRoute, POST as applyRoute } from "./jobs/[jobId]/apply/route";
import { POST as withdrawRoute } from "./me/applications/[applicationId]/withdraw/route";
import { GET as myApplicationsRoute } from "./me/applications/route";

/**
 * The candidate applications API (M10 slice 3) with the real route handlers, guards, Clerk token
 * verification and repositories, against a local database. Tokens are signed with a throwaway key,
 * so Clerk is never contacted. Only localhost databases are accepted here.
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

describe.skipIf(!isLocal)("candidate applications API routes", () => {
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

  /** A candidate with a private profile (the defaults) in Prishtinë, with one self-reported skill. */
  async function candidate(skillId: string) {
    const signedIn = await signedInUser();
    await db().candidateProfile.create({
      data: {
        userId: signedIn.user.id,
        fullName: "Arta Krasniqi",
        headline: "Backend developer",
        city: "Prishtinë",
        countryCode: "XK",
        privacySettings: { create: {} },
        availability: { create: { workModes: ["REMOTE"], employmentTypes: ["FULL_TIME"] } },
      },
    });
    await db().userSkill.create({ data: { userId: signedIn.user.id, skillId, selfReportedLevel: "ADVANCED" } });
    return signedIn;
  }

  /** An open job of a verified company, requiring one skill. */
  async function openJob() {
    const owner = await signedInUser();
    const company = await db().company.create({ data: { name: "Teknika", slug: `teknika-${randomUUID()}`, verificationStatus: "VERIFIED", verifiedAt: new Date() } });
    await db().companyMember.create({ data: { companyId: company.id, userId: owner.user.id, role: "OWNER" } });
    const category = await db().skillCategory.create({ data: { slug: `test-${randomUUID()}` } });
    const skill = await db().skill.create({ data: { slug: `test-${randomUUID()}`, categoryId: category.id } });
    const job = await db().jobPost.create({
      data: {
        companyId: company.id,
        title: "Backend developer",
        description: "Build our API.",
        workMode: "REMOTE",
        employmentType: "FULL_TIME",
        language: "en",
        skills: { create: [{ skillId: skill.id, isRequired: true, minimumLevel: "INTERMEDIATE" }] },
      },
    });
    await db().jobPost.update({ where: { id: job.id }, data: { status: "OPEN", publishedAt: new Date() } });
    return { jobId: job.id, skillId: skill.id, companyId: company.id };
  }

  const confirmBody = (previewId: string) => ({ confirm: true, previewId });

  it("requires a session, and a profile before previewing", async () => {
    const { jobId } = await openJob();
    expect((await call(previewRoute, { params: { jobId } })).status).toBe(401);
    const noProfile = await signedInUser();
    const refused = await call(previewRoute, { token: noProfile.token, params: { jobId } });
    expect([refused.status, refused.body.error?.code]).toEqual([409, "PROFILE_REQUIRED"]);
  });

  it("previews exactly what the company sees, needs confirmation, and stores that preview as the consent record", async () => {
    const { jobId, skillId, companyId } = await openJob();
    const { user, token } = await candidate(skillId);
    const params = { jobId };

    const preview = applyPreviewSchema.parse((await call(previewRoute, { token, params })).body.data);
    // Private defaults: no location, contact or verified skills shown, so the fit cannot use them.
    expect(preview.shown).toMatchObject({ fullName: "Arta Krasniqi", location: null, verifiedSkills: null, contact: null });
    expect(preview.fit).toMatchObject({ version: "fit-v1", logistics: { location: 1 } });
    expect(preview.job).toMatchObject({ id: jobId, company: { id: companyId } });

    const unconfirmed = await call(applyRoute, { token, method: "POST", params, body: { previewId: preview.previewId } });
    expect([unconfirmed.status, unconfirmed.body.error?.fields?.confirm]).toEqual([400, "required"]);
    const wrong = await call(applyRoute, { token, method: "POST", params, body: confirmBody("0".repeat(64)) });
    expect([wrong.status, wrong.body.error?.code]).toEqual([409, "PREVIEW_CHANGED"]);

    const applied = await call(applyRoute, { token, method: "POST", params, body: confirmBody(preview.previewId) });
    expect(applied.status).toBe(201);
    const application = myApplicationSchema.parse(applied.body.data);
    expect(application).toMatchObject({ status: "SUBMITTED", fit: preview.fit.fit, job: { id: jobId } });

    const row = await db().jobApplication.findUniqueOrThrow({ where: { id: application.id } });
    expect(row.consentShown).toEqual({ jobId, shown: preview.shown, fit: preview.fit });
    expect(row.fitBreakdown).toEqual(preview.fit);
    expect(row.candidateUserId).toBe(user.id);
  });

  it("refuses the confirmation of an outdated preview after a privacy change, then accepts the new one", async () => {
    const { jobId, skillId } = await openJob();
    const { user, token } = await candidate(skillId);
    const before = applyPreviewSchema.parse((await call(previewRoute, { token, params: { jobId } })).body.data);
    const profile = await db().candidateProfile.findUniqueOrThrow({ where: { userId: user.id } });
    await db().candidatePrivacySettings.update({ where: { profileId: profile.id }, data: { showLocation: true } });

    const stale = await call(applyRoute, { token, method: "POST", params: { jobId }, body: confirmBody(before.previewId) });
    expect([stale.status, stale.body.error?.code]).toEqual([409, "PREVIEW_CHANGED"]);
    const after = applyPreviewSchema.parse((await call(previewRoute, { token, params: { jobId } })).body.data);
    expect(after.shown.location).toEqual({ city: "Prishtinë", countryCode: "XK" });
    expect((await call(applyRoute, { token, method: "POST", params: { jobId }, body: confirmBody(after.previewId) })).status).toBe(201);
  });

  it("lists the applications, refuses a second one, and withdraws once, only the candidate's own", async () => {
    const { jobId, skillId } = await openJob();
    const { token } = await candidate(skillId);
    const preview = applyPreviewSchema.parse((await call(previewRoute, { token, params: { jobId } })).body.data);
    const { id } = myApplicationSchema.parse((await call(applyRoute, { token, method: "POST", params: { jobId }, body: confirmBody(preview.previewId) })).body.data);

    const again = await call(applyRoute, { token, method: "POST", params: { jobId }, body: confirmBody(preview.previewId) });
    expect([again.status, again.body.error?.code]).toEqual([409, "ALREADY_APPLIED"]);
    expect(myApplicationListSchema.parse((await call(myApplicationsRoute, { token })).body.data).items.map((a) => a.id)).toEqual([id]);

    const someoneElse = await candidate(skillId);
    expect((await call(withdrawRoute, { token: someoneElse.token, method: "POST", params: { applicationId: id } })).status).toBe(404);
    const withdrawn = myApplicationSchema.parse((await call(withdrawRoute, { token, method: "POST", params: { applicationId: id } })).body.data);
    expect(withdrawn.status).toBe("WITHDRAWN");
    const twice = await call(withdrawRoute, { token, method: "POST", params: { applicationId: id } });
    expect([twice.status, twice.body.error?.code]).toEqual([409, "APPLICATION_FINAL"]);
    const afterWithdrawing = await call(applyRoute, { token, method: "POST", params: { jobId }, body: confirmBody(preview.previewId) });
    expect(afterWithdrawing.body.error?.code).toBe("ALREADY_APPLIED");
  });

  it("does not preview or take applications once the job is not open", async () => {
    const { jobId, skillId } = await openJob();
    const { token } = await candidate(skillId);
    const preview = applyPreviewSchema.parse((await call(previewRoute, { token, params: { jobId } })).body.data);
    await db().jobPost.update({ where: { id: jobId }, data: { status: "CLOSED", closedAt: new Date() } });
    expect((await call(previewRoute, { token, params: { jobId } })).status).toBe(404);
    expect((await call(applyRoute, { token, method: "POST", params: { jobId }, body: confirmBody(preview.previewId) })).status).toBe(404);
  });
});
