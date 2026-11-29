import {
  DIFFICULTY_LEVELS,
  EMPLOYMENT_TYPES,
  JOB_LANGUAGES,
  JOB_LIMITS,
  JOB_POST_STATUSES,
  PAY_PERIODS,
  PROFILE_COUNTRY_CODES,
  SALARY_CURRENCIES,
  SALARY_MAX_AMOUNT,
  WORK_MODES,
} from "@skillprove/shared";
import { z } from "zod";
import { expectedUpdatedAt, msg, optionalText, requiredText } from "./candidate";

// ---------------------------------------------------------------------------
// Requests (Milestone 9). Drafts may leave the location empty; publishing then needs remote or a
// city with its country, and a required skill (checked by the API and the database).
// ---------------------------------------------------------------------------

const jobSkillInputSchema = z.object({
  skillId: z.uuid(msg("invalidChoice")),
  isRequired: z.boolean(msg("invalidChoice")),
  minimumLevel: z.enum(DIFFICULTY_LEVELS, msg("invalidChoice")),
});

const optionalAmount = z
  .number(msg("invalidAmount"))
  .int(msg("invalidAmount"))
  .min(0, msg("invalidAmount"))
  .max(SALARY_MAX_AMOUNT, msg("invalidAmount"))
  .nullish()
  .transform((value) => value ?? null);

const nullableEnum = <const T extends readonly [string, ...string[]]>(values: T) =>
  z
    .enum(values, msg("invalidChoice"))
    .nullish()
    .transform((value) => value ?? null);

const jobFields = {
  title: requiredText(JOB_LIMITS.titleMax),
  description: requiredText(JOB_LIMITS.descriptionMax),
  workMode: z.enum(WORK_MODES, msg("invalidChoice")),
  city: optionalText(JOB_LIMITS.cityMax),
  countryCode: nullableEnum(PROFILE_COUNTRY_CODES),
  employmentType: z.enum(EMPLOYMENT_TYPES, msg("invalidChoice")),
  language: z.enum(JOB_LANGUAGES, msg("invalidChoice")),
  salaryMin: optionalAmount,
  salaryMax: optionalAmount,
  salaryCurrency: nullableEnum(SALARY_CURRENCIES),
  salaryPeriod: nullableEnum(PAY_PERIODS),
  skills: z
    .array(jobSkillInputSchema)
    .max(JOB_LIMITS.skillsMax, msg("tooMany"))
    .refine((skills) => new Set(skills.map((s) => s.skillId)).size === skills.length, msg("duplicate")),
};

type JobFields = { city: string | null; countryCode: string | null; salaryMin: number | null; salaryMax: number | null; salaryCurrency: string | null; salaryPeriod: string | null };

/** Rules across fields: a city needs its country; any salary amount needs a currency and a period. */
function checkJob(value: JobFields, ctx: z.RefinementCtx) {
  if (value.city && !value.countryCode) ctx.addIssue({ code: "custom", path: ["countryCode"], message: msg("required") });
  const anyAmount = value.salaryMin !== null || value.salaryMax !== null;
  if (anyAmount && !value.salaryCurrency) ctx.addIssue({ code: "custom", path: ["salaryCurrency"], message: msg("required") });
  if (anyAmount && !value.salaryPeriod) ctx.addIssue({ code: "custom", path: ["salaryPeriod"], message: msg("required") });
  if (value.salaryMin !== null && value.salaryMax !== null && value.salaryMin > value.salaryMax) {
    ctx.addIssue({ code: "custom", path: ["salaryMax"], message: msg("salaryRange") });
  }
}

/** Without an amount, a currency or period a form sent along means nothing, so it is dropped. */
const dropUnusedSalary = <T extends JobFields>(value: T): T =>
  value.salaryMin === null && value.salaryMax === null ? { ...value, salaryCurrency: null, salaryPeriod: null } : value;

export const jobPostInputSchema = z.object(jobFields).superRefine(checkJob).transform(dropUnusedSalary);
export type JobPostInput = z.input<typeof jobPostInputSchema>;

export const jobPostUpdateSchema = z
  .object({ ...jobFields, expectedUpdatedAt })
  .superRefine(checkJob)
  .transform(dropUnusedSalary);
export type JobPostUpdate = z.input<typeof jobPostUpdateSchema>;

export const jobStatusFilterSchema = z.enum(JOB_POST_STATUSES, msg("invalidChoice"));

// ---------------------------------------------------------------------------
// Responses
// ---------------------------------------------------------------------------

const timestamp = z.iso.datetime();

export const jobPostSkillSchema = z.object({
  skillId: z.uuid(),
  name: z.string(),
  isRequired: z.boolean(),
  minimumLevel: z.enum(DIFFICULTY_LEVELS),
});

/** A job as its company's members see it, drafts and paused jobs included. */
export const jobPostSchema = z.object({
  id: z.uuid(),
  companyId: z.uuid(),
  title: z.string(),
  description: z.string(),
  workMode: z.enum(WORK_MODES),
  city: z.string().nullable(),
  countryCode: z.string().nullable(),
  employmentType: z.enum(EMPLOYMENT_TYPES),
  language: z.enum(JOB_LANGUAGES),
  salaryMin: z.number().int().nullable(),
  salaryMax: z.number().int().nullable(),
  salaryCurrency: z.string().nullable(),
  salaryPeriod: z.enum(PAY_PERIODS).nullable(),
  status: z.enum(JOB_POST_STATUSES),
  skills: z.array(jobPostSkillSchema),
  publishedAt: timestamp.nullable(),
  pausedAt: timestamp.nullable(),
  closedAt: timestamp.nullable(),
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type JobPost = z.infer<typeof jobPostSchema>;

export const jobPostListSchema = z.object({ items: z.array(jobPostSchema) });
export type JobPostList = z.infer<typeof jobPostListSchema>;
