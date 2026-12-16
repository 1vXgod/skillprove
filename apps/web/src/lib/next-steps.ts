import type { ProfileCompletenessItem } from "@skillprove/shared";
import type { NextStepItem } from "@skillprove/validation";

/** Where each missing profile item is added on the website. */
export const COMPLETENESS_LINKS: Record<ProfileCompletenessItem, string> = {
  profile: "/profile",
  headline: "/profile",
  skills: "/skill-passport",
  experience: "/profile",
  biography: "/profile",
  location: "/profile",
  education: "/profile",
  languages: "/profile",
  preferences: "/profile",
};

/**
 * The website's page for a "what to do next" item, or null when only the app has one: candidates
 * apply, follow their applications and answer assessment invitations in the mobile app
 * (decided 2026-11-28, mobile first).
 */
export function nextStepHref(step: NextStepItem): string | null {
  switch (step.kind) {
    case "continueAttempt":
      return `/take/${encodeURIComponent(step.attemptId)}`;
    case "companyInvitations":
      // Company settings list pending invitations, with or without a company.
      return "/company";
    case "finishProfile":
      return COMPLETENESS_LINKS[step.item];
    case "raiseFit":
      return "/take";
    case "applicationUpdate":
    case "jobFit":
    case "assessmentInvitation":
      return null;
  }
}

/** A new candidate's list starts with "create your profile": the Home shows a welcome instead. */
export const isNewCandidate = (steps: readonly NextStepItem[]) => steps.some((s) => s.kind === "finishProfile" && s.item === "profile");
