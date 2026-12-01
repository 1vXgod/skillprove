import type { JobApplicationStatus } from "./job";

/**
 * An application as its candidate sees it (Milestone 10, slice 6). A company opening it is not
 * shown to the candidate (decided 2026-12-01): VIEWED reads as SUBMITTED, and the opening time is
 * never sent to them.
 */
export const CANDIDATE_APPLICATION_STATUSES = ["SUBMITTED", "SHORTLISTED", "DECLINED", "WITHDRAWN"] as const;
export type CandidateApplicationStatus = (typeof CANDIDATE_APPLICATION_STATUSES)[number];

export function candidateApplicationStatus(status: JobApplicationStatus): CandidateApplicationStatus {
  return status === "VIEWED" ? "SUBMITTED" : status;
}

/** Declined and withdrawn are final; anything else can still be withdrawn. */
export function canWithdraw(status: CandidateApplicationStatus): boolean {
  return status === "SUBMITTED" || status === "SHORTLISTED";
}
