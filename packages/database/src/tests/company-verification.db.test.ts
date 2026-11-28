import { describe, expect, it } from "vitest";
import { createCompany } from "../repositories/companies";
import { getVerificationStatus, listPendingVerificationRequests, reviewVerificationRequest, submitVerificationRequest } from "../repositories/company-verification";
import { createUser, hasNoTestDatabase, useTestDatabase } from "./support";

describe.skipIf(hasNoTestDatabase)("company verification", () => {
  const db = useTestDatabase();

  async function company() {
    const owner = await createUser(db);
    const created = await createCompany(db, owner.id, { name: `Ver ${crypto.randomUUID().slice(0, 8)}`, description: null, websiteUrl: null, countryCode: "XK" });
    return { owner, companyId: created.id };
  }
  const details = { legalName: "Shoqëria Test SH.P.K.", registrationNumber: "811234567", websiteUrl: "https://example.com", contactEmail: "HR@Example.com" };

  it("lets an owner request verification, making the company PENDING and filling its profile; the audit has no email", async () => {
    const { owner, companyId } = await company();
    const request = await submitVerificationRequest(db, owner.id, companyId, details);
    expect(request).toMatchObject({ status: "PENDING", contactEmail: "hr@example.com" });
    expect(await db.company.findUniqueOrThrow({ where: { id: companyId } })).toMatchObject({ verificationStatus: "PENDING", legalName: details.legalName, registrationNumber: "811234567", websiteUrl: "https://example.com" });
    const audit = await db.auditLog.findFirstOrThrow({ where: { companyId, action: "company.verification_requested" } });
    expect(JSON.stringify(audit)).not.toContain("example.com");
    expect((await getVerificationStatus(db, companyId))?.latest).toMatchObject({ status: "PENDING", reviewedAt: null });
  });

  it("refuses non-owners, a second request while pending, and a verified company", async () => {
    const { owner, companyId } = await company();
    const admin = await createUser(db);
    await db.companyMember.create({ data: { companyId, userId: admin.id, role: "ADMIN" } });
    await expect(submitVerificationRequest(db, admin.id, companyId, details)).rejects.toMatchObject({ reason: "forbidden", field: "owner" });

    await submitVerificationRequest(db, owner.id, companyId, details);
    await expect(submitVerificationRequest(db, owner.id, companyId, details)).rejects.toMatchObject({ reason: "duplicate", field: "verification" });
    await reviewVerificationRequest(db, { type: "SYSTEM" }, companyId, "VERIFIED", null);
    await expect(submitVerificationRequest(db, owner.id, companyId, details)).rejects.toMatchObject({ reason: "duplicate", field: "verification" });
  });

  it("verifies: sets verifiedAt, records the admin, audits the decision and notifies the owners", async () => {
    const { owner, companyId } = await company();
    await submitVerificationRequest(db, owner.id, companyId, details);
    expect((await listPendingVerificationRequests(db)).some((r) => r.companyId === companyId)).toBe(true);

    const admin = await createUser(db);
    await db.platformAdmin.create({ data: { userId: admin.id, role: "ADMIN" } });
    const reviewed = await reviewVerificationRequest(db, { type: "PLATFORM_ADMIN", userId: admin.id }, companyId, "VERIFIED", null);
    expect(reviewed).toMatchObject({ status: "APPROVED" });
    const row = await db.company.findUniqueOrThrow({ where: { id: companyId } });
    expect(row.verificationStatus).toBe("VERIFIED");
    expect(row.verifiedAt).not.toBeNull();
    expect(await db.companyVerificationRequest.findUniqueOrThrow({ where: { id: reviewed.id } })).toMatchObject({ reviewerType: "PLATFORM_ADMIN", reviewedById: admin.id });
    expect(await db.auditLog.findFirstOrThrow({ where: { companyId, action: "company.verification_reviewed" } })).toMatchObject({ actorType: "PLATFORM_ADMIN", actorId: admin.id, metadata: { decision: "VERIFIED" } });
    expect(await db.notification.findFirstOrThrow({ where: { userId: owner.id, template: "notifications.companyVerified" } })).toMatchObject({ payload: { companyId } });
    expect((await listPendingVerificationRequests(db)).some((r) => r.companyId === companyId)).toBe(false);
  });

  it("rejects with a note the owners see, after which they can ask again", async () => {
    const { owner, companyId } = await company();
    await submitVerificationRequest(db, owner.id, companyId, details);
    await reviewVerificationRequest(db, { type: "SYSTEM" }, companyId, "REJECTED", "The NUI does not match the business register.");
    const status = await getVerificationStatus(db, companyId);
    expect(status).toMatchObject({ status: "REJECTED", verifiedAt: null, latest: { status: "REJECTED", reviewNote: "The NUI does not match the business register." } });
    await expect(submitVerificationRequest(db, owner.id, companyId, { ...details, registrationNumber: "811234568" })).resolves.toMatchObject({ status: "PENDING" });
  });

  it("refuses a review when nothing is pending", async () => {
    const { companyId } = await company();
    await expect(reviewVerificationRequest(db, { type: "SYSTEM" }, companyId, "VERIFIED", null)).rejects.toMatchObject({ reason: "not_found" });
  });

  describe("database rules (migration 20261130100000_company_verification_requests)", () => {
    it("allows one pending request per company and keeps reviews consistent, even bypassing the repository", async () => {
      const { companyId } = await company();
      const row = { companyId, legalName: "X", registrationNumber: "1", websiteUrl: "https://x.test", contactEmail: "a@x.test" };
      await db.companyVerificationRequest.create({ data: row });
      await expect(db.companyVerificationRequest.create({ data: row })).rejects.toThrow();
      await expect(db.companyVerificationRequest.create({ data: { ...row, status: "APPROVED" } })).rejects.toThrow(/review_consistent/);
      await expect(db.companyVerificationRequest.create({ data: { ...row, status: "REJECTED", reviewedAt: new Date(), reviewerType: "SYSTEM", contactEmail: "A@X.test" } })).rejects.toThrow(/lowercase/);
      await expect(db.companyVerificationRequest.create({ data: { ...row, status: "REJECTED", reviewedAt: new Date(), reviewerType: "SYSTEM", registrationNumber: "NUI1" } })).rejects.toThrow(/digits/);
    });
  });
});
