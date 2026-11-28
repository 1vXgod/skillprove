import { createHash, randomBytes } from "node:crypto";
import type { Prisma, PrismaClient } from "../generated/prisma/client";
import type { CompanyRole, InvitationStatus } from "../generated/prisma/enums";
import { isUniqueViolation } from "./candidate-errors";
import { CompanyDataError } from "./companies";

/**
 * Team invitations. Email sending does not exist yet, so the API returns the invite link's token
 * once, to the inviter, who copies the link; only its SHA-256 is stored and it is never logged.
 * An invitee who already has an account also gets an in-app notification and can accept from
 * there, by invitation ID, matched against their verified email.
 */

export const INVITATION_TTL_DAYS = 7;
/** Pending invitations one company may have at a time. */
export const MAX_PENDING_INVITATIONS = 50;

export interface InvitationRecord {
  id: string;
  companyId: string;
  email: string;
  role: CompanyRole;
  /** PENDING past its expiry reads as EXPIRED; the row is updated lazily. */
  status: InvitationStatus;
  expiresAt: Date;
  createdAt: Date;
}

/** What the invitee sees: which company and role, without the inviter's details. */
export interface MyInvitationRecord extends InvitationRecord {
  companyName: string;
}

const select = { id: true, companyId: true, email: true, role: true, status: true, expiresAt: true, createdAt: true } as const satisfies Prisma.CompanyInvitationSelect;

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
const effective = <T extends { status: InvitationStatus; expiresAt: Date }>(row: T, now: Date): T => (row.status === "PENDING" && row.expiresAt <= now ? { ...row, status: "EXPIRED" } : row);

function audit(tx: Prisma.TransactionClient, actorUserId: string, companyId: string, action: string, invitationId: string, metadata?: Prisma.InputJsonObject) {
  // IDs and roles only: never the email or the token.
  return tx.auditLog.create({ data: { action, actorType: "USER", actorId: actorUserId, companyId, targetType: "company_invitation", targetId: invitationId, metadata } });
}

/**
 * Invites an email to the team. Only an OWNER may invite an OWNER. Refused as `duplicate` (field
 * email) when the email already has a pending invitation or belongs to an active or suspended
 * member, and as `limit` past the pending cap. Returns the token once.
 */
