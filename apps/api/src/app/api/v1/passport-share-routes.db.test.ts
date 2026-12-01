import { createHash, createSign, generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import { createPrismaClient, type PrismaClient } from "@skillprove/database";
import { passportLinkCreatedSchema, passportLinkListSchema, sharedPassportSchema } from "@skillprove/validation";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { resetClerkForTests } from "../../../lib/auth/clerk";
import { DELETE as revokeRoute } from "./me/passport/links/[linkId]/route";
import { GET as listRoute, POST as createRoute } from "./me/passport/links/route";
import { GET as publicRoute } from "./passport/route";

/**
 * Share links (M11a slice 4) with the real route handlers, guards, Clerk token verification and
 * repositories, against a local database. Every request's console output is captured, and no test
 * may log a share token or its hash. Only localhost databases are accepted here.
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

async function call(handler: Handler, options: { token?: string; method?: string; path?: string; body?: unknown; params?: Record<string, string>; headers?: Record<string, string> } = {}) {
  const request = new Request(`http://localhost:4000/api/v1${options.path ?? "/test"}`, {
    method: options.method ?? "GET",
    headers: { ...(options.token ? { authorization: `Bearer ${options.token}` } : {}), "content-type": "application/json", ...options.headers },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const response = await handler(request, { params: Promise.resolve(options.params ?? {}) } as never);
  return { status: response.status, headers: response.headers, body: (await response.json()) as { success: boolean; data?: unknown; error?: { code: string; fields?: Record<string, string> } } };
}

const savedEnv = { ...process.env };
const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

describe.skipIf(!isLocal)("passport share link API routes", () => {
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

  // Everything logged during a test, checked afterwards for share tokens and their hashes.
  const secrets: string[] = [];
  let spies: MockInstance[] = [];
  beforeEach(() => {
    secrets.length = 0;
    spies = (["log", "info", "warn", "error", "debug"] as const).map((level) => vi.spyOn(console, level));
  });
  afterEach(() => {
    const logged = spies.flatMap((spy) => spy.mock.calls.map((args) => args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" "))).join("\n");
    for (const secret of secrets) expect(logged).not.toContain(secret);
    for (const spy of spies) spy.mockRestore();
  });
  const remember = (shareToken: string) => secrets.push(shareToken, sha256(shareToken));

  /** A fresh client address per call site, so rate limits from one test never reach another. */
  const address = () => ({ "x-forwarded-for": `${randomUUID()}, 10.0.0.1` });
  const view = (shareToken: string | null, headers: Record<string, string>) =>
    call(publicRoute, { path: "/passport", headers: { ...headers, ...(shareToken === null ? {} : { "x-passport-token": shareToken }) } });
  const create = (token: string, body: unknown = { label: "Teknika interview" }) => call(createRoute, { token, method: "POST", path: "/me/passport/links", body });
  const created = async (token: string, body?: unknown) => {
    const link = passportLinkCreatedSchema.parse((await create(token, body)).body.data);
    remember(link.token);
    return link;
  };

  it("needs a session to manage links, but not to view one", async () => {
    expect((await call(listRoute, { path: "/me/passport/links" })).status).toBe(401);
    expect((await create("")).status).toBe(401);
    expect((await view(null, address())).status).toBe(404);
  });

  it("returns the token once, stores only its hash, never lists it, and expires after 30 days unless told otherwise", async () => {
    const { user, token } = await signedInUser();
    const response = await create(token);
    expect(response.status).toBe(201);
    const first = passportLinkCreatedSchema.parse(response.body.data);
    remember(first.token);
    const stored = await db().passportShareLink.findUniqueOrThrow({ where: { id: first.link.id } });
    expect(stored.tokenHash).toBe(sha256(first.token));
    expect(JSON.stringify(stored)).not.toContain(first.token);
    expect((new Date(first.link.expiresAt ?? 0).getTime() - new Date(first.link.createdAt).getTime()) / 86_400_000).toBe(30);
    expect(first.link).toMatchObject({ label: "Teknika interview", status: "active", viewCount: 0, lastViewedAt: null });

    const never = await created(token, { label: "Portfolio", expiresInDays: null });
    expect(never.link.expiresAt).toBeNull();

    const list = await call(listRoute, { token, path: "/me/passport/links" });
    expect(passportLinkListSchema.parse(list.body.data).items.map((l) => l.label)).toEqual(["Portfolio", "Teknika interview"]);
    expect(JSON.stringify(list.body)).not.toContain(first.token);
    expect(JSON.stringify(list.body)).not.toContain(stored.tokenHash);
    expect(await db().auditLog.count({ where: { action: "passport_link.created", actorId: user.id } })).toBe(2);
  });

  it("validates the label and the expiry", async () => {
    const { token } = await signedInUser();
    const cases: [unknown, string][] = [
      [{ label: "   " }, "label"],
      [{ label: "x".repeat(61) }, "label"],
      [{ label: "Ok", expiresInDays: 14 }, "expiresInDays"],
    ];
    for (const [body, field] of cases) {
      const response = await create(token, body);
      expect(response.status).toBe(400);
      expect(response.body.error?.fields?.[field]).toBeTruthy();
    }
  });

  it("refuses a sixth active link, and revokes only the candidate's own", async () => {
    const { token } = await signedInUser();
    const other = await signedInUser();
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) ids.push((await created(token, { label: `Link ${i}` })).link.id);
    const sixth = await create(token);
    expect([sixth.status, sixth.body.error?.code]).toEqual([409, "LINK_LIMIT"]);

    const revoke = (as: string, linkId: string) => call(revokeRoute, { token: as, method: "DELETE", params: { linkId } });
    expect((await revoke(other.token, ids[0] ?? "")).status).toBe(404);
    expect((await revoke(token, ids[0] ?? "")).body.data).toEqual({ revoked: true });
    expect((await revoke(token, ids[0] ?? "")).status).toBe(200);
    expect((await revoke(token, "not-a-uuid")).status).toBe(404);
    expect((await create(token)).status).toBe(201);
  });

  it("shows verified skills and the link dates only, counts the view, and sends the privacy headers", async () => {
    const { token } = await signedInUser();
    const link = await created(token);
    const response = await view(link.token, address());
    expect(response.status).toBe(200);
    expect(sharedPassportSchema.parse(response.body.data)).toEqual({ skills: [], link: { createdAt: link.link.createdAt, expiresAt: link.link.expiresAt } });
    expect(Object.keys(response.body.data as object).sort()).toEqual(["link", "skills"]);
    expect(response.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");

    const list = passportLinkListSchema.parse((await call(listRoute, { token, path: "/me/passport/links" })).body.data);
    expect(list.items[0]).toMatchObject({ viewCount: 1 });
    expect(list.items[0]?.lastViewedAt).not.toBeNull();
  });

  it("gives the same 404 for unknown, malformed, revoked and expired tokens, and lists expired links as Expired", async () => {
    const { user, token } = await signedInUser();
    const revoked = await created(token);
    await call(revokeRoute, { token, method: "DELETE", params: { linkId: revoked.link.id } });
    const expiredToken = randomBytes(32).toString("base64url");
    remember(expiredToken);
    await db().passportShareLink.create({
      data: { userId: user.id, tokenHash: sha256(expiredToken), label: "Old", createdAt: new Date(Date.now() - 10 * 86_400_000), expiresAt: new Date(Date.now() - 86_400_000) },
    });

    const bodies = new Set<string>();
    for (const shareToken of [randomBytes(32).toString("base64url"), "short", revoked.token, expiredToken]) {
      const response = await view(shareToken, address());
      expect(response.status).toBe(404);
      expect(response.headers.get("x-robots-tag")).toBe("noindex, nofollow");
      bodies.add(JSON.stringify(response.body));
    }
    expect(bodies.size).toBe(1);

    const list = passportLinkListSchema.parse((await call(listRoute, { token, path: "/me/passport/links" })).body.data);
    expect(list.items.map((l) => [l.label, l.status])).toEqual([["Old", "expired"]]);
  });

  it("blocks an address after 10 failed lookups in 10 minutes, valid tokens included", async () => {
    const { token } = await signedInUser();
    const link = await created(token);
    const headers = address();
    for (let i = 0; i < 10; i++) expect((await view(randomBytes(32).toString("base64url"), headers)).status).toBe(404);
    const blocked = await view(link.token, headers);
    expect([blocked.status, blocked.body.error?.code]).toEqual([429, "RATE_LIMITED"]);
    expect(blocked.headers.get("cache-control")).toBe("no-store");
    // Another address is not affected.
    expect((await view(link.token, address())).status).toBe(200);
  });

  it("allows 30 page loads a minute per address", async () => {
    const { token } = await signedInUser();
    const link = await created(token);
    const headers = address();
    for (let i = 0; i < 30; i++) expect((await view(link.token, headers)).status).toBe(200);
    expect((await view(link.token, headers)).status).toBe(429);
  });
});
