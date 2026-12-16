import { createSign, generateKeyPairSync, randomUUID } from "node:crypto";
import { createPrismaClient, type PrismaClient } from "@skillprove/database";
import { DISCOVERY_READS_PER_MINUTE } from "@skillprove/shared";
import { discoveredCandidateDetailSchema, discoveryListSchema, savedCandidateListSchema } from "@skillprove/validation";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { resetClerkForTests } from "../../../lib/auth/clerk";
import { GET as oneRoute } from "./companies/[companyId]/discovery/[profileId]/route";
import { GET as listRoute } from "./companies/[companyId]/discovery/route";
import { DELETE as unsaveRoute, PUT as saveRoute } from "./companies/[companyId]/saved-candidates/[profileId]/route";
import { GET as savedRoute } from "./companies/[companyId]/saved-candidates/route";
import { GET as myNotificationsRoute } from "./me/notifications/route";
import { GET as myPreviewRoute } from "./me/profile/preview/route";

/**
 * Candidate discovery (M12 slice 2) with the real route handlers, guards, Clerk token verification
 * and repositories, against a local database. Each test filters on a skill of its own, so candidates
 * from other tests never appear. Checks that need a real verified score are in
 * packages/database/src/tests/candidate-discovery.db.test.ts. Only localhost databases.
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

async function call(handler: Handler, options: { token?: string; method?: string; body?: unknown; params?: Record<string, string>; query?: Record<string, string> } = {}) {
  const search = options.query ? `?${new URLSearchParams(options.query).toString()}` : "";
  const request = new Request(`http://localhost:4000/api/v1/test${search}`, {
    method: options.method ?? "GET",
    headers: { ...(options.token ? { authorization: `Bearer ${options.token}` } : {}), "content-type": "application/json" },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const response = await handler(request, { params: Promise.resolve(options.params ?? {}) } as never);
  return { status: response.status, body: (await response.json()) as { success: boolean; data?: unknown; error?: { code: string } } };
}

const savedEnv = { ...process.env };

type CandidateOptions = {
  name?: string;
  discoverable?: boolean;
  visibility?: "PRIVATE" | "VERIFIED_COMPANIES" | "ALL_COMPANIES" | "PUBLIC";
  showLocation?: boolean;
  showContactEmail?: boolean;
  city?: string | null;
  countryCode?: string;
  level?: "BEGINNER" | "INTERMEDIATE" | "ADVANCED" | "EXPERT" | null;
  workModes?: ("ONSITE" | "HYBRID" | "REMOTE")[];
  employmentTypes?: ("FULL_TIME" | "PART_TIME" | "CONTRACT" | "FREELANCE" | "INTERNSHIP")[];
  status?: "NOT_LOOKING" | "OPEN_TO_OFFERS" | "ACTIVELY_LOOKING";
  suspended?: boolean;
};

describe.skipIf(!isLocal)("candidate discovery API routes", () => {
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

  /** A company (verified unless asked) with one member of each role, a skill of its own and an onsite job in Prishtinë needing it. */
  async function team(options: { verified?: boolean } = {}) {
    const company = await db().company.create({
      data: { name: "Teknika", slug: `teknika-${randomUUID()}`, ...(options.verified === false ? {} : { verificationStatus: "VERIFIED" as const, verifiedAt: new Date() }) },
    });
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
    if (options.verified !== false) await db().jobPost.update({ where: { id: job.id }, data: { status: "OPEN", publishedAt: new Date() } });
    return { companyId: company.id, jobId: job.id, skillId: skill.id, ...roles };
  }

  /** A candidate with a self-reported level in the given skill. Discoverable to verified companies unless asked otherwise. */
  async function candidate(skillId: string, options: CandidateOptions = {}) {
    const signedIn = await signedInUser();
    const profile = await db().candidateProfile.create({
      data: {
        userId: signedIn.user.id,
        fullName: options.name ?? "Arta Krasniqi",
        city: options.city === undefined ? "Prishtinë" : options.city,
        countryCode: options.countryCode ?? "XK",
        contactEmail: "candidate@example.com",
        privacySettings: {
          create: {
            isDiscoverable: options.discoverable ?? true,
            visibility: options.visibility ?? "VERIFIED_COMPANIES",
            showLocation: options.showLocation ?? true,
            showContactEmail: options.showContactEmail ?? false,
          },
        },
        availability: { create: { workModes: options.workModes ?? ["ONSITE"], employmentTypes: options.employmentTypes ?? ["FULL_TIME"], status: options.status ?? "ACTIVELY_LOOKING" } },
      },
    });
    if (options.level !== null) await db().userSkill.create({ data: { userId: signedIn.user.id, skillId, selfReportedLevel: options.level ?? "ADVANCED" } });
    if (options.suspended) await db().user.update({ where: { id: signedIn.user.id }, data: { status: "SUSPENDED" } });
    return { ...signedIn, profileId: profile.id };
  }

  const list = async (token: string, companyId: string, query: Record<string, string>) => {
    const response = await call(listRoute, { token, params: { companyId }, query });
    expect(response.status).toBe(200);
    return discoveryListSchema.parse(response.body.data);
  };

  it("is only for owners, admins and recruiters of a verified company, and needs sign-in", async () => {
    const t = await team();
    const c = await candidate(t.skillId);
    const params = { companyId: t.companyId };
    const one = { companyId: t.companyId, profileId: c.profileId };
    for (const allowed of [t.owner, t.admin, t.recruiter]) {
      expect((await call(listRoute, { token: allowed.token, params })).status).toBe(200);
      expect((await call(oneRoute, { token: allowed.token, params: one })).status).toBe(200);
      expect((await call(savedRoute, { token: allowed.token, params })).status).toBe(200);
    }
    for (const refused of [t.reviewer, t.viewer]) {
      expect((await call(listRoute, { token: refused.token, params })).status).toBe(403);
      expect((await call(oneRoute, { token: refused.token, params: one })).status).toBe(403);
      expect((await call(savedRoute, { token: refused.token, params })).status).toBe(403);
      expect((await call(saveRoute, { token: refused.token, method: "PUT", params: one })).status).toBe(403);
      expect((await call(unsaveRoute, { token: refused.token, method: "DELETE", params: one })).status).toBe(403);
    }
    // Another company's member gets the same 403 as for an unknown company.
    const other = await team();
    expect((await call(listRoute, { token: other.recruiter.token, params })).status).toBe(403);
    expect((await call(listRoute, { params })).status).toBe(401);

    const unverified = await team({ verified: false });
    const theirs = { companyId: unverified.companyId };
    for (const handler of [listRoute, savedRoute]) {
      expect(await call(handler, { token: unverified.owner.token, params: theirs })).toMatchObject({ status: 403, body: { error: { code: "COMPANY_UNVERIFIED" } } });
    }
    expect((await call(oneRoute, { token: unverified.owner.token, params: { ...theirs, profileId: c.profileId } })).body.error?.code).toBe("COMPANY_UNVERIFIED");
    expect((await call(saveRoute, { token: unverified.owner.token, method: "PUT", params: { ...theirs, profileId: c.profileId } })).body.error?.code).toBe("COMPANY_UNVERIFIED");
  });

  it("lists only active candidates who are discoverable and visible to verified companies", async () => {
    const t = await team();
    const shown = await candidate(t.skillId, { name: "Shown" });
    const allCompanies = await candidate(t.skillId, { name: "All companies", visibility: "ALL_COMPANIES" });
    const notDiscoverable = await candidate(t.skillId, { discoverable: false });
    const privateProfile = await candidate(t.skillId, { visibility: "PRIVATE" });
    const suspended = await candidate(t.skillId, { suspended: true });

    const result = await list(t.recruiter.token, t.companyId, { skillIds: t.skillId });
    expect(result.items.map((i) => i.id).sort()).toEqual([shown.profileId, allCompanies.profileId].sort());
    expect(result).toMatchObject({ total: 2, truncated: false, page: 1, pageSize: 20 });
    expect(result.items.every((i) => i.fit === null)).toBe(true);

    for (const hidden of [notDiscoverable, privateProfile, suspended]) {
      expect((await call(oneRoute, { token: t.recruiter.token, params: { companyId: t.companyId, profileId: hidden.profileId } })).status).toBe(404);
      expect((await call(saveRoute, { token: t.recruiter.token, method: "PUT", params: { companyId: t.companyId, profileId: hidden.profileId } })).status).toBe(404);
    }
    expect((await call(oneRoute, { token: t.recruiter.token, params: { companyId: t.companyId, profileId: randomUUID() } })).status).toBe(404);
    expect((await call(oneRoute, { token: t.recruiter.token, params: { companyId: t.companyId, profileId: "not-an-id" } })).status).toBe(404);
  });

  it("leaves out the company's own active and suspended members, with the same 404 as an unknown profile; a removed member appears again", async () => {
    const t = await team();
    const outsider = await candidate(t.skillId, { name: "Outsider" });
    const joined = async (status: "ACTIVE" | "SUSPENDED" | "REMOVED") => {
      const c = await candidate(t.skillId, { name: status });
      await db().companyMember.create({ data: { companyId: t.companyId, userId: c.user.id, role: "VIEWER", status, removedAt: status === "REMOVED" ? new Date() : null } });
      return c;
    };
    const [active, suspended, removed] = [await joined("ACTIVE"), await joined("SUSPENDED"), await joined("REMOVED")];

    const result = await list(t.recruiter.token, t.companyId, { skillIds: t.skillId });
    expect(result.items.map((i) => i.id).sort()).toEqual([outsider.profileId, removed.profileId].sort());
    for (const member of [active, suspended]) {
      expect((await call(oneRoute, { token: t.recruiter.token, params: { companyId: t.companyId, profileId: member.profileId } })).status).toBe(404);
      expect((await call(saveRoute, { token: t.recruiter.token, method: "PUT", params: { companyId: t.companyId, profileId: member.profileId } })).status).toBe(404);
    }
    // Another verified company sees them like anyone else.
    const other = await team();
    const elsewhere = await list(other.recruiter.token, other.companyId, { skillIds: t.skillId });
    expect(elsewhere.items.map((i) => i.id)).toEqual(expect.arrayContaining([active.profileId, suspended.profileId]));
  });

  it("never shows, filters on or ranks by a hidden location", async () => {
    const t = await team();
    const marker = randomUUID();
    const city = `Hidden-${marker}`;
    const showsCity = await candidate(t.skillId, { name: "Shows", city });
    const hidesCity = await candidate(t.skillId, { name: "Hides", city, showLocation: false });
    const noCity = await candidate(t.skillId, { name: "Never entered", city: null, showLocation: false });

    // A city filter matches only candidates who show it (case does not matter).
    const byCity = await list(t.recruiter.token, t.companyId, { skillIds: t.skillId, city: city.toLowerCase() });
    expect(byCity.items.map((i) => i.id)).toEqual([showsCity.profileId]);

    const ranked = await list(t.recruiter.token, t.companyId, { skillIds: t.skillId, jobId: t.jobId });
    const hidden = ranked.items.find((i) => i.id === hidesCity.profileId)!;
    const never = ranked.items.find((i) => i.id === noCity.profileId)!;
    expect(hidden.location).toBeNull();
    expect(JSON.stringify(ranked.items.filter((i) => i.id !== showsCity.profileId))).not.toContain(marker);
    // A hidden location counts exactly like one never entered.
    expect(hidden.fit).toEqual(never.fit);

    const detail = discoveredCandidateDetailSchema.parse(
      (await call(oneRoute, { token: t.recruiter.token, params: { companyId: t.companyId, profileId: hidesCity.profileId }, query: { jobId: t.jobId } })).body.data,
    );
    expect(detail.candidate.location).toBeNull();
    expect(detail.fit).toEqual(hidden.fit);
    expect(JSON.stringify(detail)).not.toContain(marker);
  });

  it("ranks by fit for the chosen job, stable across pages, and the detail fit matches the list", async () => {
    const t = await team();
    const expert = await candidate(t.skillId, { name: "Expert", level: "EXPERT" });
    const beginner = await candidate(t.skillId, { name: "Beginner", level: "BEGINNER" });
    const remote = await candidate(t.skillId, { name: "Remote only", level: "EXPERT", workModes: ["REMOTE"] });
    const intermediate = await candidate(t.skillId, { name: "Intermediate", level: "INTERMEDIATE" });

    const all = await list(t.owner.token, t.companyId, { skillIds: t.skillId, jobId: t.jobId });
    const fits = all.items.map((i) => i.fit!.fit);
    expect(fits).toEqual([...fits].sort((a, b) => b - a));
    // fit-v1 gives a self-reported Expert and Intermediate the same credit for an Intermediate minimum;
    // a tie goes to the most recently updated profile. A logistics mismatch and a level below the minimum rank lower.
    expect(all.items.map((i) => i.id)).toEqual([intermediate.profileId, expert.profileId, remote.profileId, beginner.profileId]);
    expect(all.items[0]!.fit!.fit).toBe(all.items[1]!.fit!.fit);
    expect(all.items.every((i) => i.fit?.version === "fit-v1")).toBe(true);

    const first = await list(t.owner.token, t.companyId, { skillIds: t.skillId, jobId: t.jobId, pageSize: "2" });
    const second = await list(t.owner.token, t.companyId, { skillIds: t.skillId, jobId: t.jobId, pageSize: "2", page: "2" });
    expect([...first.items, ...second.items].map((i) => i.id)).toEqual(all.items.map((i) => i.id));
    expect(first.total).toBe(4);

    for (const item of all.items) {
      const detail = discoveredCandidateDetailSchema.parse((await call(oneRoute, { token: t.owner.token, params: { companyId: t.companyId, profileId: item.id }, query: { jobId: t.jobId } })).body.data);
      expect(detail.fit).toEqual(item.fit);
    }
  });

  it("filters by work mode, employment type, availability and country, and refuses bad queries", async () => {
    const t = await team();
    const onsite = await candidate(t.skillId, { workModes: ["ONSITE"], employmentTypes: ["FULL_TIME"], status: "ACTIVELY_LOOKING" });
    const remote = await candidate(t.skillId, { workModes: ["REMOTE", "HYBRID"], employmentTypes: ["CONTRACT"], status: "OPEN_TO_OFFERS", countryCode: "AL", city: "Tiranë" });
    const ids = async (query: Record<string, string>) => (await list(t.recruiter.token, t.companyId, { skillIds: t.skillId, ...query })).items.map((i) => i.id);

    expect(await ids({ workModes: "HYBRID" })).toEqual([remote.profileId]);
    expect((await ids({ workModes: "ONSITE,REMOTE" })).sort()).toEqual([onsite.profileId, remote.profileId].sort());
    expect(await ids({ employmentTypes: "FULL_TIME" })).toEqual([onsite.profileId]);
    expect(await ids({ availabilityStatuses: "OPEN_TO_OFFERS" })).toEqual([remote.profileId]);
    expect(await ids({ countryCode: "al" })).toEqual([remote.profileId]);
    expect(await ids({ countryCode: "XK", workModes: "HYBRID" })).toEqual([]);
    expect(await ids({ skillIds: randomUUID() })).toEqual([]);

    const bad: Record<string, string>[] = [{ pageSize: "51" }, { page: "0" }, { workModes: "BEACH" }, { verifiedOnly: "yes" }, { countryCode: "XKX" }, { jobId: "nope" }, { skillIds: Array.from({ length: 11 }, () => randomUUID()).join(",") }];
    for (const query of bad) {
      expect((await call(listRoute, { token: t.recruiter.token, params: { companyId: t.companyId }, query })).status).toBe(400);
    }
  });

  it("ranks only by the company's own jobs that are not closed", async () => {
    const t = await team();
    const other = await team();
    await candidate(t.skillId);
    const params = { companyId: t.companyId };
    expect((await call(listRoute, { token: t.recruiter.token, params, query: { jobId: other.jobId } })).status).toBe(404);
    expect((await call(listRoute, { token: t.recruiter.token, params, query: { jobId: randomUUID() } })).status).toBe(404);
    await db().jobPost.update({ where: { id: t.jobId }, data: { status: "CLOSED", closedAt: new Date() } });
    expect((await call(listRoute, { token: t.recruiter.token, params, query: { jobId: t.jobId } })).status).toBe(404);
  });

  it("shows contact details only when the candidate shows them, and never in a list", async () => {
    const t = await team();
    const quiet = await candidate(t.skillId);
    const open = await candidate(t.skillId, { showContactEmail: true });
    const detail = async (profileId: string) => discoveredCandidateDetailSchema.parse((await call(oneRoute, { token: t.recruiter.token, params: { companyId: t.companyId, profileId } })).body.data);
    expect((await detail(quiet.profileId)).candidate.contact).toBeNull();
    expect(JSON.stringify(await detail(quiet.profileId))).not.toContain("candidate@example.com");
    expect((await detail(open.profileId)).candidate.contact?.email).toBe("candidate@example.com");
    expect(JSON.stringify(await list(t.recruiter.token, t.companyId, { skillIds: t.skillId }))).not.toContain("candidate@example.com");
  });

  it("saves privately: idempotent, audited with IDs only, per company, and the candidate is never told", async () => {
    const t = await team();
    const other = await team();
    const c = await candidate(t.skillId);
    const params = { companyId: t.companyId, profileId: c.profileId };
    const previewBefore = (await call(myPreviewRoute, { token: c.token })).body;

    expect((await call(saveRoute, { token: t.recruiter.token, method: "PUT", params })).body.data).toEqual({ saved: true });
    expect((await call(saveRoute, { token: t.owner.token, method: "PUT", params })).status).toBe(200);
    expect(await db().savedCandidate.count({ where: { companyId: t.companyId, candidateUserId: c.user.id } })).toBe(1);
    const audits = await db().auditLog.findMany({ where: { companyId: t.companyId, action: "saved_candidate.saved" } });
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ targetType: "user", targetId: c.user.id, actorId: t.recruiter.user.id, metadata: {} });

    const saved = savedCandidateListSchema.parse((await call(savedRoute, { token: t.admin.token, params: { companyId: t.companyId } })).body.data);
    expect(saved.items.map((i) => i.id)).toEqual([c.profileId]);
    expect(saved.items[0]).toMatchObject({ saved: true, fit: null });
    const withFit = savedCandidateListSchema.parse((await call(savedRoute, { token: t.admin.token, params: { companyId: t.companyId }, query: { jobId: t.jobId } })).body.data);
    expect(withFit.items[0]?.fit?.version).toBe("fit-v1");
    expect((await list(t.recruiter.token, t.companyId, { skillIds: t.skillId })).items[0]).toMatchObject({ id: c.profileId, saved: true });
    // Another company sees none of it.
    expect(savedCandidateListSchema.parse((await call(savedRoute, { token: other.recruiter.token, params: { companyId: other.companyId } })).body.data).items).toEqual([]);
    expect((await list(other.recruiter.token, other.companyId, { skillIds: t.skillId })).items[0]).toMatchObject({ id: c.profileId, saved: false });

    // The candidate is never told: no notification, and their own endpoints are unchanged.
    expect(await db().notification.count({ where: { userId: c.user.id } })).toBe(0);
    expect(((await call(myNotificationsRoute, { token: c.token })).body.data as { items: unknown[] }).items).toEqual([]);
    const previewAfter = (await call(myPreviewRoute, { token: c.token })).body;
    expect(previewAfter).toEqual(previewBefore);
    expect(JSON.stringify(previewAfter)).not.toContain(t.companyId);

    // Someone who stops being discoverable drops out of the saved list, and can still be removed.
    await db().candidatePrivacySettings.update({ where: { profileId: c.profileId }, data: { isDiscoverable: false } });
    expect(savedCandidateListSchema.parse((await call(savedRoute, { token: t.admin.token, params: { companyId: t.companyId } })).body.data).items).toEqual([]);
    expect((await call(unsaveRoute, { token: t.recruiter.token, method: "DELETE", params })).body.data).toEqual({ saved: false });
    expect((await call(unsaveRoute, { token: t.recruiter.token, method: "DELETE", params })).status).toBe(200);
    expect(await db().savedCandidate.count({ where: { companyId: t.companyId } })).toBe(0);
    expect(await db().auditLog.count({ where: { companyId: t.companyId, action: "saved_candidate.removed", targetId: c.user.id } })).toBe(1);
  });

  it(`limits discovery reads to ${DISCOVERY_READS_PER_MINUTE} a minute per company, without affecting another company`, async () => {
    const t = await team();
    const other = await team();
    const c = await candidate(t.skillId);
    const one = { companyId: t.companyId, profileId: c.profileId };
    // Start right after a window begins, so the test never straddles two windows.
    const msIntoWindow = Date.now() % 60_000;
    if (msIntoWindow > 50_000) await new Promise((resolve) => setTimeout(resolve, 60_000 - msIntoWindow + 100));
    // Fill the company's current window up to one read below the limit, as that many reads would.
    const windowStart = new Date(Math.floor(Date.now() / 60_000) * 60_000);
    await db().rateLimitBucket.create({ data: { key: `discovery:${t.companyId}`, windowStart, count: DISCOVERY_READS_PER_MINUTE - 1 } });

    expect((await call(listRoute, { token: t.recruiter.token, params: { companyId: t.companyId } })).status).toBe(200);
    // The limit is per company: every member and every read endpoint shares it.
    for (const [handler, params] of [[listRoute, { companyId: t.companyId }], [oneRoute, one], [savedRoute, { companyId: t.companyId }]] as const) {
      expect(await call(handler, { token: t.owner.token, params })).toMatchObject({ status: 429, body: { error: { code: "RATE_LIMITED" } } });
    }
    // Another company is not affected, reading the same candidate.
    expect((await call(listRoute, { token: other.recruiter.token, params: { companyId: other.companyId } })).status).toBe(200);
    expect((await call(oneRoute, { token: other.recruiter.token, params: { companyId: other.companyId, profileId: c.profileId } })).status).toBe(200);
    // Saving is not a read and is not limited.
    expect((await call(saveRoute, { token: t.recruiter.token, method: "PUT", params: one })).status).toBe(200);
  }, 90_000);
});
