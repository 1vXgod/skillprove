/** Job posts (Milestone 9). Limits shared by validation, the repository and the screens. */
export const JOB_LIMITS = {
  titleMax: 120,
  descriptionMax: 10_000,
  cityMax: 100,
  /** Skills per job, required and optional together. */
  skillsMax: 20,
  /** Saved jobs per candidate. */
  savedMax: 200,
} as const;

export const JOB_POST_STATUSES = ["DRAFT", "OPEN", "PAUSED", "CLOSED"] as const;
export type JobPostStatus = (typeof JOB_POST_STATUSES)[number];

/** Milestone 10. DECLINED and WITHDRAWN are final. */
export const JOB_APPLICATION_STATUSES = ["SUBMITTED", "VIEWED", "SHORTLISTED", "DECLINED", "WITHDRAWN"] as const;
export type JobApplicationStatus = (typeof JOB_APPLICATION_STATUSES)[number];

/** Badge tone per status, the same on web and mobile. */
export const JOB_STATUS_TONE = { DRAFT: "warning", OPEN: "success", PAUSED: "info", CLOSED: "neutral" } as const satisfies Record<JobPostStatus, string>;

export const JOB_LANGUAGES = ["sq", "en"] as const;

/** The salary shown on a job is information only, never part of fit. Mirrors the database enum. */
export const PAY_PERIODS = ["HOUR", "MONTH", "YEAR"] as const;
export type PayPeriod = (typeof PAY_PERIODS)[number];

/** Currencies a job's salary can be stated in: the euro first (Kosovo), then the region's. */
export const SALARY_CURRENCIES = ["EUR", "USD", "CHF", "GBP", "ALL", "MKD", "RSD"] as const;
export type SalaryCurrency = (typeof SALARY_CURRENCIES)[number];

/** The largest salary amount accepted, so a typo cannot overflow the column. */
export const SALARY_MAX_AMOUNT = 10_000_000;

/** Remote, or a city with its country: what an open job must state (the database checks it too). */
export function jobHasLocation(job: { workMode: string; city: string | null; countryCode: string | null }): boolean {
  return job.workMode === "REMOTE" || (Boolean(job.city?.trim()) && job.countryCode !== null);
}

/** Why a draft cannot be published yet, in the order the API checks. */
export const JOB_PUBLISH_ISSUES = ["unverified", "required_skill", "location"] as const;
export type JobPublishIssue = (typeof JOB_PUBLISH_ISSUES)[number];

/**
 * What still stands between a draft and publishing, for the checklist on the job screen. The API
 * and the database decide; this only shows the same rules before anyone presses Publish.
 */
export function jobPublishIssues(
  job: { workMode: string; city: string | null; countryCode: string | null; skills: readonly { isRequired: boolean }[] },
  companyVerified: boolean,
): JobPublishIssue[] {
  const issues: JobPublishIssue[] = [];
  if (!companyVerified) issues.push("unverified");
  if (!job.skills.some((skill) => skill.isRequired)) issues.push("required_skill");
  if (!jobHasLocation(job)) issues.push("location");
  return issues;
}
