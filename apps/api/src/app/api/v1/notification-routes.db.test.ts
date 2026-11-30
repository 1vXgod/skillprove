import { createSign, generateKeyPairSync, randomUUID } from "node:crypto";
import { createPrismaClient, type PrismaClient } from "@skillprove/database";
import { notificationListSchema, notificationSchema } from "@skillprove/validation";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { resetClerkForTests } from "../../../lib/auth/clerk";
import { POST as readRoute } from "./me/notifications/[notificationId]/read/route";
import { POST as readAllRoute } from "./me/notifications/read-all/route";
import { GET as listRoute } from "./me/notifications/route";

/**
 * The notifications API (M10 slice 5) with the real route handlers, guards, Clerk token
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

describe.skipIf(!isLocal)("notifications API routes", () => {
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

  /** A stored notification, `secondsAgo` old. */
  function notify(userId: string, template: string, payload: Record<string, string> | null, secondsAgo = 0) {
    return db().notification.create({
      data: { userId, type: "APPLICATION_UPDATE", template, payload: payload ?? undefined, createdAt: new Date(Date.now() - secondsAgo * 1000) },
    });
  }

  it("requires a session", async () => {
    expect((await call(listRoute, { path: "/me/notifications" })).status).toBe(401);
    expect((await call(readAllRoute, { method: "POST" })).status).toBe(401);
    expect((await call(readRoute, { method: "POST", params: { notificationId: randomUUID() } })).status).toBe(401);
  });

  it("lists only the user's own, newest first, as message and target without the raw payload", async () => {
    const { user, token } = await signedInUser();
    const other = await signedInUser();
    const companyId = randomUUID();
    const jobPostId = randomUUID();
    const applicationId = randomUUID();
    await notify(user.id, "notifications.applicationReceived", { companyId, jobPostId, applicationId, note: "never sent" }, 30);
    await notify(user.id, "notifications.applicationShortlisted", { jobPostId, applicationId }, 20);
    await notify(user.id, "notifications.fromTheFuture", { companyId }, 10);
    await notify(other.user.id, "notifications.companyVerified", { companyId });

    const response = await call(listRoute, { token, path: "/me/notifications" });
    expect(response.status).toBe(200);
    const list = notificationListSchema.parse(response.body.data);
    expect(list.unreadCount).toBe(3);
    expect(list.nextCursor).toBeNull();
    expect(list.items.map((n) => [n.message, n.target?.kind ?? null])).toEqual([
      [null, null],
      ["applicationShortlisted", "myApplication"],
      ["applicationReceived", "applicant"],
    ]);
    expect(list.items[2]?.target).toEqual({ kind: "applicant", companyId, jobPostId, applicationId });
    expect(JSON.stringify(response.body)).not.toContain("never sent");
    expect(JSON.stringify(response.body)).not.toContain("payload");
  });

  it("pages with the cursor and validates the query", async () => {
    const { user, token } = await signedInUser();
    for (let i = 0; i < 3; i++) await notify(user.id, "notifications.companyVerified", { companyId: randomUUID() }, 10 - i);

    const first = notificationListSchema.parse((await call(listRoute, { token, path: "/me/notifications?limit=2" })).body.data);
    expect(first.items).toHaveLength(2);
    expect(first.nextCursor).toBe(first.items[1]?.id);
    const second = notificationListSchema.parse((await call(listRoute, { token, path: `/me/notifications?limit=2&cursor=${first.nextCursor}` })).body.data);
    expect(second.items).toHaveLength(1);
    expect(second.nextCursor).toBeNull();

    for (const query of ["limit=0", "limit=51", "cursor=nope"]) {
      expect((await call(listRoute, { token, path: `/me/notifications?${query}` })).status).toBe(400);
    }
  });

  it("marks one read, keeps the first time on a repeat, and treats anyone else's as not found", async () => {
    const { user, token } = await signedInUser();
    const other = await signedInUser();
    const mine = await notify(user.id, "notifications.applicationDeclined", { jobPostId: randomUUID(), applicationId: randomUUID() });
    const theirs = await notify(other.user.id, "notifications.applicationDeclined", { jobPostId: randomUUID(), applicationId: randomUUID() });

    const first = await call(readRoute, { token, method: "POST", params: { notificationId: mine.id } });
    expect(first.status).toBe(200);
    const readAt = notificationSchema.parse(first.body.data).readAt;
    expect(readAt).not.toBeNull();
    const again = await call(readRoute, { token, method: "POST", params: { notificationId: mine.id } });
    expect(notificationSchema.parse(again.body.data).readAt).toBe(readAt);

    for (const notificationId of [theirs.id, randomUUID(), "not-a-uuid"]) {
      const refused = await call(readRoute, { token, method: "POST", params: { notificationId } });
      expect([refused.status, refused.body.error?.code]).toEqual([404, "NOT_FOUND"]);
    }
    expect((await db().notification.findUniqueOrThrow({ where: { id: theirs.id } })).readAt).toBeNull();
  });

  it("marks all the user's own read and no one else's", async () => {
    const { user, token } = await signedInUser();
    const other = await signedInUser();
    await notify(user.id, "notifications.companyInvitation", { invitationId: randomUUID(), companyId: randomUUID() });
    await notify(user.id, "notifications.companyVerified", { companyId: randomUUID() });
    await notify(other.user.id, "notifications.companyVerified", { companyId: randomUUID() });

    const response = await call(readAllRoute, { token, method: "POST" });
    expect([response.status, response.body.data]).toEqual([200, { unreadCount: 0 }]);
    expect(notificationListSchema.parse((await call(listRoute, { token, path: "/me/notifications" })).body.data).unreadCount).toBe(0);
    expect(await db().notification.count({ where: { userId: other.user.id, readAt: null } })).toBe(1);
  });
});
