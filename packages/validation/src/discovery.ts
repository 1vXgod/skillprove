import { AVAILABILITY_STATUSES, DISCOVERY_MAX_SKILL_FILTERS, DISCOVERY_PAGE_SIZE_DEFAULT, DISCOVERY_PAGE_SIZE_MAX, EMPLOYMENT_TYPES, WORK_MODES } from "@skillprove/shared";
import { z } from "zod";
import { companyFitSchema } from "./application";
import { candidateViewSchema, msg } from "./candidate";

// ---------------------------------------------------------------------------
// Candidate discovery (Milestone 12): discoverable candidates as verified companies see them,
// optionally ranked by live fit for one of the company's jobs. Saved candidates are private.
// ---------------------------------------------------------------------------

/** A comma-separated list in the query string, e.g. `workModes=ONSITE,HYBRID`. */
const list = <T extends z.ZodType<unknown, string>>(item: T, max: number) =>
  z
    .string()
    .transform((value) => value.split(",").map((part) => part.trim()).filter(Boolean))
    .pipe(z.array(item).max(max, msg("tooMany")))
    .optional();

export const discoveryQuerySchema = z.object({
  jobId: z.uuid(msg("invalidChoice")).optional(),
  skillIds: list(z.uuid(msg("invalidChoice")), DISCOVERY_MAX_SKILL_FILTERS),
  verifiedOnly: z.enum(["true", "false"], msg("invalidChoice")).transform((v) => v === "true").optional(),
  city: z.string().trim().min(1, msg("invalidChoice")).max(100, msg("tooLong")).optional(),
  countryCode: z.string().regex(/^[A-Za-z]{2}$/, msg("invalidChoice")).optional(),
  workModes: list(z.enum(WORK_MODES, msg("invalidChoice")), WORK_MODES.length),
  employmentTypes: list(z.enum(EMPLOYMENT_TYPES, msg("invalidChoice")), EMPLOYMENT_TYPES.length),
  availabilityStatuses: list(z.enum(AVAILABILITY_STATUSES, msg("invalidChoice")), AVAILABILITY_STATUSES.length),
  page: z.coerce.number(msg("invalidChoice")).int(msg("invalidChoice")).min(1, msg("invalidChoice")).max(1000, msg("invalidChoice")).default(1),
  pageSize: z.coerce.number(msg("invalidChoice")).int(msg("invalidChoice")).min(1, msg("invalidChoice")).max(DISCOVERY_PAGE_SIZE_MAX, msg("invalidChoice")).default(DISCOVERY_PAGE_SIZE_DEFAULT),
});
export type DiscoveryQuery = z.input<typeof discoveryQuerySchema>;

export const discoveryJobQuerySchema = z.object({ jobId: z.uuid(msg("invalidChoice")).optional() });

/** One candidate in a list: a summary of the company's view, whether it is saved, and the fit when a job was chosen. */
export const discoveredCandidateSchema = candidateViewSchema
  .pick({ id: true, fullName: true, headline: true, location: true, availability: true, selfReportedSkills: true, verifiedSkills: true })
  .extend({ saved: z.boolean(), fit: companyFitSchema.nullable() });
export type DiscoveredCandidate = z.infer<typeof discoveredCandidateSchema>;

export const discoveryListSchema = z.object({
  items: z.array(discoveredCandidateSchema),
  page: z.number().int().min(1),
  pageSize: z.number().int().min(1),
  total: z.number().int().min(0),
  /** More candidates matched than one search ranks; narrower filters find the rest. */
  truncated: z.boolean(),
});
export type DiscoveryList = z.infer<typeof discoveryListSchema>;

export const discoveredCandidateDetailSchema = z.object({ candidate: candidateViewSchema, saved: z.boolean(), fit: companyFitSchema.nullable() });
export type DiscoveredCandidateDetail = z.infer<typeof discoveredCandidateDetailSchema>;

export const savedCandidateListSchema = z.object({
  items: z.array(discoveredCandidateSchema.extend({ savedAt: z.iso.datetime({ offset: true }) })),
});
export type SavedCandidateList = z.infer<typeof savedCandidateListSchema>;
