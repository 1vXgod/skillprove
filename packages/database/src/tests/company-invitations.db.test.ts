import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createCompany } from "../repositories/companies";
import { acceptInvitation, createInvitation, listMyInvitations, listPendingInvitations, MAX_PENDING_INVITATIONS, revokeInvitation } from "../repositories/company-invitations";
import { createUser, hasNoTestDatabase, useTestDatabase } from "./support";

describe.skipIf(hasNoTestDatabase)("company invitations", () => {
  const db = useTestDatabase();

  async function company() {
    const owner = await createUser(db);
    const created = await createCompany(db, owner.id, { name: `Inv ${crypto.randomUUID().slice(0, 8)}`, description: null, websiteUrl: null, countryCode: "XK" });
    return { owner, companyId: created.id };
  }
  const freshEmail = () => `${crypto.randomUUID()}@test.invalid`;

  it("stores only the token's hash, returns the token once and audits without the email", async () => {
    const { owner, companyId } = await company();
    const email = freshEmail().toUpperCase();
    const { invitation, token } = await createInvitation(db, owner.id, companyId, { email, role: "RECRUITER" });
    expect(invitation).toMatchObject({ email: email.toLowerCase(), role: "RECRUITER", status: "PENDING" });
    const row = await db.companyInvitation.findUniqueOrThrow({ where: { id: invitation.id } });
    expect(row.tokenHash).toBe(createHash("sha256").update(token).digest("hex"));
    expect(row.tokenHash).not.toContain(token);
    expect(row.expiresAt.getTime() - row.createdAt.getTime()).toBeGreaterThan(6.9 * 86_400_000);
    const audit = await db.auditLog.findFirstOrThrow({ where: { targetId: invitation.id } });
    expect(JSON.stringify(audit)).not.toContain(email.toLowerCase());
    expect(JSON.stringify(audit)).not.toContain(token);
  });

  it("notifies an invitee who already has an account, with IDs only", async () => {
    const { owner, companyId } = await company();
    const invitee = await createUser(db);
    const { invitation } = await createInvitation(db, owner.id, companyId, { email: invitee.email!, role: "VIEWER" });
    const note = await db.notification.findFirstOrThrow({ where: { userId: invitee.id, type: "COMPANY_INVITATION" } });
    expect(note.payload).toEqual({ invitationId: invitation.id, companyId });
    expect(await listMyInvitations(db, invitee.id)).toEqual([expect.objectContaining({ id: invitation.id, companyId, role: "VIEWER" })]);
  });

  it("refuses a second pending invitation, an existing member, an admin inviting an owner, and past the cap", async () => {
    const { owner, companyId } = await company();
    const email = freshEmail();
    await createInvitation(db, owner.id, companyId, { email, role: "VIEWER" });
    await expect(createInvitation(db, owner.id, companyId, { email, role: "ADMIN" })).rejects.toMatchObject({ reason: "duplicate", field: "email" });
    await expect(createInvitation(db, owner.id, companyId, { email: owner.email!, role: "VIEWER" })).rejects.toMatchObject({ reason: "duplicate", field: "email" });

    const admin = await createUser(db);
    await db.companyMember.create({ data: { companyId, userId: admin.id, role: "ADMIN" } });
    await expect(createInvitation(db, admin.id, companyId, { email: freshEmail(), role: "OWNER" })).rejects.toMatchObject({ reason: "forbidden", field: "owner" });

    // Fill up to the cap in one insert; the limit itself is checked through the repository.
    const pending = await db.companyInvitation.count({ where: { companyId, status: "PENDING" } });
    await db.companyInvitation.createMany({
      data: Array.from({ length: MAX_PENDING_INVITATIONS - pending }, () => ({ companyId, email: freshEmail(), role: "VIEWER" as const, tokenHash: crypto.randomUUID(), expiresAt: new Date(Date.now() + 86_400_000) })),
    });
    await expect(createInvitation(db, owner.id, companyId, { email: freshEmail(), role: "VIEWER" })).rejects.toMatchObject({ reason: "limit" });
  });

  it("lets the invited email accept once, by token or in the app, joining with the invited role", async () => {
    const { owner, companyId } = await company();
    const invitee = await createUser(db);
    const { token } = await createInvitation(db, owner.id, companyId, { email: invitee.email!, role: "RECRUITER" });
    await expect(acceptInvitation(db, invitee.id, { token })).resolves.toEqual({ companyId, role: "RECRUITER" });
    expect(await db.companyMember.findUniqueOrThrow({ where: { companyId_userId: { companyId, userId: invitee.id } } })).toMatchObject({ role: "RECRUITER", status: "ACTIVE" });
    await expect(acceptInvitation(db, invitee.id, { token })).rejects.toMatchObject({ reason: "invitation_invalid" });

    const second = await createUser(db);
    const { invitation } = await createInvitation(db, owner.id, companyId, { email: second.email!, role: "VIEWER" });
    await expect(acceptInvitation(db, second.id, { invitationId: invitation.id })).resolves.toEqual({ companyId, role: "VIEWER" });
  });

  it("refuses another email, an unverified account, an unknown token and a current member", async () => {
    const { owner, companyId } = await company();
    const invitee = await createUser(db);
    const { token, invitation } = await createInvitation(db, owner.id, companyId, { email: invitee.email!, role: "VIEWER" });

    const other = await createUser(db);
    await expect(acceptInvitation(db, other.id, { token })).rejects.toMatchObject({ reason: "email_mismatch" });
    const unverified = await db.user.create({ data: {} });
    await expect(acceptInvitation(db, unverified.id, { invitationId: invitation.id })).rejects.toMatchObject({ reason: "email_unverified" });
    await expect(acceptInvitation(db, invitee.id, { token: "x".repeat(43) })).rejects.toMatchObject({ reason: "invitation_invalid" });

    // A current member cannot accept a stale invitation into the same company.
    await db.companyMember.create({ data: { companyId, userId: invitee.id, role: "VIEWER" } });
    await expect(acceptInvitation(db, invitee.id, { token })).rejects.toMatchObject({ reason: "already_member" });
  });

  it("lets a removed member rejoin with the invited role", async () => {
    const { owner, companyId } = await company();
    const former = await createUser(db);
    await db.companyMember.create({ data: { companyId, userId: former.id, role: "ADMIN", status: "REMOVED", removedAt: new Date() } });
    const { token } = await createInvitation(db, owner.id, companyId, { email: former.email!, role: "VIEWER" });
    await acceptInvitation(db, former.id, { token });
    expect(await db.companyMember.findUniqueOrThrow({ where: { companyId_userId: { companyId, userId: former.id } } })).toMatchObject({ role: "VIEWER", status: "ACTIVE", removedAt: null });
  });

  it("expires after the TTL and can be revoked; neither can then be accepted, and expired ones free the email", async () => {
    const { owner, companyId } = await company();
    const invitee = await createUser(db);
    const created = new Date(Date.now() - 8 * 86_400_000);
    const { token } = await createInvitation(db, owner.id, companyId, { email: invitee.email!, role: "VIEWER" }, created);
    expect(await listPendingInvitations(db, companyId)).toEqual([]);
    await expect(acceptInvitation(db, invitee.id, { token })).rejects.toMatchObject({ reason: "invitation_invalid" });

    const again = await createInvitation(db, owner.id, companyId, { email: invitee.email!, role: "VIEWER" });
    await revokeInvitation(db, owner.id, companyId, again.invitation.id);
    await expect(acceptInvitation(db, invitee.id, { token: again.token })).rejects.toMatchObject({ reason: "invitation_invalid" });
    await expect(revokeInvitation(db, owner.id, companyId, again.invitation.id)).rejects.toMatchObject({ reason: "not_found" });
  });
});
