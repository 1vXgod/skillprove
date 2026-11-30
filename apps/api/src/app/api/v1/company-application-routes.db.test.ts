import { createSign, generateKeyPairSync, randomUUID } from "node:crypto";
import { createPrismaClient, type PrismaClient } from "@skillprove/database";
import { applicantDetailSchema, applicantListSchema, applyPreviewSchema, jobPostListSchema, myApplicationListSchema, myApplicationSchema } from "@skillprove/validation";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { resetClerkForTests } from "../../../lib/auth/clerk";
import { POST as declineRoute } from "./companies/[companyId]/applications/[applicationId]/decline/route";
import { GET as applicationRoute } from "./companies/[companyId]/applications/[applicationId]/route";
import { POST as shortlistRoute } from "./companies/[companyId]/applications/[applicationId]/shortlist/route";
import { GET as applicantsRoute } from "./companies/[companyId]/jobs/[jobId]/applications/route";
import { GET as companyJobsRoute } from "./companies/[companyId]/jobs/route";
import { GET as previewRoute, POST as applyRoute } from "./jobs/[jobId]/apply/route";
import { POST as withdrawRoute } from "./me/applications/[applicationId]/withdraw/route";
import { GET as myApplicationsRoute } from "./me/applications/route";

/**
 * The company side of applications (M10 slice 4) with the real route handlers, guards, Clerk token
 * verification and repositories, against a local database. Applications are made through the real
 * candidate routes, so each consent record is exactly what applying stores. Only localhost databases.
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

async function call(handler: Handler, options: { token?: string; method?: string; body?: unknown; params?: Record<string, string> } = {}) {
  const request = new Request("http://localhost:4000/api/v1/test", {
    method: options.method ?? "GET",
    headers: { ...(options.token ? { authorization: `Bearer ${options.token}` } : {}), "content-type": "application/json" },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const response = await handler(request, { params: Promise.resolve(options.params ?? {}) } as never);
  return { status: response.status, body: (await response.json()) as { success: boolean; data?: unknown; error?: { code: string } } };
}

const savedEnv = { ...process.env };

describe.skipIf(!isLocal)("company applications API routes", () => {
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

  /** A verified company with one member of each role and an open onsite job in Prishtinë. */
  async function companyWithJob() {
    const company = await db().company.create({ data: { name: "Teknika", slug: `teknika-${randomUUID()}`, verificationStatus: "VERIFIED", verifiedAt: new Date() } });
    const member = async (role: "OWNER" | "ADMIN" | "RECRUITER" | "REVIEWER" | "VIEWER") => {
      const signedIn = await signedInUser();
      await db().companyMember.create({ data: { companyId: company.id, userId: signedIn.user.id, role } });
      return signedIn;
    };
    const roles = { owner: await member("OWNER"), admin: await member("ADMIN"), recruiter: await member("RECRUITER"), reviewer: await member("REVIEWER"), viewer: await member("VIEWER") };
    const category = await db().skillCategory.create({ data: { slug: `test-${randomUUID()}` } });
    const skill = await db().skill.create({ data: { slug: `test-${randomUUID()}`, categoryId: category.id } });
    const job = await db().jobPost.create({
      data: {
        companyId: company.id,
        title: "Backend developer",
        description: "Build our API.",
        workMode: "ONSITE",
        city: "Prishtinë",
        countryCode: "XK",
        employmentType: "FULL_TIME",
        language: "en",
        skills: { create: [{ skillId: skill.id, isRequired: true, minimumLevel: "INTERMEDIATE" }] },
      },
    });
    await db().jobPost.update({ where: { id: job.id }, data: { status: "OPEN", publishedAt: new Date() } });
    return { companyId: company.id, jobId: job.id, skillId: skill.id, ...roles };
  }

  /** A candidate who shows location and one portfolio item, and nothing else, then applies. */
  async function applicant(jobId: string, skillId: string, name = "Arta Krasniqi") {
    const signedIn = await signedInUser();
    const profile = await db().candidateProfile.create({
      data: {
        userId: signedIn.user.id,
        fullName: name,
        city: "Prishtinë",
        countryCode: "XK",
        contactEmail: "arta@example.com",
        privacySettings: { create: { showLocation: true } },
        availability: { create: { workModes: ["ONSITE"], employmentTypes: ["FULL_TIME"] } },
        experiences: { create: [{ title: "Developer", companyName: "Shop", startDate: new Date("2022-01-01") }] },
        portfolioItems: { create: [{ title: "Shop app", isVisible: true }] },
      },
      include: { portfolioItems: true },
    });
    await db().userSkill.create({ data: { userId: signedIn.user.id, skillId, selfReportedLevel: "ADVANCED" } });
    const preview = applyPreviewSchema.parse((await call(previewRoute, { token: signedIn.token, params: { jobId } })).body.data);
    const applied = await call(applyRoute, { token: signedIn.token, method: "POST", params: { jobId }, body: { confirm: true, previewId: preview.previewId } });
    expect(applied.status).toBe(201);
    return { ...signedIn, profile, preview, applicationId: myApplicationSchema.parse(applied.body.data).id };
  }

  it("lets only owners, admins and recruiters see applicants and change statuses", async () => {
    const team = await companyWithJob();
    const { applicationId } = await applicant(team.jobId, team.skillId);
    const listParams = { companyId: team.companyId, jobId: team.jobId };
    const oneParams = { companyId: team.companyId, applicationId };

    for (const outsider of [team.viewer, team.reviewer]) {
      expect((await call(applicantsRoute, { token: outsider.token, params: listParams })).status).toBe(403);
      expect((await call(applicationRoute, { token: outsider.token, params: oneParams })).status).toBe(403);
      expect((await call(shortlistRoute, { token: outsider.token, method: "POST", params: oneParams })).status).toBe(403);
    }
    for (const allowed of [team.owner, team.admin, team.recruiter]) {
      expect((await call(applicantsRoute, { token: allowed.token, params: listParams })).status).toBe(200);
    }
    // A recruiter of another company cannot reach it, even through their own company's path.
    const other = await companyWithJob();
    expect((await call(applicationRoute, { token: other.recruiter.token, params: { companyId: other.companyId, applicationId } })).status).toBe(404);
    expect((await call(applicationRoute, { token: other.recruiter.token, params: oneParams })).status).toBe(403);
  });

  it("shows what was shared on its date with the fit snapshot, marks it viewed once and does not tell the candidate", async () => {
    const team = await companyWithJob();
    const { user, token, preview, applicationId } = await applicant(team.jobId, team.skillId);
    const params = { companyId: team.companyId, applicationId };

    const first = applicantDetailSchema.parse((await call(applicationRoute, { token: team.recruiter.token, params })).body.data);
    expect(first).toMatchObject({ status: "VIEWED", name: "Arta Krasniqi", fit: preview.fit.fit, fitVersion: "fit-v1" });
    expect(first.shared?.profile).toEqual(preview.shown);
    expect(first.fitSnapshot).toMatchObject({ version: "fit-v1", fit: preview.fit.fit, logistics: { location: 1 } });
    expect(first.fitSnapshot?.takenAt).toBe(first.createdAt);
    expect(first.shared?.consentedAt).toBeTruthy();

    const again = applicantDetailSchema.parse((await call(applicationRoute, { token: team.owner.token, params })).body.data);
    expect(again.viewedAt).toBe(first.viewedAt);
    expect(await db().auditLog.count({ where: { action: "job_application.viewed", targetId: applicationId } })).toBe(1);
    expect(await db().notification.count({ where: { userId: user.id } })).toBe(0);

    // The candidate's own list does not say it was opened either: SUBMITTED, with no opening time.
    const mine = (await call(myApplicationsRoute, { token })).body.data as { items: Record<string, unknown>[] };
    expect(myApplicationListSchema.parse(mine).items).toEqual([expect.objectContaining({ id: applicationId, status: "SUBMITTED" })]);
    expect(mine.items[0]).not.toHaveProperty("viewedAt");
  });

  it("never shows more than the consent record, even when the candidate shows more today", async () => {
    const team = await companyWithJob();
    const { profile, applicationId } = await applicant(team.jobId, team.skillId);
    await db().candidatePrivacySettings.update({ where: { profileId: profile.id }, data: { showContactEmail: true, showExperience: true, showEducation: true } });

    const detail = applicantDetailSchema.parse((await call(applicationRoute, { token: team.recruiter.token, params: { companyId: team.companyId, applicationId } })).body.data);
    expect(detail.shared?.profile).toMatchObject({ contact: null, experiences: null, education: null });
  });

  it("blanks what the candidate hid since, also once the profile is private, and leaves out the matching fit detail", async () => {
    const team = await companyWithJob();
    const { profile, applicationId } = await applicant(team.jobId, team.skillId);
    await db().candidatePrivacySettings.update({ where: { profileId: profile.id }, data: { showLocation: false, visibility: "PRIVATE" } });
    await db().candidatePortfolioItem.updateMany({ where: { profileId: profile.id }, data: { isVisible: false } });

    const detail = applicantDetailSchema.parse((await call(applicationRoute, { token: team.recruiter.token, params: { companyId: team.companyId, applicationId } })).body.data);
    expect(detail.shared?.profile).toMatchObject({ fullName: "Arta Krasniqi", location: null, portfolio: [] });
    expect(detail.fitSnapshot?.logistics.location).toBeNull();
    expect(detail.fit).not.toBeNull();
  });

  it("shows only the status and dates once the candidate withdraws", async () => {
    const team = await companyWithJob();
    const { token, applicationId } = await applicant(team.jobId, team.skillId);
    expect((await call(withdrawRoute, { token, method: "POST", params: { applicationId } })).status).toBe(200);

    const detail = applicantDetailSchema.parse((await call(applicationRoute, { token: team.recruiter.token, params: { companyId: team.companyId, applicationId } })).body.data);
    expect(detail).toMatchObject({ status: "WITHDRAWN", name: null, fit: null, fitVersion: null, shared: null, fitSnapshot: null });
    expect(detail.withdrawnAt).toBeTruthy();
    const listed = applicantListSchema.parse((await call(applicantsRoute, { token: team.recruiter.token, params: { companyId: team.companyId, jobId: team.jobId } })).body.data).items;
    expect(listed).toEqual([expect.objectContaining({ id: applicationId, status: "WITHDRAWN", name: null, fit: null })]);
  });

  it("shortlists and declines with an audit entry and a notification to the candidate; declined is final", async () => {
    const team = await companyWithJob();
    const { user, applicationId } = await applicant(team.jobId, team.skillId);
    const params = { companyId: team.companyId, applicationId };

    const shortlisted = applicantDetailSchema.parse((await call(shortlistRoute, { token: team.recruiter.token, method: "POST", params })).body.data);
    expect(shortlisted.status).toBe("SHORTLISTED");
    const declined = applicantDetailSchema.parse((await call(declineRoute, { token: team.admin.token, method: "POST", params })).body.data);
    expect(declined.status).toBe("DECLINED");
    const final = await call(shortlistRoute, { token: team.owner.token, method: "POST", params });
    expect([final.status, final.body.error?.code]).toEqual([409, "APPLICATION_FINAL"]);

    expect(await db().auditLog.count({ where: { targetId: applicationId, action: { in: ["job_application.shortlisted", "job_application.declined"] } } })).toBe(2);
    const templates = (await db().notification.findMany({ where: { userId: user.id }, orderBy: { createdAt: "asc" } })).map((n) => n.template);
    expect(templates).toEqual(["notifications.applicationShortlisted", "notifications.applicationDeclined"]);
  });

  it("counts applicants on the company job list: not withdrawn in total, not yet opened as new", async () => {
    const team = await companyWithJob();
    const a = await applicant(team.jobId, team.skillId, "Arta");
    await applicant(team.jobId, team.skillId, "Blerim");
    const c = await applicant(team.jobId, team.skillId, "Drita");
    await call(applicationRoute, { token: team.recruiter.token, params: { companyId: team.companyId, applicationId: a.applicationId } });
    await call(withdrawRoute, { token: c.token, method: "POST", params: { applicationId: c.applicationId } });

    const list = jobPostListSchema.parse((await call(companyJobsRoute, { token: team.viewer.token, params: { companyId: team.companyId } })).body.data);
    expect(list.items.find((job) => job.id === team.jobId)?.applicants).toEqual({ total: 2, new: 1 });
  });
});
