import { useAuth } from "@clerk/expo";
import { createApiClient, errorMessageKey, fieldErrorsOf, validationMessageKey, type ApiClient } from "@skillprove/api-client";
import type { Translate } from "@skillprove/shared/i18n";
import { useMemo } from "react";
import { useI18n } from "../theme/preferences-provider";
import { apiBaseUrl } from "./api";

/** The API client for the signed-in user. Must render inside ClerkProvider (see SignedInGate). */
export function useApiClient(): ApiClient {
  const { getToken } = useAuth();
  const { locale } = useI18n();
  return useMemo(() => createApiClient({ baseUrl: apiBaseUrl ?? "", getToken, locale }), [getToken, locale]);
}

export const queryKeys = {
  me: ["me"] as const,
  myCompanies: ["my-companies"] as const,
  myInvitations: ["my-invitations"] as const,
  assessments: (companyId: string) => ["assessments", companyId] as const,
  assessment: (id: string, locale: string) => ["assessment", id, locale] as const,
  versions: (id: string) => ["assessment-versions", id] as const,
  job: (id: string) => ["ai-job", id] as const,
  ownProfile: ["own-profile"] as const,
  passport: (locale: string) => ["skill-passport", locale] as const,
  preview: (locale: string) => ["profile-preview", locale] as const,
  skillSearch: (locale: string, q: string) => ["skill-search", locale, q] as const,
  takeable: (locale: string) => ["takeable-assessments", locale] as const,
  attempt: (id: string) => ["attempt", id] as const,
  attemptResult: (id: string, locale: string) => ["attempt-result", id, locale] as const,
  companyJobs: (companyId: string) => ["company-jobs", companyId] as const,
  companyJob: (companyId: string, jobId: string) => ["company-job", companyId, jobId] as const,
  companyMembers: (companyId: string) => ["company-members", companyId] as const,
  companyInvitations: (companyId: string) => ["company-invitations", companyId] as const,
  companyVerification: (companyId: string) => ["company-verification", companyId] as const,
  companyFollowers: (companyId: string) => ["company-followers", companyId] as const,
  jobFeed: (locale: string) => ["job-feed", locale] as const,
  savedJobs: (locale: string) => ["saved-jobs", locale] as const,
  jobDetail: (id: string, locale: string) => ["job-detail", id, locale] as const,
  myApplications: ["my-applications"] as const,
  /** Prefix of both below, to refresh the candidate's assessment invitations together. */
  myAssessmentInvitationsAll: ["my-assessment-invitations"] as const,
  myAssessmentInvitations: (locale: string) => ["my-assessment-invitations", "list", locale] as const,
  myAssessmentInvitation: (id: string, locale: string) => ["my-assessment-invitations", "detail", id, locale] as const,
  passportLinks: ["passport-links"] as const,
  /** Prefix of `nextSteps`, to refresh it in every language. */
  nextStepsAll: ["next-steps"] as const,
  nextSteps: (locale: string) => ["next-steps", locale] as const,
  applyPreview: (jobId: string, locale: string) => ["apply-preview", jobId, locale] as const,
  /** Prefix of both below, to refresh them together. */
  notifications: ["notifications"] as const,
  notificationList: ["notifications", "list"] as const,
  notificationCount: ["notifications", "count"] as const,
};

export function fieldMessage(t: Translate, code: string | undefined): string | undefined {
  const key = validationMessageKey(code);
  return key ? t(key) : undefined;
}

export const errorMessage = (t: Translate, error: unknown) => t(errorMessageKey(error));
export { fieldErrorsOf };

export { joinList, orNull, splitList, yearsValue } from "./form-values";
