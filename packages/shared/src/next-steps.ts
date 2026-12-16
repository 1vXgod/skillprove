import type { ProfileCompleteness, ProfileCompletenessItem } from "./profile-completeness";

/**
 * "What to do next" on the candidate's Home (Milestone 11a, decided 2026-12-01): a short, ranked
 * list built from data the candidate already sees elsewhere. Each item carries the IDs its screen
 * needs and nothing more. Pure, so the ranking is tested.
 */

/** Fit at or above this counts as "a job that fits" (the same threshold push will use in M11b). */
export const NEXT_STEPS_FIT_THRESHOLD = 70;
export const NEXT_STEPS_MAX_ITEMS = 6;
const MAX_JOBS = 3;
const MAX_APPLICATION_UPDATES = 2;
const MAX_ASSESSMENT_INVITATIONS = 2;

export type NextStep =
  | { kind: "continueAttempt"; attemptId: string; title: string }
  | { kind: "assessmentInvitation"; invitationId: string; companyName: string; assessmentTitle: string; deadline: string }
  | { kind: "applicationUpdate"; notificationId: string; applicationId: string; status: "SHORTLISTED" | "DECLINED" }
  | { kind: "companyInvitations"; count: number }
  | { kind: "finishProfile"; item: ProfileCompletenessItem; percent: number }
  | { kind: "jobFit"; jobId: string; title: string; companyName: string; fit: number }
  | { kind: "raiseFit"; assessmentId: string; assessmentTitle: string; skillName: string; gain: number; jobId: string; jobTitle: string };
export type NextStepKind = NextStep["kind"];

export interface NextStepsJob {
  jobId: string;
  title: string;
  companyName: string;
  fit: number;
  /** What would raise this job's fit, with an assessment the candidate can take now when there is one. */
  raise: readonly { skillName: string; gain: number; assessment: { assessmentId: string; title: string } | null }[];
}

export interface NextStepsInput {
  /** An attempt in progress: a public one, or one taken through an invitation. */
  openAttempt: { attemptId: string; assessmentId: string; title: string } | null;
  /** Company invitations to an assessment still waiting for an answer, soonest deadline first. */
  assessmentInvitations: readonly { invitationId: string; companyName: string; assessmentTitle: string; deadline: string }[];
  /** Unread shortlisted or declined notifications, newest first. */
  applicationUpdates: readonly { notificationId: string; applicationId: string; status: "SHORTLISTED" | "DECLINED" }[];
  pendingInvitations: number;
  completeness: ProfileCompleteness;
  /** The candidate's best-fitting open jobs, best first (the feed's top). */
  jobs: readonly NextStepsJob[];
}

/**
 * In order: an attempt in progress, invitations to take an assessment (at most two), application
 * updates, company invitations, the next missing
 * profile item, jobs that fit (fit ≥ 70, at most three), and the takeable assessment that would
 * raise the fit most across the top jobs (whether or not they reach 70, since that is where
 * raising helps). At most six items.
 */
export function nextSteps(input: NextStepsInput): NextStep[] {
  const steps: NextStep[] = [];
  if (input.openAttempt) steps.push({ kind: "continueAttempt", attemptId: input.openAttempt.attemptId, title: input.openAttempt.title });
  for (const invitation of input.assessmentInvitations.slice(0, MAX_ASSESSMENT_INVITATIONS)) steps.push({ kind: "assessmentInvitation", ...invitation });
  for (const update of input.applicationUpdates.slice(0, MAX_APPLICATION_UPDATES)) steps.push({ kind: "applicationUpdate", ...update });
  if (input.pendingInvitations > 0) steps.push({ kind: "companyInvitations", count: input.pendingInvitations });
  if (input.completeness.next) steps.push({ kind: "finishProfile", item: input.completeness.next, percent: input.completeness.percent });

  const top = input.jobs.slice(0, MAX_JOBS);
  for (const job of top.filter((j) => j.fit >= NEXT_STEPS_FIT_THRESHOLD)) {
    steps.push({ kind: "jobFit", jobId: job.jobId, title: job.title, companyName: job.companyName, fit: job.fit });
  }

  let best: Extract<NextStep, { kind: "raiseFit" }> | null = null;
  for (const job of top) {
    for (const r of job.raise) {
      if (!r.assessment || r.gain <= 0) continue;
      if (!best || r.gain > best.gain) {
        best = { kind: "raiseFit", assessmentId: r.assessment.assessmentId, assessmentTitle: r.assessment.title, skillName: r.skillName, gain: r.gain, jobId: job.jobId, jobTitle: job.title };
      }
    }
  }
  // Not when that assessment is already the attempt in progress: "Continue" covers it.
  if (best && best.assessmentId !== input.openAttempt?.assessmentId) steps.push(best);

  return steps.slice(0, NEXT_STEPS_MAX_ITEMS);
}
