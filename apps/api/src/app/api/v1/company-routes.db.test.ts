import { createSign, generateKeyPairSync, randomUUID } from "node:crypto";
import { createPrismaClient, type PrismaClient } from "@skillprove/database";
import { COMPANY_LIMITS } from "@skillprove/shared";
import { companyMemberListSchema, companyMemberSchema, companySchema, invitationCreatedSchema, invitationListSchema, myCompanyListSchema, myInvitationListSchema, verificationRequestAdminListSchema, verificationStatusSchema } from "@skillprove/validation";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { resetClerkForTests } from "../../../lib/auth/clerk";
import { POST as reviewVerificationRoute } from "./admin/companies/[companyId]/verification/route";
import { GET as pendingVerificationsRoute } from "./admin/verification-requests/route";
import { GET as verificationStatusRoute, POST as requestVerificationRoute } from "./companies/[companyId]/verification/route";
import { DELETE as revokeInvitationRoute } from "./companies/[companyId]/invitations/[invitationId]/route";
import { GET as listInvitationsRoute, POST as inviteRoute } from "./companies/[companyId]/invitations/route";
import { POST as acceptByTokenRoute } from "./invitations/accept/route";
import { POST as acceptByIdRoute } from "./me/invitations/[invitationId]/accept/route";
import { GET as myInvitationsRoute } from "./me/invitations/route";
import { DELETE as leaveCompanyRoute } from "./companies/[companyId]/members/me/route";
import { DELETE as removeMemberRoute, PUT as putMemberRoute } from "./companies/[companyId]/members/[memberId]/route";
import { GET as listMembersRoute } from "./companies/[companyId]/members/route";
import { GET as getCompanyRoute, PUT as putCompanyRoute } from "./companies/[companyId]/route";
import { POST as postCompanyRoute } from "./companies/route";
import { GET as myCompaniesRoute } from "./me/companies/route";

