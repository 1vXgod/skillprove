import { COMPANY_LIMITS, companySlugBase } from "@skillprove/shared";
import type { Prisma, PrismaClient } from "../generated/prisma/client";
import type { CompanyRole, CompanyVerificationStatus } from "../generated/prisma/enums";
import { isUniqueViolation } from "./candidate-errors";

/**
 * Expected failures of company operations. The API maps them by `reason`: not_found → 404,
 * stale and duplicate → 409, email_unverified → 403, limit → 429, forbidden → 403 (a rule about
 * who is changed, such as one's own membership or an owner), last_owner → 409,
 * invitation_invalid → 404, email_mismatch → 403, already_member → 409.
 */
export type CompanyDataErrorReason =
  | "not_found"
  | "stale"
  | "duplicate"
  | "email_unverified"
  | "limit"
  | "forbidden"
  | "last_owner"
  | "invitation_invalid"
  | "email_mismatch"
  | "already_member";

export class CompanyDataError extends Error {
  constructor(
    readonly reason: CompanyDataErrorReason,
    readonly field?: string,
  ) {
    super(reason);
    this.name = "CompanyDataError";
  }
}

export interface CompanyCreateData {
  name: string;
  description: string | null;
  websiteUrl: string | null;
  countryCode: string;
}

export interface CompanyProfileData extends CompanyCreateData {
  slug: string;
  legalName: string | null;
  registrationNumber: string | null;
}

export interface CompanyRecord {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  websiteUrl: string | null;
  countryCode: string;
  legalName: string | null;
  registrationNumber: string | null;
  verificationStatus: CompanyVerificationStatus;
  verifiedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface MyCompanyRecord {
  companyId: string;
  name: string;
  slug: string;
  role: CompanyRole;
  verificationStatus: CompanyVerificationStatus;
}

const companySelect = {
  id: true,
  name: true,
  slug: true,
  description: true,
  websiteUrl: true,
  countryCode: true,
  legalName: true,
  registrationNumber: true,
  verificationStatus: true,
  verifiedAt: true,
  createdAt: true,
  updatedAt: true,
} as const satisfies Prisma.CompanySelect;

const PROFILE_FIELDS = ["name", "slug", "description", "websiteUrl", "countryCode", "legalName", "registrationNumber"] as const satisfies readonly (keyof CompanyProfileData)[];

/** Slug attempts before giving up: "name", "name-2" … "name-10". */
const SLUG_ATTEMPTS = 10;

function audit(tx: Prisma.TransactionClient, userId: string, companyId: string, action: string, metadata?: Prisma.InputJsonObject) {
  // IDs and field names only: no company names, emails or registration numbers.
  return tx.auditLog.create({ data: { action, actorType: "USER", actorId: userId, companyId, targetType: "company", targetId: companyId, metadata } });
}

/** Companies the user created in the last 24 hours, counted from the audit log (companies have no creator column). */
export async function companiesCreatedSince(db: PrismaClient, userId: string, since: Date): Promise<number> {
  return db.auditLog.count({ where: { action: "company.created", actorId: userId, createdAt: { gte: since } } });
}

/**
 * Creates a company with the user as its OWNER, in one transaction with an audit record. The
 * user needs a verified email (identity sync stores only verified emails) and may create at most
 * `COMPANY_LIMITS.createPerDay` companies per 24 hours. The slug comes from the name, with "-2",
 * "-3" … added when it is taken.
 */
export async function createCompany(db: PrismaClient, userId: string, data: CompanyCreateData, now = new Date()): Promise<CompanyRecord> {
  const user = await db.user.findUnique({ where: { id: userId }, select: { email: true, status: true } });
  if (!user || user.status !== "ACTIVE") throw new CompanyDataError("not_found");
  if (!user.email) throw new CompanyDataError("email_unverified");
  const since = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  if ((await companiesCreatedSince(db, userId, since)) >= COMPANY_LIMITS.createPerDay) throw new CompanyDataError("limit");

  const base = companySlugBase(data.name);
  for (let attempt = 1; attempt <= SLUG_ATTEMPTS; attempt++) {
    const slug = attempt === 1 ? base : `${base}-${attempt}`;
    try {
      return await db.$transaction(async (tx) => {
        const company = await tx.company.create({ data: { ...data, slug }, select: companySelect });
        await tx.companyMember.create({ data: { companyId: company.id, userId, role: "OWNER" } });
        await audit(tx, userId, company.id, "company.created");
        return company;
      });
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
    }
  }
  throw new CompanyDataError("duplicate", "slug");
}

/** The company, or null when it does not exist or was deleted. Callers check membership first. */
export async function getCompany(db: PrismaClient, companyId: string): Promise<CompanyRecord | null> {
  return db.company.findFirst({ where: { id: companyId, deletedAt: null }, select: companySelect });
}

/**
 * Updates the company profile. Refused as `stale` when it changed since the client read it, and
 * as `duplicate` on a slug another company has. Verification status is never changed here. The
 * audit record lists the names of the fields that changed, not their values.
 */
export async function updateCompanyProfile(
  db: PrismaClient,
  userId: string,
  companyId: string,
  data: CompanyProfileData & { expectedUpdatedAt: string },
): Promise<CompanyRecord> {
  const { expectedUpdatedAt, ...values } = data;
  try {
    return await db.$transaction(async (tx) => {
      const current = await tx.company.findFirst({ where: { id: companyId, deletedAt: null }, select: companySelect });
      if (!current) throw new CompanyDataError("not_found");
      const { count } = await tx.company.updateMany({ where: { id: companyId, deletedAt: null, updatedAt: new Date(expectedUpdatedAt) }, data: values });
      if (count === 0) throw new CompanyDataError("stale");
      const changed = PROFILE_FIELDS.filter((field) => current[field] !== values[field]);
      if (changed.length > 0) await audit(tx, userId, companyId, "company.updated", { changed });
      return tx.company.findUniqueOrThrow({ where: { id: companyId }, select: companySelect });
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new CompanyDataError("duplicate", "slug");
    throw error;
  }
}

/** The user's active memberships in companies that still exist, oldest first. */
export async function listMyCompanies(db: PrismaClient, userId: string): Promise<MyCompanyRecord[]> {
  const rows = await db.companyMember.findMany({
    where: { userId, status: "ACTIVE", company: { deletedAt: null } },
    orderBy: { createdAt: "asc" },
    select: { role: true, company: { select: { id: true, name: true, slug: true, verificationStatus: true } } },
  });
  return rows.map((row) => ({ companyId: row.company.id, name: row.company.name, slug: row.company.slug, role: row.role, verificationStatus: row.company.verificationStatus }));
}
