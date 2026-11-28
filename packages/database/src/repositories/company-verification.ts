import type { Prisma, PrismaClient } from "../generated/prisma/client";
import type { CompanyVerificationStatus, VerificationRequestStatus } from "../generated/prisma/enums";
import { isUniqueViolation } from "./candidate-errors";
import { CompanyDataError } from "./companies";

/**
 * Company verification, checked by hand by the SkillProve team (checklist in docs/companies.md).
 * An OWNER submits the details and the company becomes PENDING; a platform administrator, or the
 * dev script until the admin tools exist (M15), sets VERIFIED or REJECTED. Publishing jobs (M9)
 * will need VERIFIED. Audit records hold IDs and decisions only, never the email or note.
 */

export interface VerificationRequestData {
  legalName: string;
  registrationNumber: string;
  websiteUrl: string;
  contactEmail: string;
}

export interface VerificationRequestRecord extends VerificationRequestData {
  id: string;
  companyId: string;
  status: VerificationRequestStatus;
  reviewNote: string | null;
  createdAt: Date;
  reviewedAt: Date | null;
}

/** What any member of the company sees: the status and the latest decision, not the contact email. */
export interface VerificationStatusRecord {
  status: CompanyVerificationStatus;
  verifiedAt: Date | null;
  latest: { status: VerificationRequestStatus; reviewNote: string | null; createdAt: Date; reviewedAt: Date | null } | null;
}

export type Reviewer = { type: "PLATFORM_ADMIN"; userId: string } | { type: "SYSTEM" };

const requestSelect = {
  id: true,
  companyId: true,
  legalName: true,
  registrationNumber: true,
  websiteUrl: true,
  contactEmail: true,
  status: true,
  reviewNote: true,
  createdAt: true,
  reviewedAt: true,
} as const satisfies Prisma.CompanyVerificationRequestSelect;

/**
 * Submits a verification request (OWNER only). The details also update the company profile.
 * Refused as `duplicate` (field verification) while one is pending or once the company is verified.
 */
export async function submitVerificationRequest(db: PrismaClient, actorUserId: string, companyId: string, data: VerificationRequestData): Promise<VerificationRequestRecord> {
  try {
    return await db.$transaction(async (tx) => {
      const actor = await tx.companyMember.findUnique({ where: { companyId_userId: { companyId, userId: actorUserId } }, select: { role: true, status: true } });
      if (!actor || actor.status !== "ACTIVE" || actor.role !== "OWNER") throw new CompanyDataError("forbidden", "owner");
      const company = await tx.company.findFirst({ where: { id: companyId, deletedAt: null }, select: { verificationStatus: true } });
      if (!company) throw new CompanyDataError("not_found");
      if (company.verificationStatus === "PENDING" || company.verificationStatus === "VERIFIED") throw new CompanyDataError("duplicate", "verification");

      const request = await tx.companyVerificationRequest.create({
        data: { companyId, ...data, contactEmail: data.contactEmail.toLowerCase(), submittedById: actorUserId },
        select: requestSelect,
      });
      await tx.company.update({
        where: { id: companyId },
        data: { legalName: data.legalName, registrationNumber: data.registrationNumber, websiteUrl: data.websiteUrl, verificationStatus: "PENDING", verifiedAt: null },
      });
      await tx.auditLog.create({ data: { action: "company.verification_requested", actorType: "USER", actorId: actorUserId, companyId, targetType: "company_verification_request", targetId: request.id } });
      return request;
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new CompanyDataError("duplicate", "verification");
    throw error;
  }
}

/** The company's verification status and latest request, for any member. */
export async function getVerificationStatus(db: PrismaClient, companyId: string): Promise<VerificationStatusRecord | null> {
  const company = await db.company.findFirst({
    where: { id: companyId, deletedAt: null },
    select: {
      verificationStatus: true,
      verifiedAt: true,
      verificationRequests: { orderBy: { createdAt: "desc" }, take: 1, select: { status: true, reviewNote: true, createdAt: true, reviewedAt: true } },
    },
  });
  if (!company) return null;
  return { status: company.verificationStatus, verifiedAt: company.verifiedAt, latest: company.verificationRequests[0] ?? null };
}

/** Pending requests with every detail the team checks, oldest first, with the company's name and slug. */
export async function listPendingVerificationRequests(db: PrismaClient): Promise<(VerificationRequestRecord & { companyName: string; companySlug: string })[]> {
  const rows = await db.companyVerificationRequest.findMany({
    where: { status: "PENDING", company: { deletedAt: null } },
    orderBy: { createdAt: "asc" },
    select: { ...requestSelect, company: { select: { name: true, slug: true } } },
  });
  return rows.map(({ company, ...row }) => ({ ...row, companyName: company.name, companySlug: company.slug }));
}

/**
 * Decides the company's pending request: VERIFIED or REJECTED, with an optional note the owners
 * see. Refused as `not_found` when nothing is pending. The company's active owners get an in-app
 * notification.
 */
export async function reviewVerificationRequest(
  db: PrismaClient,
  reviewer: Reviewer,
  companyId: string,
  decision: "VERIFIED" | "REJECTED",
  note: string | null,
  now = new Date(),
): Promise<VerificationRequestRecord> {
  return db.$transaction(async (tx) => {
    const pending = await tx.companyVerificationRequest.findFirst({ where: { companyId, status: "PENDING", company: { deletedAt: null } }, select: { id: true } });
    if (!pending) throw new CompanyDataError("not_found");
    const reviewedById = reviewer.type === "PLATFORM_ADMIN" ? reviewer.userId : null;

    const request = await tx.companyVerificationRequest.update({
      where: { id: pending.id },
      data: { status: decision === "VERIFIED" ? "APPROVED" : "REJECTED", reviewedAt: now, reviewerType: reviewer.type, reviewedById, reviewNote: note },
      select: requestSelect,
    });
    await tx.company.update({ where: { id: companyId }, data: { verificationStatus: decision, verifiedAt: decision === "VERIFIED" ? now : null } });
    await tx.auditLog.create({
      data: { action: "company.verification_reviewed", actorType: reviewer.type, actorId: reviewedById, companyId, targetType: "company_verification_request", targetId: request.id, metadata: { decision } },
    });

    const owners = await tx.companyMember.findMany({ where: { companyId, role: "OWNER", status: "ACTIVE" }, select: { userId: true } });
    if (owners.length > 0) {
      await tx.notification.createMany({
        data: owners.map(({ userId }) => ({
          userId,
          type: "SYSTEM" as const,
          template: decision === "VERIFIED" ? "notifications.companyVerified" : "notifications.companyRejected",
          payload: { companyId },
        })),
      });
    }
    return request;
  });
}