/**
 * The real route handlers, guards, Clerk token verification and repositories, against a
 * local database. Tokens are signed with a throwaway key, so Clerk is never contacted.
 * Only localhost databases are accepted here.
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

describe.skipIf(!isLocal)("company API routes", () => {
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

  /** A user already synced from Clerk; `email: null` means the email is not verified. */
  async function signedInUser(email: string | null = `${randomUUID()}@test.invalid`) {
    const subject = `user_${randomUUID().replaceAll("-", "")}`;
    const user = await db().user.create({ data: { authSubject: subject, email } });
    return { user, token: tokenFor(subject) };
  }

  const name = () => `Kompania ${randomUUID().slice(0, 8)}`;

  async function createdCompany() {
    const owner = await signedInUser();
    const created = await call(postCompanyRoute, { token: owner.token, method: "POST", body: { name: name() } });
    expect(created.status).toBe(201);
    return { owner, company: companySchema.parse(created.body.data) };
  }

  it("requires a session", async () => {
    expect((await call(postCompanyRoute, { method: "POST", body: { name: "X" } })).status).toBe(401);
    expect((await call(myCompaniesRoute)).status).toBe(401);
  });

  it("creates a company, makes the creator its OWNER and lists it under /me/companies", async () => {
    const { owner, company } = await createdCompany();
    expect(company.verificationStatus).toBe("UNVERIFIED");
    const mine = myCompanyListSchema.parse((await call(myCompaniesRoute, { token: owner.token })).body.data);
    expect(mine.items).toEqual([{ companyId: company.id, name: company.name, slug: company.slug, role: "OWNER", verificationStatus: "UNVERIFIED" }]);
  });

  it("validates the body and ignores a verification status sent by the client", async () => {
    const { token } = await signedInUser();
    const invalid = await call(postCompanyRoute, { token, method: "POST", body: { name: "", websiteUrl: "javascript:x" } });
    expect(invalid.status).toBe(400);
    expect(invalid.body.error?.fields).toMatchObject({ name: "required", websiteUrl: "invalidUrl" });
    const sneaky = await call(postCompanyRoute, { token, method: "POST", body: { name: name(), verificationStatus: "VERIFIED" } });
    expect(companySchema.parse(sneaky.body.data).verificationStatus).toBe("UNVERIFIED");
  });

  it("answers 403 EMAIL_UNVERIFIED without a verified email", async () => {
    const { token } = await signedInUser(null);
    const response = await call(postCompanyRoute, { token, method: "POST", body: { name: name() } });
    expect(response.status).toBe(403);
    expect(response.body.error?.code).toBe("EMAIL_UNVERIFIED");
  });

  it("answers 429 RATE_LIMITED after the daily limit", async () => {
    const { token } = await signedInUser();
    for (let i = 0; i < COMPANY_LIMITS.createPerDay; i++) {
      expect((await call(postCompanyRoute, { token, method: "POST", body: { name: name() } })).status).toBe(201);
    }
    const response = await call(postCompanyRoute, { token, method: "POST", body: { name: name() } });
    expect(response.status).toBe(429);
    expect(response.body.error?.code).toBe("RATE_LIMITED");
  });

  it("shows the profile to members only, with the same 403 for outsiders and unknown IDs", async () => {
    const { owner, company } = await createdCompany();
    const params = { companyId: company.id };
    expect((await call(getCompanyRoute, { token: owner.token, params })).status).toBe(200);
    const outsider = await signedInUser();
    expect((await call(getCompanyRoute, { token: outsider.token, params })).status).toBe(403);
    expect((await call(getCompanyRoute, { token: outsider.token, params: { companyId: randomUUID() } })).status).toBe(403);
    expect((await call(getCompanyRoute, { token: outsider.token, params: { companyId: "not-a-uuid" } })).status).toBe(403);
  });

  it("lets owners and admins edit the profile, not recruiters, and refuses stale edits", async () => {
    const { owner, company } = await createdCompany();
    const params = { companyId: company.id };
    const body = { name: company.name, slug: company.slug, description: "Ndërtojmë softuer.", registrationNumber: "811 234 567", expectedUpdatedAt: company.updatedAt };

    const recruiter = await signedInUser();
    await db().companyMember.create({ data: { companyId: company.id, userId: recruiter.user.id, role: "RECRUITER" } });
    expect((await call(putCompanyRoute, { token: recruiter.token, method: "PUT", params, body })).status).toBe(403);

    const updated = await call(putCompanyRoute, { token: owner.token, method: "PUT", params, body });
    expect(updated.status).toBe(200);
    expect(companySchema.parse(updated.body.data)).toMatchObject({ description: "Ndërtojmë softuer.", registrationNumber: "811234567", verificationStatus: "UNVERIFIED" });

    const stale = await call(putCompanyRoute, { token: owner.token, method: "PUT", params, body });
    expect(stale.status).toBe(409);
  });

  it("answers 409 with a field error when the slug belongs to another company", async () => {
    const { owner, company } = await createdCompany();
    const other = await createdCompany();
    const response = await call(putCompanyRoute, {
      token: owner.token,
      method: "PUT",
      params: { companyId: company.id },
      body: { name: company.name, slug: other.company.slug, expectedUpdatedAt: company.updatedAt },
    });
    expect(response.status).toBe(409);
    expect(response.body.error?.fields).toEqual({ slug: "duplicate" });
  });
  describe("members", () => {
    async function teamWith(role: "ADMIN" | "RECRUITER" | "VIEWER") {
      const { owner, company } = await createdCompany();
      const member = await signedInUser();
      const row = await db().companyMember.create({ data: { companyId: company.id, userId: member.user.id, role } });
      return { owner, company, member, memberId: row.id };
    }

    it("lists the team for members only, marking the caller's own row", async () => {
      const { owner, company, member } = await teamWith("VIEWER");
      const params = { companyId: company.id };
      const list = companyMemberListSchema.parse((await call(listMembersRoute, { token: member.token, params })).body.data);
      expect(list.items.map((m) => [m.role, m.isYou])).toEqual([["OWNER", false], ["VIEWER", true]]);
      expect(list.items[0]?.email).toBe(owner.user.email);
      const outsider = await signedInUser();
      expect((await call(listMembersRoute, { token: outsider.token, params })).status).toBe(403);
    });

    it("lets owners and admins change roles, not recruiters, and never one's own", async () => {
      const { owner, company, member, memberId } = await teamWith("RECRUITER");
      const params = { companyId: company.id, memberId };
      expect((await call(putMemberRoute, { token: member.token, method: "PUT", params, body: { role: "VIEWER" } })).status).toBe(403);
      const changed = await call(putMemberRoute, { token: owner.token, method: "PUT", params, body: { role: "VIEWER" } });
      expect(changed.status).toBe(200);
      expect(companyMemberSchema.parse(changed.body.data)).toMatchObject({ role: "VIEWER", isYou: false });

      const own = (await db().companyMember.findFirstOrThrow({ where: { companyId: company.id, userId: owner.user.id } })).id;
      expect((await call(putMemberRoute, { token: owner.token, method: "PUT", params: { companyId: company.id, memberId: own }, body: { role: "ADMIN" } })).status).toBe(403);
    });

    it("refuses an admin making an owner, validates the body and treats a bad member ID as not found", async () => {
      const { company, member, memberId } = await teamWith("ADMIN");
      const target = await signedInUser();
      const targetId = (await db().companyMember.create({ data: { companyId: company.id, userId: target.user.id, role: "VIEWER" } })).id;
      expect((await call(putMemberRoute, { token: member.token, method: "PUT", params: { companyId: company.id, memberId: targetId }, body: { role: "OWNER" } })).status).toBe(403);
      expect((await call(putMemberRoute, { token: member.token, method: "PUT", params: { companyId: company.id, memberId: targetId }, body: {} })).status).toBe(400);
      expect((await call(putMemberRoute, { token: member.token, method: "PUT", params: { companyId: company.id, memberId: "x" }, body: { role: "VIEWER" } })).status).toBe(404);
      expect(memberId).toBeTruthy();
    });

    it("removes a member, who then no longer appears or has access", async () => {
      const { owner, company, member, memberId } = await teamWith("VIEWER");
      const params = { companyId: company.id, memberId };
      expect((await call(removeMemberRoute, { token: owner.token, method: "DELETE", params })).status).toBe(200);
      const list = companyMemberListSchema.parse((await call(listMembersRoute, { token: owner.token, params: { companyId: company.id } })).body.data);
      expect(list.items.map((m) => m.role)).toEqual(["OWNER"]);
      expect((await call(getCompanyRoute, { token: member.token, params: { companyId: company.id } })).status).toBe(403);
    });

    it("lets a member leave, refuses the last owner with LAST_OWNER, and 404s without a membership", async () => {
      const { owner, company, member } = await teamWith("ADMIN");
      const params = { companyId: company.id };
      const left = await call(leaveCompanyRoute, { token: member.token, method: "DELETE", params });
      expect(left.status).toBe(200);
      expect(left.body.data).toEqual({ left: true });
      expect((await call(getCompanyRoute, { token: member.token, params })).status).toBe(403);
      expect((await call(leaveCompanyRoute, { token: member.token, method: "DELETE", params })).status).toBe(404);

      const last = await call(leaveCompanyRoute, { token: owner.token, method: "DELETE", params });
      expect(last.status).toBe(409);
      expect(last.body.error?.code).toBe("LAST_OWNER");
      expect((await call(leaveCompanyRoute, { token: owner.token, method: "DELETE", params: { companyId: "x" } })).status).toBe(404);
      expect((await call(leaveCompanyRoute, { method: "DELETE", params })).status).toBe(401);
    });
  });
  describe("invitations", () => {
    it("lets owners invite, returning the token once and never in the list", async () => {
      const { owner, company } = await createdCompany();
      const invitee = await signedInUser();
      const params = { companyId: company.id };
      const created = await call(inviteRoute, { token: owner.token, method: "POST", params, body: { email: invitee.user.email, role: "RECRUITER" } });
      expect(created.status).toBe(201);
      const { invitation, token } = invitationCreatedSchema.parse(created.body.data);
      expect(token.length).toBeGreaterThanOrEqual(40);
      const list = await call(listInvitationsRoute, { token: owner.token, params });
      expect(invitationListSchema.parse(list.body.data).items.map((i) => i.id)).toEqual([invitation.id]);
      expect(JSON.stringify(list.body)).not.toContain(token);
    });

    it("refuses recruiters, invalid emails and duplicates", async () => {
      const { owner, company } = await createdCompany();
      const params = { companyId: company.id };
      const recruiter = await signedInUser();
      await db().companyMember.create({ data: { companyId: company.id, userId: recruiter.user.id, role: "RECRUITER" } });
      expect((await call(inviteRoute, { token: recruiter.token, method: "POST", params, body: { email: "a@b.test", role: "VIEWER" } })).status).toBe(403);
      const invalid = await call(inviteRoute, { token: owner.token, method: "POST", params, body: { email: "not-an-email", role: "BOSS" } });
      expect(invalid.status).toBe(400);
      expect(invalid.body.error?.fields).toMatchObject({ email: "invalidEmail", role: "invalidChoice" });
      const email = `${randomUUID()}@test.invalid`;
      expect((await call(inviteRoute, { token: owner.token, method: "POST", params, body: { email, role: "VIEWER" } })).status).toBe(201);
      const duplicate = await call(inviteRoute, { token: owner.token, method: "POST", params, body: { email, role: "VIEWER" } });
      expect(duplicate.status).toBe(409);
      expect(duplicate.body.error?.fields).toEqual({ email: "duplicate" });
    });

    it("lets the invitee accept by link once, and others get the right error", async () => {
      const { owner, company } = await createdCompany();
      const invitee = await signedInUser();
      const created = await call(inviteRoute, { token: owner.token, method: "POST", params: { companyId: company.id }, body: { email: invitee.user.email, role: "VIEWER" } });
      const { token } = invitationCreatedSchema.parse(created.body.data);

      const other = await signedInUser();
      const mismatch = await call(acceptByTokenRoute, { token: other.token, method: "POST", body: { token } });
      expect([mismatch.status, mismatch.body.error?.code]).toEqual([403, "INVITATION_EMAIL_MISMATCH"]);

      const accepted = await call(acceptByTokenRoute, { token: invitee.token, method: "POST", body: { token } });
      expect(accepted.status).toBe(200);
      expect(accepted.body.data).toEqual({ companyId: company.id, role: "VIEWER" });
      expect((await call(getCompanyRoute, { token: invitee.token, params: { companyId: company.id } })).status).toBe(200);

      const reused = await call(acceptByTokenRoute, { token: invitee.token, method: "POST", body: { token } });
      expect([reused.status, reused.body.error?.code]).toEqual([404, "INVITATION_INVALID"]);
    });

    it("lists the invitee's own invitations in the app and accepts by ID; revoked ones cannot be accepted", async () => {
      const { owner, company } = await createdCompany();
      const invitee = await signedInUser();
      const params = { companyId: company.id };
      const first = invitationCreatedSchema.parse((await call(inviteRoute, { token: owner.token, method: "POST", params, body: { email: invitee.user.email, role: "VIEWER" } })).body.data);
      const mine = myInvitationListSchema.parse((await call(myInvitationsRoute, { token: invitee.token })).body.data);
      expect(mine.items).toEqual([expect.objectContaining({ id: first.invitation.id, companyId: company.id, companyName: company.name, role: "VIEWER" })]);

      expect((await call(revokeInvitationRoute, { token: owner.token, method: "DELETE", params: { companyId: company.id, invitationId: first.invitation.id } })).status).toBe(200);
      const revoked = await call(acceptByIdRoute, { token: invitee.token, method: "POST", params: { invitationId: first.invitation.id } });
      expect([revoked.status, revoked.body.error?.code]).toEqual([404, "INVITATION_INVALID"]);

      const second = invitationCreatedSchema.parse((await call(inviteRoute, { token: owner.token, method: "POST", params, body: { email: invitee.user.email, role: "RECRUITER" } })).body.data);
      const accepted = await call(acceptByIdRoute, { token: invitee.token, method: "POST", params: { invitationId: second.invitation.id } });
      expect(accepted.body.data).toEqual({ companyId: company.id, role: "RECRUITER" });
      expect((await call(acceptByIdRoute, { token: invitee.token, method: "POST", params: { invitationId: "x" } })).status).toBe(404);
    });
  });
  describe("verification", () => {
    const details = { legalName: "Shoqëria Test SH.P.K.", registrationNumber: "811 234 567", websiteUrl: "https://www.example.com", contactEmail: "hr@example.com" };

    async function platformAdmin() {
      const admin = await signedInUser();
      await db().platformAdmin.create({ data: { userId: admin.user.id, role: "ADMIN" } });
      return admin;
    }

    it("lets only owners request it, checks the company-domain email, and refuses a second request", async () => {
      const { owner, company } = await createdCompany();
      const params = { companyId: company.id };
      const admin = await signedInUser();
      await db().companyMember.create({ data: { companyId: company.id, userId: admin.user.id, role: "ADMIN" } });
      expect((await call(requestVerificationRoute, { token: admin.token, method: "POST", params, body: details })).status).toBe(403);

      const gmail = await call(requestVerificationRoute, { token: owner.token, method: "POST", params, body: { ...details, contactEmail: "boss@gmail.com" } });
      expect(gmail.status).toBe(400);
      expect(gmail.body.error?.fields).toEqual({ contactEmail: "emailNotCompanyDomain" });

      expect((await call(requestVerificationRoute, { token: owner.token, method: "POST", params, body: details })).status).toBe(201);
      expect((await call(requestVerificationRoute, { token: owner.token, method: "POST", params, body: details })).status).toBe(409);
      const status = verificationStatusSchema.parse((await call(verificationStatusRoute, { token: admin.token, params })).body.data);
      expect(status).toMatchObject({ status: "PENDING", latest: { status: "PENDING" } });
      expect(JSON.stringify(status)).not.toContain("hr@example.com");
    });

    it("lets platform administrators list and decide, and nobody else", async () => {
      const { owner, company } = await createdCompany();
      await call(requestVerificationRoute, { token: owner.token, method: "POST", params: { companyId: company.id }, body: details });

      expect((await call(pendingVerificationsRoute, { token: owner.token })).status).toBe(403);
      expect((await call(reviewVerificationRoute, { token: owner.token, method: "POST", params: { companyId: company.id }, body: { decision: "VERIFIED" } })).status).toBe(403);

      const admin = await platformAdmin();
      const pending = verificationRequestAdminListSchema.parse((await call(pendingVerificationsRoute, { token: admin.token })).body.data);
      expect(pending.items.find((r) => r.companyId === company.id)).toMatchObject({ registrationNumber: "811234567", contactEmail: "hr@example.com" });

      const decided = await call(reviewVerificationRoute, { token: admin.token, method: "POST", params: { companyId: company.id }, body: { decision: "REJECTED", note: "The NUI does not match." } });
      expect(decided.status).toBe(200);
      const status = verificationStatusSchema.parse((await call(verificationStatusRoute, { token: owner.token, params: { companyId: company.id } })).body.data);
      expect(status).toMatchObject({ status: "REJECTED", latest: { status: "REJECTED", reviewNote: "The NUI does not match." } });

      expect((await call(reviewVerificationRoute, { token: admin.token, method: "POST", params: { companyId: company.id }, body: { decision: "VERIFIED" } })).status).toBe(404);
      expect((await call(reviewVerificationRoute, { token: admin.token, method: "POST", params: { companyId: "x" }, body: { decision: "VERIFIED" } })).status).toBe(404);
    });
  });
});
