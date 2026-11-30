import { CANDIDATE_APPLICATION_STATUSES, JOB_APPLICATION_STATUSES, JOB_POST_STATUSES } from "@skillprove/shared";
import { z } from "zod";
import { candidateViewSchema, msg } from "./candidate";
import { FIT_EVIDENCE, jobFitSchema, jobPostSkillSchema } from "./job";

// ---------------------------------------------------------------------------
// Job applications (Milestone 10, decided 2026-11-30): applying shares the profile, exactly as the
// preview lists it, with that company for that application only. The candidate must confirm.
// ---------------------------------------------------------------------------

const timestamp = z.iso.datetime({ offset: true });
const previewIdSchema = z.string().regex(/^[0-9a-f]{64}$/);
const companyRefSchema = z.object({ id: z.uuid(), name: z.string(), slug: z.string() });

/** The fit the company gets, from its own view of the candidate. "What would raise it" is the candidate's own, so it is left out. */
export const companyFitSchema = jobFitSchema.omit({ raise: true });
export type CompanyFit = z.infer<typeof companyFitSchema>;

/**
 * Before applying: exactly what the company will see (`shown`, the profile as verified companies
 * see it under the candidate's settings) and the fit it will get. `previewId` fingerprints both;
 * applying sends it back, so the consent record is what this preview showed.
 */
export const applyPreviewSchema = z.object({
  job: z.object({ id: z.uuid(), title: z.string(), company: companyRefSchema }),
  shown: candidateViewSchema,
  fit: companyFitSchema,
  previewId: previewIdSchema,
});
export type ApplyPreview = z.infer<typeof applyPreviewSchema>;

/** Applying needs an explicit confirmation of the preview it was shown. */
export const applyRequestSchema = z.object({
  confirm: z.literal(true, msg("required")),
  previewId: z.string(msg("required")).regex(/^[0-9a-f]{64}$/, msg("required")),
});
export type ApplyRequest = z.infer<typeof applyRequestSchema>;

/**
 * One of the candidate's own applications, with the fit snapshot the company got and its date.
 * Whether a company has opened it is not shown: VIEWED reads as SUBMITTED, with no opening time.
 */
export const myApplicationSchema = z.object({
  id: z.uuid(),
  status: z.enum(CANDIDATE_APPLICATION_STATUSES),
  job: z.object({ id: z.uuid(), title: z.string(), status: z.enum(JOB_POST_STATUSES), company: companyRefSchema }),
  fit: z.number().int().min(0).max(100),
  fitVersion: z.string(),
  consentedAt: timestamp,
  createdAt: timestamp,
  shortlistedAt: timestamp.nullable(),
  declinedAt: timestamp.nullable(),
  withdrawnAt: timestamp.nullable(),
});
export type MyApplication = z.infer<typeof myApplicationSchema>;

export const myApplicationListSchema = z.object({ items: z.array(myApplicationSchema) });

// ---------------------------------------------------------------------------
// Applicants, as the company sees them (owners, admins and recruiters only)
// ---------------------------------------------------------------------------

/**
 * The fit snapshot with its date (`takenAt`) and version. Details that came from sections the
 * candidate has hidden since are null: a skill whose evidence was a verified score, the location match.
 */
export const applicantFitSchema = companyFitSchema.omit({ skills: true, logistics: true }).extend({
  takenAt: timestamp,
  logistics: z.object({ workMode: z.number(), employmentType: z.number(), location: z.number().nullable() }),
  skills: z.array(jobPostSkillSchema.extend({ evidence: z.enum(FIT_EVIDENCE).nullable(), candidateLevel: z.string().nullable(), credit: z.number().nullable() })),
});
export type ApplicantFit = z.infer<typeof applicantFitSchema>;

/** One applicant in a job's list. After a withdrawal: status and dates only (`name` and `fit` are null). */
export const applicantSummarySchema = z.object({
  id: z.uuid(),
  jobId: z.uuid(),
  status: z.enum(JOB_APPLICATION_STATUSES),
  name: z.string().nullable(),
  fit: z.number().int().min(0).max(100).nullable(),
  fitVersion: z.string().nullable(),
  createdAt: timestamp,
  viewedAt: timestamp.nullable(),
  shortlistedAt: timestamp.nullable(),
  declinedAt: timestamp.nullable(),
  withdrawnAt: timestamp.nullable(),
});
export type ApplicantSummary = z.infer<typeof applicantSummarySchema>;
export const applicantListSchema = z.object({ items: z.array(applicantSummarySchema) });

/**
 * One application. `shared` is what the candidate shared when applying (`consentedAt`), with every
 * section they have hidden since blanked; never more than that. After a withdrawal `shared` and
 * `fitSnapshot` are null.
 */
export const applicantDetailSchema = applicantSummarySchema.extend({
  shared: z.object({ consentedAt: timestamp, profile: candidateViewSchema }).nullable(),
  fitSnapshot: applicantFitSchema.nullable(),
});
export type ApplicantDetail = z.infer<typeof applicantDetailSchema>;
