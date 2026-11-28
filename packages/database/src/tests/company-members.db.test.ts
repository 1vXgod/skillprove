import { describe, expect, it } from "vitest";
import { createCompany } from "../repositories/companies";
import { anonymizeIdentity } from "../repositories/identity";
import { listCompanyMembers, removeCompanyMember, updateCompanyMember } from "../repositories/company-members";
import { createUser, hasNoTestDatabase, useTestDatabase } from "./support";

describe.skipIf(hasNoTestDatabase)("company members", () => {
  const db = useTestDatabase();

  /** A company with its OWNER, plus members with the given roles. */
  async function team(...roles: ("OWNER" | "ADMIN" | "RECRUITER" | "VIEWER")[]) {
    const owner = await createUser(db);
    const company = await createCompany(db, owner.id, { name: `Team ${crypto.randomUUID().slice(0, 8)}`, description: null, websiteUrl: null, countryCode: "XK" });
    const ownerMember = await db.companyMember.findUniqueOrThrow({ where: { companyId_userId: { companyId: company.id, userId: owner.id } } });
    const others = [];
    for (const role of roles) {
      const user = await createUser(db);
      others.push({ user, member: await db.companyMember.create({ data: { companyId: company.id, userId: user.id, role } }) });
    }
    return { company, owner, ownerMember, others };
  }

  it("lists active and suspended members with their email, owners first, without removed ones", async () => {
    const { company, owner, others } = await team("RECRUITER", "VIEWER");
    await db.companyMember.update({ where: { id: others[1]!.member.id }, data: { status: "REMOVED", removedAt: new Date() } });
    const list = await listCompanyMembers(db, company.id);
    expect(list.map((m) => [m.role, m.email])).toEqual([
      ["OWNER", owner.email],
      ["RECRUITER", others[0]!.user.email],
    ]);
  });

  it("lets an admin change a recruiter's role and audits it without emails", async () => {
    const { company, others } = await team("ADMIN", "RECRUITER");
    const [admin, recruiter] = others;
    const updated = await updateCompanyMember(db, admin!.user.id, company.id, recruiter!.member.id, { role: "VIEWER" });
    expect(updated.role).toBe("VIEWER");
    const audit = await db.auditLog.findFirst({ where: { companyId: company.id, action: "company.member_updated" } });
    expect(audit?.metadata).toEqual({ from: { role: "RECRUITER", status: "ACTIVE" }, to: { role: "VIEWER", status: "ACTIVE" } });
    expect(JSON.stringify(audit)).not.toContain("@");
  });

  it("refuses changes to one's own membership", async () => {
    const { company, owner, ownerMember } = await team("ADMIN");
    await expect(updateCompanyMember(db, owner.id, company.id, ownerMember.id, { role: "ADMIN" })).rejects.toMatchObject({ reason: "forbidden", field: "self" });
    await expect(removeCompanyMember(db, owner.id, company.id, ownerMember.id)).rejects.toMatchObject({ reason: "forbidden", field: "self" });
  });

  it("lets only an owner make, change or remove owners", async () => {
    const { company, owner, ownerMember, others } = await team("ADMIN", "RECRUITER");
    const [admin, recruiter] = others;
    await expect(updateCompanyMember(db, admin!.user.id, company.id, recruiter!.member.id, { role: "OWNER" })).rejects.toMatchObject({ reason: "forbidden", field: "owner" });
    await expect(updateCompanyMember(db, admin!.user.id, company.id, ownerMember.id, { status: "SUSPENDED" })).rejects.toMatchObject({ reason: "forbidden", field: "owner" });
    await expect(removeCompanyMember(db, admin!.user.id, company.id, ownerMember.id)).rejects.toMatchObject({ reason: "forbidden", field: "owner" });

    const promoted = await updateCompanyMember(db, owner.id, company.id, recruiter!.member.id, { role: "OWNER" });
    expect(promoted.role).toBe("OWNER");
    // With two owners, one owner can step the other down.
    await expect(updateCompanyMember(db, recruiter!.user.id, company.id, ownerMember.id, { role: "ADMIN" })).resolves.toMatchObject({ role: "ADMIN" });
  });

  it("removes a member by status, keeping the row", async () => {
    const { company, owner, others } = await team("VIEWER");
    await removeCompanyMember(db, owner.id, company.id, others[0]!.member.id);
    const row = await db.companyMember.findUniqueOrThrow({ where: { id: others[0]!.member.id } });
    expect(row.status).toBe("REMOVED");
    expect(row.removedAt).not.toBeNull();
    await expect(updateCompanyMember(db, owner.id, company.id, others[0]!.member.id, { status: "ACTIVE" })).rejects.toMatchObject({ reason: "not_found" });
  });

  it("refuses a member from another company as not found", async () => {
    const a = await team();
    const b = await team("VIEWER");
    await expect(updateCompanyMember(db, a.owner.id, a.company.id, b.others[0]!.member.id, { role: "ADMIN" })).rejects.toMatchObject({ reason: "not_found" });
  });

  describe("database trigger (migration 20261129100000_company_last_owner)", () => {
    it("refuses demoting, suspending, removing or deleting the last active owner, even bypassing the repository", async () => {
      const { ownerMember } = await team("ADMIN");
      for (const data of [{ role: "ADMIN" as const }, { status: "SUSPENDED" as const }, { status: "REMOVED" as const }]) {
        await expect(db.companyMember.update({ where: { id: ownerMember.id }, data })).rejects.toThrow(/company_last_owner/);
      }
      await expect(db.companyMember.delete({ where: { id: ownerMember.id } })).rejects.toThrow(/company_last_owner/);
      expect((await db.companyMember.findUniqueOrThrow({ where: { id: ownerMember.id } })).role).toBe("OWNER");
    });

    it("lets a transaction swap owners by promoting first, and refuses demoting first", async () => {
      const { ownerMember, others } = await team("ADMIN");
      const demoteFirst = db.$transaction(async (tx) => {
        await tx.companyMember.update({ where: { id: ownerMember.id }, data: { role: "ADMIN" } });
        await tx.companyMember.update({ where: { id: others[0]!.member.id }, data: { role: "OWNER" } });
      });
      await expect(demoteFirst).rejects.toThrow(/company_last_owner/);
      expect((await db.companyMember.findUniqueOrThrow({ where: { id: ownerMember.id } })).role).toBe("OWNER");

      await db.$transaction(async (tx) => {
        await tx.companyMember.update({ where: { id: others[0]!.member.id }, data: { role: "OWNER" } });
        await tx.companyMember.update({ where: { id: ownerMember.id }, data: { role: "ADMIN" } });
      });
      expect((await db.companyMember.findUniqueOrThrow({ where: { id: others[0]!.member.id } })).role).toBe("OWNER");
      expect((await db.companyMember.findUniqueOrThrow({ where: { id: ownerMember.id } })).role).toBe("ADMIN");
    });

    it("never blocks deleting the only owner's account, and records the company as missing an owner", async () => {
      const { company, owner } = await team("ADMIN");
      const subject = `user_${crypto.randomUUID()}`;
      await db.user.update({ where: { id: owner.id }, data: { authSubject: subject } });
      await expect(anonymizeIdentity(db, subject)).resolves.toMatchObject({ status: "ANONYMIZED" });
      expect(await db.companyMember.count({ where: { companyId: company.id, role: "OWNER", status: "ACTIVE" } })).toBe(0);
      expect(await db.auditLog.count({ where: { companyId: company.id, action: "company.owner_missing" } })).toBe(1);
    });

    it("does not block a deleted company", async () => {
      const { company, ownerMember } = await team();
      await db.company.update({ where: { id: company.id }, data: { deletedAt: new Date() } });
      await expect(db.companyMember.update({ where: { id: ownerMember.id }, data: { status: "REMOVED", removedAt: new Date() } })).resolves.toMatchObject({ status: "REMOVED" });
    });
  });
});