export async function createInvitation(
  db: PrismaClient,
  actorUserId: string,
  companyId: string,
  input: { email: string; role: CompanyRole },
  now = new Date(),
): Promise<{ invitation: InvitationRecord; token: string }> {
  const email = input.email.trim().toLowerCase();
  const token = randomBytes(32).toString("base64url");
  try {
    return await db.$transaction(async (tx) => {
      const actor = await tx.companyMember.findUnique({ where: { companyId_userId: { companyId, userId: actorUserId } }, select: { role: true, status: true } });
      if (!actor || actor.status !== "ACTIVE") throw new CompanyDataError("forbidden");
      if (input.role === "OWNER" && actor.role !== "OWNER") throw new CompanyDataError("forbidden", "owner");

      const existingMember = await tx.companyMember.findFirst({ where: { companyId, status: { not: "REMOVED" }, user: { email } }, select: { id: true } });
      if (existingMember) throw new CompanyDataError("duplicate", "email");

      // Expired ones stop blocking a new invitation to the same email.
      await tx.companyInvitation.updateMany({ where: { companyId, status: "PENDING", expiresAt: { lte: now } }, data: { status: "EXPIRED" } });
      const pending = await tx.companyInvitation.count({ where: { companyId, status: "PENDING" } });
      if (pending >= MAX_PENDING_INVITATIONS) throw new CompanyDataError("limit", "invitations");

      const invitation = await tx.companyInvitation.create({
        data: { companyId, email, role: input.role, tokenHash: hashToken(token), invitedById: actorUserId, expiresAt: new Date(now.getTime() + INVITATION_TTL_DAYS * 86_400_000) },
        select,
      });
      await audit(tx, actorUserId, companyId, "company.invitation_created", invitation.id, { role: input.role });

      const invitee = await tx.user.findUnique({ where: { email }, select: { id: true, status: true } });
      if (invitee?.status === "ACTIVE") {
        await tx.notification.create({ data: { userId: invitee.id, type: "COMPANY_INVITATION", template: "notifications.companyInvitation", payload: { invitationId: invitation.id, companyId } } });
      }
      return { invitation, token };
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new CompanyDataError("duplicate", "email");
    throw error;
  }
}

/** Pending invitations, newest first. Expired ones are left out. */
export async function listPendingInvitations(db: PrismaClient, companyId: string, now = new Date()): Promise<InvitationRecord[]> {
  return db.companyInvitation.findMany({ where: { companyId, status: "PENDING", expiresAt: { gt: now } }, orderBy: { createdAt: "desc" }, select });
}

/** Revokes a pending invitation. Only an OWNER may revoke an OWNER invitation. */
export async function revokeInvitation(db: PrismaClient, actorUserId: string, companyId: string, invitationId: string, now = new Date()): Promise<void> {
  await db.$transaction(async (tx) => {
    const actor = await tx.companyMember.findUnique({ where: { companyId_userId: { companyId, userId: actorUserId } }, select: { role: true, status: true } });
    if (!actor || actor.status !== "ACTIVE") throw new CompanyDataError("forbidden");
    const invitation = await tx.companyInvitation.findFirst({ where: { id: invitationId, companyId }, select });
    if (!invitation || effective(invitation, now).status !== "PENDING") throw new CompanyDataError("not_found");
    if (invitation.role === "OWNER" && actor.role !== "OWNER") throw new CompanyDataError("forbidden", "owner");
    await tx.companyInvitation.update({ where: { id: invitationId }, data: { status: "REVOKED", revokedAt: now } });
    await audit(tx, actorUserId, companyId, "company.invitation_revoked", invitationId);
  });
}

/** Pending invitations addressed to the user's verified email, for the in-app list. */
export async function listMyInvitations(db: PrismaClient, userId: string, now = new Date()): Promise<MyInvitationRecord[]> {
  const user = await db.user.findUnique({ where: { id: userId }, select: { email: true } });
  if (!user?.email) return [];
  const rows = await db.companyInvitation.findMany({
    where: { email: user.email, status: "PENDING", expiresAt: { gt: now }, company: { deletedAt: null } },
    orderBy: { createdAt: "desc" },
    select: { ...select, company: { select: { name: true } } },
  });
  return rows.map(({ company, ...row }) => ({ ...row, companyName: company.name }));
}

/**
 * Accepts an invitation, found by the link's token or, in the app, by its ID. The signed-in
 * user's verified email must match the invitation (`email_mismatch`, and `email_unverified`
 * without one). Unknown, expired, revoked or used invitations are `invitation_invalid`. A former,
 * removed member rejoins with the invited role; an active or suspended one is `already_member`.
 */
export async function acceptInvitation(
  db: PrismaClient,
  userId: string,
  by: { token: string } | { invitationId: string },
  now = new Date(),
): Promise<{ companyId: string; role: CompanyRole }> {
  return db.$transaction(async (tx) => {
    const user = await tx.user.findUnique({ where: { id: userId }, select: { email: true, status: true } });
    if (!user || user.status !== "ACTIVE") throw new CompanyDataError("forbidden");
    const where = "token" in by ? { tokenHash: hashToken(by.token) } : { id: by.invitationId };
    const invitation = await tx.companyInvitation.findFirst({ where: { ...where, company: { deletedAt: null } }, select });
    if (!invitation || effective(invitation, now).status !== "PENDING") throw new CompanyDataError("invitation_invalid");
    if (!user.email) throw new CompanyDataError("email_unverified");
    if (user.email !== invitation.email) throw new CompanyDataError("email_mismatch");

    const member = await tx.companyMember.findUnique({ where: { companyId_userId: { companyId: invitation.companyId, userId } }, select: { id: true, status: true } });
    if (member && member.status !== "REMOVED") throw new CompanyDataError("already_member");
    if (member) {
      await tx.companyMember.update({ where: { id: member.id }, data: { status: "ACTIVE", role: invitation.role, removedAt: null } });
    } else {
      await tx.companyMember.create({ data: { companyId: invitation.companyId, userId, role: invitation.role } });
    }
    // Only a still-pending row is accepted, so two concurrent accepts cannot both succeed.
    const { count } = await tx.companyInvitation.updateMany({ where: { id: invitation.id, status: "PENDING" }, data: { status: "ACCEPTED", acceptedAt: now, acceptedById: userId } });
    if (count === 0) throw new CompanyDataError("invitation_invalid");
    await audit(tx, userId, invitation.companyId, "company.invitation_accepted", invitation.id, { role: invitation.role });
    return { companyId: invitation.companyId, role: invitation.role };
  });
}
