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
