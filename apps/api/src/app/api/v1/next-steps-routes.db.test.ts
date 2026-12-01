import { createSign, generateKeyPairSync, randomUUID } from "node:crypto";
import { createPrismaClient, type PrismaClient } from "@skillprove/database";
import { nextStepsSchema, type NextStepItem } from "@skillprove/validation";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { resetClerkForTests } from "../../../lib/auth/clerk";
import { GET as nextStepsRoute } from "./me/next-steps/route";

/**
 * "What to do next" (M11a slice 1) with the real route handler, guards, Clerk token verification
 * and repositories, against a local database. The ranking itself is unit-tested in packages/shared;
 * here, open jobs and assessments left by other suites can add feed items, so each test checks the
 * items it controls. Only localhost databases are accepted here.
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

describe.skipIf(!isLocal)("next steps API route", () => {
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

  /** The items whose input the test controls; feed items depend on other suites' jobs. */
  const controlled = (items: NextStepItem[]) => items.filter((i) => ["continueAttempt", "applicationUpdate", "companyInvitations", "finishProfile"].includes(i.kind));
  const load = async (token: string) => {
    const response = await call(nextStepsRoute, { token, path: "/me/next-steps" });
    expect(response.status).toBe(200);
    return nextStepsSchema.parse(response.body.data).items;
  };
  const update = (userId: string, template: string, payload: object, readAt: Date | null = null) =>
    db().notification.create({ data: { userId, type: "APPLICATION_UPDATE", template, payload, readAt } });

  it("requires a session", async () => {
    expect((await call(nextStepsRoute, { path: "/me/next-steps" })).status).toBe(401);
  });

  it("asks a new user to create a profile first, and never suggests jobs that fit without skills", async () => {
    const { token } = await signedInUser();
    const items = await load(token);
    expect(items[0]).toEqual({ kind: "finishProfile", item: "profile", percent: 0 });
    expect(items.some((i) => i.kind === "jobFit")).toBe(false);
  });

  it("lists the user's own unread application updates and pending invitations, then the next profile item", async () => {
    const { user, token } = await signedInUser();
    const other = await signedInUser();
    await db().candidateProfile.create({ data: { userId: user.id, fullName: "Arta Krasniqi", privacySettings: { create: {} }, availability: { create: {} } } });
    const shortlisted = { jobPostId: randomUUID(), applicationId: randomUUID() };
    const declined = { jobPostId: randomUUID(), applicationId: randomUUID() };
    await update(user.id, "notifications.applicationShortlisted", shortlisted);
    const newest = await update(user.id, "notifications.applicationDeclined", declined);
    await update(user.id, "notifications.applicationShortlisted", { jobPostId: randomUUID(), applicationId: randomUUID() }, new Date());
    await update(user.id, "notifications.applicationShortlisted", { applicationId: "not-a-uuid" });
    await update(other.user.id, "notifications.applicationShortlisted", { jobPostId: randomUUID(), applicationId: randomUUID() });

    // One pending invitation per company and email (a database rule), so each comes from its own company.
    const invite = async (expiresAt: Date) => {
      const company = await db().company.create({ data: { name: "Teknika", slug: `teknika-${randomUUID()}` } });
      await db().companyInvitation.create({ data: { companyId: company.id, email: user.email ?? "", role: "RECRUITER", tokenHash: randomUUID(), expiresAt } });
    };
    await invite(new Date(Date.now() + 86_400_000));
    await invite(new Date(Date.now() - 1000));

    const items = controlled(await load(token));
    // The malformed payload has no application to open, so only two of the three unread updates count; read ones and other users' never do.
    expect(items).toEqual([
      { kind: "applicationUpdate", notificationId: newest.id, applicationId: declined.applicationId, status: "DECLINED" },
      expect.objectContaining({ kind: "applicationUpdate", applicationId: shortlisted.applicationId, status: "SHORTLISTED" }),
      { kind: "companyInvitations", count: 1 },
      { kind: "finishProfile", item: "headline", percent: 11 },
    ]);
  });
});
