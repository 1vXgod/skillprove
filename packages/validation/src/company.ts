import { COMPANY_LIMITS, COMPANY_SLUG_PATTERN, PROFILE_COUNTRY_CODES } from "@skillprove/shared";
import { z } from "zod";
import { expectedUpdatedAt, msg, optionalText, optionalUrl, requiredText } from "./candidate";

const COMPANY_ROLES = ["OWNER", "ADMIN", "RECRUITER", "REVIEWER", "VIEWER"] as const;
const VERIFICATION_STATUSES = ["UNVERIFIED", "PENDING", "VERIFIED", "REJECTED"] as const;

const countryCode = z.enum(PROFILE_COUNTRY_CODES, msg("invalidChoice")).default("XK");

/** Digits only; spaces are removed first. Checked by hand at verification. */
const registrationNumber = z
  .string()
  .trim()
  .nullish()
  .transform((value) => (value ? value.replace(/\s/g, "") : null))
  .refine((value) => value === null || value.length <= COMPANY_LIMITS.registrationNumberMax, msg("tooLong"))
  .refine((value) => value === null || /^[0-9]+$/.test(value), msg("invalidNumber"));

const slug = z
  .string(msg("required"))
  .trim()
  .toLowerCase()
  .min(1, msg("required"))
  .max(COMPANY_LIMITS.slugMax, msg("tooLong"))
  .regex(COMPANY_SLUG_PATTERN, msg("invalidChoice"));

// ---------------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------------

/** What a user gives to create a company. The slug is generated; verification fields come later. */
export const companyCreateSchema = z.object({
  name: requiredText(COMPANY_LIMITS.nameMax),
  description: optionalText(COMPANY_LIMITS.descriptionMax),
  websiteUrl: optionalUrl,
  countryCode,
});
export type CompanyCreateInput = z.infer<typeof companyCreateSchema>;

/** The company profile, edited by owners and admins. Verification status is never set here. */
export const companyUpdateSchema = z.object({
  name: requiredText(COMPANY_LIMITS.nameMax),
  slug,
  description: optionalText(COMPANY_LIMITS.descriptionMax),
  websiteUrl: optionalUrl,
  countryCode,
  legalName: optionalText(COMPANY_LIMITS.legalNameMax),
  registrationNumber,
  expectedUpdatedAt,
});
export type CompanyUpdateInput = z.infer<typeof companyUpdateSchema>;

// ---------------------------------------------------------------------------
// Responses
// ---------------------------------------------------------------------------

export const companySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  slug: z.string(),
  description: z.string().nullable(),
  websiteUrl: z.string().nullable(),
  countryCode: z.string(),
  legalName: z.string().nullable(),
  registrationNumber: z.string().nullable(),
  verificationStatus: z.enum(VERIFICATION_STATUSES),
  verifiedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type Company = z.infer<typeof companySchema>;

/** One of the signed-in user's active memberships, with what the company switcher shows. */
export const myCompanySchema = z.object({
  companyId: z.uuid(),
  name: z.string(),
  slug: z.string(),
  role: z.enum(COMPANY_ROLES),
  verificationStatus: z.enum(VERIFICATION_STATUSES),
});
export const myCompanyListSchema = z.object({ items: z.array(myCompanySchema) });
export type MyCompany = z.infer<typeof myCompanySchema>;

// ---------------------------------------------------------------------------
// Team members
// ---------------------------------------------------------------------------

/** A role change and/or suspending or reactivating a member. Removing is DELETE, not a status here. */
export const memberUpdateSchema = z
  .object({
    role: z.enum(COMPANY_ROLES, msg("invalidChoice")).optional(),
    status: z.enum(["ACTIVE", "SUSPENDED"], msg("invalidChoice")).optional(),
  })
  .refine((value) => value.role !== undefined || value.status !== undefined, { message: msg("required"), path: ["role"] });
export type MemberUpdateInput = z.infer<typeof memberUpdateSchema>;

export const companyMemberSchema = z.object({
  id: z.uuid(),
  userId: z.uuid(),
  email: z.string().nullable(),
  role: z.enum(COMPANY_ROLES),
  status: z.enum(["ACTIVE", "SUSPENDED"]),
  /** True for the signed-in user's own row, which cannot be changed. */
  isYou: z.boolean(),
  createdAt: z.iso.datetime(),
});
export const companyMemberListSchema = z.object({ items: z.array(companyMemberSchema) });
export type CompanyMember = z.infer<typeof companyMemberSchema>;
