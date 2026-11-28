import { COMPANY_LIMITS } from "@skillprove/shared";
import { describe, expect, it } from "vitest";
import { CompanyDataError, createCompany, getCompany, listMyCompanies, updateCompanyProfile } from "../repositories/companies";
import { createUser, hasNoTestDatabase, useTestDatabase } from "./support";

const data = (name = "Shoqëria Test") => ({ name, description: null, websiteUrl: null, countryCode: "XK" });

describe.skipIf(hasNoTestDatabase)("companies", () => {
  const db = useTestDatabase();

  // Users from createUser have an email, which identity sync stores only once verified.
  const verifiedUser = () => createUser(db);

  it("creates a company with the creator as its only OWNER and an audit record without names", async () => {
    const user = await verifiedUser();
    const company = await createCompany(db, user.id, data(`Shoqëria ${crypto.randomUUID().slice(0, 8)}`));

    expect(company.verificationStatus).toBe("UNVERIFIED");
    expect(company.slug).toMatch(/^shoqeria-[a-z0-9]+$/);
    const members = await db.companyMember.findMany({ where: { companyId: company.id } });
    expect(members).toEqual([expect.objectContaining({ userId: user.id, role: "OWNER", status: "ACTIVE" })]);
    const audit = await db.auditLog.findMany({ where: { companyId: company.id } });
    expect(audit).toEqual([expect.objectContaining({ action: "company.created", actorType: "USER", actorId: user.id, targetType: "company", targetId: company.id, metadata: null })]);
  });

  it("adds a number to a slug that is taken", async () => {
    const name = `Kompania ${crypto.randomUUID().slice(0, 8)}`;
    const first = await createCompany(db, (await verifiedUser()).id, data(name));
    const second = await createCompany(db, (await verifiedUser()).id, data(name));
    expect(second.slug).toBe(`${first.slug}-2`);
  });

  it("refuses a user without a verified email, and creates nothing", async () => {
    const user = await db.user.create({ data: {} });
    await expect(createCompany(db, user.id, data())).rejects.toMatchObject({ reason: "email_unverified" });
    expect(await db.companyMember.count({ where: { userId: user.id } })).toBe(0);
  });

  it("limits how many companies one user creates per day", async () => {
    const user = await verifiedUser();
    for (let i = 0; i < COMPANY_LIMITS.createPerDay; i++) await createCompany(db, user.id, data(`Limit ${crypto.randomUUID().slice(0, 8)}`));
    await expect(createCompany(db, user.id, data(`Limit ${crypto.randomUUID().slice(0, 8)}`))).rejects.toMatchObject({ reason: "limit" });
    // A day later the limit no longer applies.
    const tomorrow = new Date(Date.now() + 25 * 60 * 60 * 1000);
    await expect(createCompany(db, user.id, data(`Limit ${crypto.randomUUID().slice(0, 8)}`), tomorrow)).resolves.toMatchObject({ verificationStatus: "UNVERIFIED" });
  });

  it("updates the profile, audits the changed field names only, and never the verification status", async () => {
    const user = await verifiedUser();
    const company = await createCompany(db, user.id, data(`Profili ${crypto.randomUUID().slice(0, 8)}`));
    const slug = `profili-${crypto.randomUUID().slice(0, 8)}`;
    const updated = await updateCompanyProfile(db, user.id, company.id, {
      name: company.name,
      slug,
      description: "Ndërtojmë softuer.",
      websiteUrl: "https://example.com",
      countryCode: "XK",
      legalName: null,
      registrationNumber: "811234567",
      expectedUpdatedAt: company.updatedAt.toISOString(),
    });
    expect(updated).toMatchObject({ slug, registrationNumber: "811234567", verificationStatus: "UNVERIFIED" });
    const audit = await db.auditLog.findFirst({ where: { companyId: company.id, action: "company.updated" } });
    expect(audit?.metadata).toEqual({ changed: ["slug", "description", "websiteUrl", "registrationNumber"] });
    expect(JSON.stringify(audit?.metadata)).not.toContain("811234567");
  });

  it("refuses a stale update and a slug another company has", async () => {
    const user = await verifiedUser();
    const company = await createCompany(db, user.id, data(`Stale ${crypto.randomUUID().slice(0, 8)}`));
    const other = await createCompany(db, user.id, data(`Other ${crypto.randomUUID().slice(0, 8)}`));
    const profile = { name: company.name, slug: company.slug, description: null, websiteUrl: null, countryCode: "XK", legalName: null, registrationNumber: null };

    await expect(updateCompanyProfile(db, user.id, company.id, { ...profile, expectedUpdatedAt: "2020-01-01T00:00:00.000Z" })).rejects.toMatchObject({ reason: "stale" });
    const taken = updateCompanyProfile(db, user.id, company.id, { ...profile, slug: other.slug, expectedUpdatedAt: company.updatedAt.toISOString() });
    await expect(taken).rejects.toBeInstanceOf(CompanyDataError);
    await expect(taken).rejects.toMatchObject({ reason: "duplicate", field: "slug" });
  });

  it("lists only active memberships in companies that still exist", async () => {
    const user = await verifiedUser();
    const kept = await createCompany(db, user.id, data(`Kept ${crypto.randomUUID().slice(0, 8)}`));
    const removed = await createCompany(db, user.id, data(`Removed ${crypto.randomUUID().slice(0, 8)}`));
    const deleted = await createCompany(db, user.id, data(`Deleted ${crypto.randomUUID().slice(0, 8)}`));
    // A company keeps an active owner (database trigger), so someone else owns it before this user leaves.
    await db.companyMember.create({ data: { companyId: removed.id, userId: (await verifiedUser()).id, role: "OWNER" } });
    await db.companyMember.updateMany({ where: { companyId: removed.id, userId: user.id }, data: { status: "REMOVED", removedAt: new Date() } });
    await db.company.update({ where: { id: deleted.id }, data: { deletedAt: new Date() } });

    expect(await listMyCompanies(db, user.id)).toEqual([{ companyId: kept.id, name: kept.name, slug: kept.slug, role: "OWNER", verificationStatus: "UNVERIFIED" }]);
    expect(await getCompany(db, deleted.id)).toBeNull();
  });
});
