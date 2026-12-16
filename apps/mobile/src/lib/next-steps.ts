import type { ProfileCompletenessItem } from "@skillprove/shared";
import type { NextStepItem } from "@skillprove/validation";
import type { Href } from "expo-router";
import { invitationRoute } from "./invitations";

/** Where each missing profile item is added on the phone. */
export const COMPLETENESS_ROUTES: Record<ProfileCompletenessItem, Href> = {
  profile: "/profile/edit",
  headline: "/profile/edit",
  biography: "/profile/edit",
  location: "/profile/edit",
  skills: "/profile/skill",
  experience: { pathname: "/profile/item", params: { section: "experiences" } },
  education: { pathname: "/profile/item", params: { section: "education" } },
  languages: { pathname: "/profile/item", params: { section: "languages" } },
  preferences: "/profile/availability",
};

/** The screen each "what to do next" item opens on the phone. Every item has one. */
export function nextStepRoute(step: NextStepItem): Href {
  switch (step.kind) {
    case "continueAttempt":
      return { pathname: "/take/attempt", params: { attemptId: step.attemptId } };
    case "assessmentInvitation":
      return invitationRoute(step.invitationId);
    case "applicationUpdate":
      return { pathname: "/jobs/application", params: { applicationId: step.applicationId } };
    case "companyInvitations":
      // Settings lists pending invitations for everyone; the Company tab is only there for members.
      return "/settings";
    case "finishProfile":
      return COMPLETENESS_ROUTES[step.item];
    case "jobFit":
      return { pathname: "/jobs/detail", params: { jobId: step.jobId } };
    case "raiseFit":
      // The Skills tab's tests open the assessment with its usual confirmation before an attempt starts.
      return { pathname: "/skills", params: { view: "take", assessmentId: step.assessmentId } };
  }
}

/** A new candidate's list starts with "create your profile": the Home shows a welcome instead. */
export const isNewCandidate = (steps: readonly NextStepItem[]) => steps.some((s) => s.kind === "finishProfile" && s.item === "profile");
