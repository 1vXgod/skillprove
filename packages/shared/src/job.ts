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

export const JOB_LANGUAGES = ["sq", "en"] as const;

/** The salary shown on a job is information only, never part of fit. Mirrors the database enum. */
export const PAY_PERIODS = ["HOUR", "MONTH", "YEAR"] as const;
export type PayPeriod = (typeof PAY_PERIODS)[number];

/** Currencies a job's salary can be stated in: the euro first (Kosovo), then the region's. */
export const SALARY_CURRENCIES = ["EUR", "USD", "CHF", "GBP", "ALL", "MKD", "RSD"] as const;
export type SalaryCurrency = (typeof SALARY_CURRENCIES)[number];

/** The largest salary amount accepted, so a typo cannot overflow the column. */
export const SALARY_MAX_AMOUNT = 10_000_000;
