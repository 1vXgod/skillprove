import { JOB_APPLICATION_STATUSES, JOB_POST_STATUSES } from "@skillprove/shared";
import { z } from "zod";
import { candidateViewSchema, msg } from "./candidate";
import { jobFitSchema } from "./job";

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

/** One of the candidate's own applications, with the fit snapshot the company got and its date. */
export const myApplicationSchema = z.object({
  id: z.uuid(),
  status: z.enum(JOB_APPLICATION_STATUSES),
  job: z.object({ id: z.uuid(), title: z.string(), status: z.enum(JOB_POST_STATUSES), company: companyRefSchema }),
  fit: z.number().int().min(0).max(100),
  fitVersion: z.string(),
  consentedAt: timestamp,
  createdAt: timestamp,
  viewedAt: timestamp.nullable(),
  shortlistedAt: timestamp.nullable(),
  declinedAt: timestamp.nullable(),
  withdrawnAt: timestamp.nullable(),
});
export type MyApplication = z.infer<typeof myApplicationSchema>;

export const myApplicationListSchema = z.object({ items: z.array(myApplicationSchema) });
