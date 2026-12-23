export const API_VERSION = "v1";
export const API_BASE_PATH = `/api/${API_VERSION}`;

/**
 * Request headers browsers may send to the API cross-origin. Every header the API client sets
 * must be listed, or the browser blocks the request before it is sent and the client reports a
 * network error. The api-client tests check this.
 */
export const CORS_ALLOWED_REQUEST_HEADERS = ["Authorization", "Content-Type", "Accept", "Idempotency-Key", "X-Passport-Token"] as const;

export const API_ERROR_CODES = [
  "BAD_REQUEST",
  "UNAUTHENTICATED",
  "FORBIDDEN",
  "NOT_FOUND",
  "CONFLICT",
  "SERVICE_UNAVAILABLE",
  "RATE_LIMITED",
  "INTERNAL_ERROR",
  /** Taking an assessment needs a candidate profile. Clients ask the user to create one. */
  "PROFILE_REQUIRED",
  /** Every allowed attempt at an assessment has been used. */
  "ATTEMPTS_EXHAUSTED",
  /** The attempt's time ran out before it was submitted. */
  "ATTEMPT_EXPIRED",
  /** A failed generation job has used every retry. Clients suggest starting a new generation. */
  "RETRIES_EXHAUSTED",
  /** The action needs a verified email (creating a company). Clients ask the user to verify it. */
  "EMAIL_UNVERIFIED",
  /** The change would leave a company without an active owner. Clients ask to make someone else an owner first. */
  "LAST_OWNER",
  /** The invitation is unknown, expired, revoked or already used. */
  "INVITATION_INVALID",
  /** The invitation was sent to another email than the signed-in user's. */
  "INVITATION_EMAIL_MISMATCH",
  /** The user is already an active or suspended member of that company. */
  "ALREADY_MEMBER",
  /** Publishing a job needs a verified company. Clients point to company verification. */
  "COMPANY_UNVERIFIED",
  /** A published job needs at least one required skill. */
  "JOB_REQUIRED_SKILL",
  /** A published job states remote, or a city with its country. */
  "JOB_LOCATION_REQUIRED",
  /** The job is closed, which is final: it cannot change or reopen. */
  "JOB_CLOSED",
  /** Candidates: the job is no longer open (closed or paused), so it takes no applications. */
  "JOB_NOT_OPEN",
  /** The candidate already applied to this job (one application per job, also after withdrawing). */
  "ALREADY_APPLIED",
  /** The application was declined or withdrawn, which is final. */
  "APPLICATION_FINAL",
  /** What the company would see changed since the preview. Clients show the new preview to confirm again. */
  "PREVIEW_CHANGED",
  "LINK_LIMIT",
  /** An invitation for this candidate and assessment is already open. */
  "INVITATION_OPEN",
  /** Too soon after a decline (30 days) or an expiry (7 days) to invite again. */
  "INVITATION_WAIT",
  /** The invitation's deadline has passed. */
  "INVITATION_EXPIRED",
  /** The invitation must be accepted before the attempt starts. */
  "INVITATION_NOT_ACCEPTED",
  /** The invitation was declined, cancelled, completed or already used. */
  "INVITATION_FINAL",
] as const;

export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

export * from "./candidate";
export * from "./assessment";
export * from "./verified-score";
export * from "./skill-medal";
export * from "./takeable";
export * from "./load-state";
export * from "./profile-completeness";
export * from "./home";
export * from "./clerk";
export * from "./assessment-status";
export * from "./company";
export * from "./search-text";
export * from "./job";
export * from "./fit";
export * from "./company-fit";
export * from "./applicant";
export * from "./notification";
export * from "./my-application";
export * from "./next-steps";
export * from "./passport-share";
export * from "./discovery";
export * from "./assessment-invitation";
export * from "./legal";
