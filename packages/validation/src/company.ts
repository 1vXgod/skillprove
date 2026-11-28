import { COMPANY_LIMITS, COMPANY_SLUG_PATTERN, isCompanyDomainEmail, PROFILE_COUNTRY_CODES } from "@skillprove/shared";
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

// ---------------------------------------------------------------------------
// Team invitations
// ---------------------------------------------------------------------------

export const invitationCreateSchema = z.object({
  email: z
    .string(msg("required"))
    .trim()
    .toLowerCase()
    .min(1, msg("required"))
    .max(254, msg("tooLong"))
    .refine((value) => z.email().safeParse(value).success, msg("invalidEmail")),
  role: z.enum(COMPANY_ROLES, msg("invalidChoice")),
});
export type InvitationCreateInput = z.infer<typeof invitationCreateSchema>;

/** Accepting from the invite link. The token is opaque; its length only guards against junk. */
export const invitationAcceptSchema = z.object({ token: z.string(msg("required")).trim().min(20, msg("invalidChoice")).max(200, msg("invalidChoice")) });

export const invitationSchema = z.object({
  id: z.uuid(),
  email: z.string(),
  role: z.enum(COMPANY_ROLES),
  status: z.enum(["PENDING", "ACCEPTED", "REVOKED", "EXPIRED"]),
  expiresAt: z.iso.datetime(),
  createdAt: z.iso.datetime(),
});
export const invitationListSchema = z.object({ items: z.array(invitationSchema) });
export type Invitation = z.infer<typeof invitationSchema>;

/**
 * Returned once, to the inviter. There is no email sending yet: the inviter copies the link,
 * which the web app builds from `token` as /invite/<token>.
 */
export const invitationCreatedSchema = z.object({ invitation: invitationSchema, token: z.string() });
export type InvitationCreated = z.infer<typeof invitationCreatedSchema>;

/** A pending invitation addressed to the signed-in user, for the in-app list. */
export const myInvitationSchema = invitationSchema.extend({ companyId: z.uuid(), companyName: z.string() });
export const myInvitationListSchema = z.object({ items: z.array(myInvitationSchema) });
export type MyInvitation = z.infer<typeof myInvitationSchema>;

export const invitationAcceptedSchema = z.object({ companyId: z.uuid(), role: z.enum(COMPANY_ROLES) });

// ---------------------------------------------------------------------------
// Verification
// ---------------------------------------------------------------------------

/** What an owner submits for the team's manual check. The email must be on the website's domain. */
export const verificationRequestSchema = z
  .object({
    legalName: requiredText(COMPANY_LIMITS.legalNameMax),
    registrationNumber: z
      .string(msg("required"))
      .trim()
      .transform((value) => value.replace(/\s/g, ""))
      .refine((value) => value.length > 0, msg("required"))
      .refine((value) => value.length <= COMPANY_LIMITS.registrationNumberMax, msg("tooLong"))
      .refine((value) => /^[0-9]*$/.test(value), msg("invalidNumber")),
    websiteUrl: optionalUrl.refine((value) => value !== null, msg("required")).transform((value) => value as string),
    contactEmail: z
      .string(msg("required"))
      .trim()
      .toLowerCase()
      .min(1, msg("required"))
      .max(254, msg("tooLong"))
      .refine((value) => z.email().safeParse(value).success, msg("invalidEmail")),
  })
  .refine((value) => isCompanyDomainEmail(value.contactEmail, value.websiteUrl), { message: msg("emailNotCompanyDomain"), path: ["contactEmail"] });
export type VerificationRequestInput = z.infer<typeof verificationRequestSchema>;

/** A platform administrator's decision. The note is shown to the company's owners. */
export const verificationReviewSchema = z.object({
  decision: z.enum(["VERIFIED", "REJECTED"], msg("invalidChoice")),
  note: optionalText(500),
});

export const verificationStatusSchema = z.object({
  status: z.enum(VERIFICATION_STATUSES),
  verifiedAt: z.iso.datetime().nullable(),
  latest: z
    .object({
      status: z.enum(["PENDING", "APPROVED", "REJECTED"]),
      reviewNote: z.string().nullable(),
      createdAt: z.iso.datetime(),
      reviewedAt: z.iso.datetime().nullable(),
    })
    .nullable(),
});
export type VerificationStatus = z.infer<typeof verificationStatusSchema>;

/** A pending request as the platform administrators see it, with every detail they check. */
export const verificationRequestAdminSchema = z.object({
  id: z.uuid(),
  companyId: z.uuid(),
  companyName: z.string(),
  companySlug: z.string(),
  legalName: z.string(),
  registrationNumber: z.string(),
  websiteUrl: z.string(),
  contactEmail: z.string(),
  createdAt: z.iso.datetime(),
});
export const verificationRequestAdminListSchema = z.object({ items: z.array(verificationRequestAdminSchema) });
