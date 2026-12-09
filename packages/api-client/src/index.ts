import { API_BASE_PATH, type ApiErrorCode, type AvailabilityStatus, type EmploymentType, type ProfileSection, type WorkMode } from "@skillprove/shared";
import {
  apiFailureSchema,
  companyAssessmentInvitationDetailSchema,
  companyAssessmentInvitationListSchema,
  companyAssessmentInvitationSchema,
  invitedAttemptSchema,
  myAssessmentInvitationDetailSchema,
  myAssessmentInvitationListSchema,
  myAssessmentInvitationSchema,
  type ApiErrorDetails,
  type CompanyAssessmentInvitation,
  type CompanyAssessmentInvitationDetail,
  type CreateAssessmentInvitation,
  type MyAssessmentInvitation,
  type MyAssessmentInvitationDetail,
  discoveredCandidateDetailSchema,
  discoveryListSchema,
  savedCandidateListSchema,
  type DiscoveredCandidateDetail,
  type DiscoveryList,
  type SavedCandidateList,
  aiJobSchema,
  companyMemberListSchema,
  companyMemberSchema,
  companySchema,
  invitationAcceptedSchema,
  invitationCreatedSchema,
  invitationListSchema,
  followerCountSchema,
  jobDetailSchema,
  jobFeedSchema,
  jobPostListSchema,
  jobPostSchema,
  savedJobListSchema,
  applyPreviewSchema,
  myApplicationListSchema,
  myApplicationSchema,
  nextStepsSchema,
  type NextStepItem,
  passportLinkCreatedSchema,
  passportLinkListSchema,
  sharedPassportSchema,
  type PassportLink,
  type PassportLinkCreated,
  type PassportLinkCreateInput,
  type SharedPassport,
  notificationListSchema,
  notificationSchema,
  notificationsMarkedSchema,
  type Notification,
  type NotificationList,
  applicantDetailSchema,
  applicantListSchema,
  type ApplicantDetail,
  type ApplicantSummary,
  type ApplyPreview,
  type MyApplication,
  myCompanyListSchema,
  myInvitationListSchema,
  verificationRequestAdminListSchema,
  verificationStatusSchema,
  type Company,
  type CompanyCreateInput,
  type CompanyMember,
  type CompanyUpdateInput,
  type InvitationCreated,
  type JobDetail,
  type JobFeed,
  type JobFeedItem,
  type JobPost,
  type JobPostInput,
  type JobPostList,
  type JobPostUpdate,
  type InvitationCreateInput,
  type Invitation,
  type MemberUpdateInput,
  type MyCompany,
  type MyInvitation,
  type VerificationRequestInput,
  type VerificationStatus,
  apiSuccessSchema,
  assessmentDetailSchema,
  assessmentListSchema,
  assessmentPreviewSchema,
  attemptResultSchema,
  candidateAttemptSchema,
  takeableAssessmentListSchema,
  generationStartSchema,
  publishResultSchema,
  rubricSchema,
  versionListSchema,
  candidateViewSchema,
  certificateSchema,
  currentUserSchema,
  educationSchema,
  experienceSchema,
  healthSchema,
  languageSchema,
  ownProfileSchema,
  portfolioItemSchema,
  profilePreviewSchema,
  readinessSchema,
  selfReportedSkillSchema,
  skillPassportSchema,
  skillSearchResultSchema,
  VALIDATION_MESSAGES,
  type AiJob,
  type AssessmentDetail,
  type AssessmentList,
  type AssessmentPreview,
  type AttemptAnswers,
  type AttemptResult,
  type CandidateAttempt,
  type TakeableAssessmentList,
  type AssessmentUpdate,
  type AvailabilityInput,
  type GenerationRequest,
  type GenerationStart,
  type ManualAssessmentInput,
  type QuestionContent,
  type Rubric,
  type RubricInput,
  type VersionList,
  type CandidateView,
  type Certificate,
  type CertificateInput,
  type CurrentUser,
  type Education,
  type EducationInput,
  type Experience,
  type ExperienceInput,
  type Health,
  type Language,
  type LanguageInput,
  type PortfolioItem,
  type OwnProfile,
  type PortfolioInput,
  type PrivacyInput,
  type ProfileInput,
  type ProfilePreview,
  type ProfileUpdate,
  type Readiness,
  type SelfReportedSkill,
  type SelfReportedSkillInput,
  type SelfReportedSkillUpdate,
  type SkillPassport,
  type SkillSearchResult,
} from "@skillprove/validation";
import { z } from "zod";

/** `NETWORK_ERROR`, `TIMEOUT` and `INVALID_RESPONSE` originate in the client, never from the API. */
export type ApiClientErrorCode = ApiErrorCode | "NETWORK_ERROR" | "TIMEOUT" | "INVALID_RESPONSE";

/**
 * How long a request may take, including getting the session token, before it fails with
 * `TIMEOUT`. Every endpoint answers quickly (AI generation runs as a job after the response), so
 * this only ends requests to an API that is unreachable but does not refuse the connection, such
 * as a stopped server behind a tunnel. Without it they would wait forever.
 */
export const REQUEST_TIMEOUT_MS = 15_000;

export class ApiClientError extends Error {
  constructor(
    readonly code: ApiClientErrorCode,
    message: string,
    readonly status?: number,
    /** Validation message keys per field, when the API rejected the input. */
    readonly fields?: Record<string, string>,
    /** Extra facts for some codes: INVITATION_WAIT carries `waitUntil`, when inviting again is possible. */
    readonly details?: ApiErrorDetails,
  ) {
    super(message);
    this.name = "ApiClientError";
  }
}

export interface ApiClientOptions {
  baseUrl: string;
  /** Returns the current session token. Called per request, so renewed tokens are picked up. */
  getToken?: () => Promise<string | null>;
  /** Replaceable so tests can run without a server. */
  fetch?: typeof globalThis.fetch;
  /** The app's current language, so skill names come back translated. */
  locale?: "sq" | "en";
  /** Defaults to `REQUEST_TIMEOUT_MS`; replaceable so tests need not wait. */
  timeoutMs?: number;
}

export interface SectionInputs {
  experiences: ExperienceInput;
  education: EducationInput;
  certificates: CertificateInput;
  portfolio: PortfolioInput;
  languages: LanguageInput;
}

export interface SectionUpdates {
  experiences: ExperienceInput;
  education: EducationInput;
  certificates: CertificateInput;
  portfolio: PortfolioInput;
  languages: Pick<LanguageInput, "proficiency">;
}

export interface SectionItems {
  experiences: Experience;
  education: Education;
  certificates: Certificate;
  portfolio: PortfolioItem;
  languages: Language;
}

/** Create, update and delete for one profile section. */
export interface SectionApi<S extends ProfileSection> {
  add(input: SectionInputs[S]): Promise<SectionItems[S]>;
  update(id: string, input: SectionUpdates[S] & { expectedUpdatedAt: string }): Promise<SectionItems[S]>;
  remove(id: string): Promise<void>;
}

const deletedSchema = z.object({ deleted: z.literal(true) });
const acceptedSchema = invitationAcceptedSchema;
const verificationCreatedSchema = z.object({ id: z.uuid(), status: z.literal("PENDING"), createdAt: z.iso.datetime() });
const verificationReviewedSchema = z.object({ id: z.uuid(), status: z.enum(["APPROVED", "REJECTED"]), reviewedAt: z.iso.datetime().nullable() });

export type InvitationAccepted = z.infer<typeof acceptedSchema>;
export type VerificationRequestAdmin = z.infer<typeof verificationRequestAdminListSchema>["items"][number];

export interface ApiClient {
  getHealth(): Promise<Health>;
  getReadiness(): Promise<Readiness>;
  getCurrentUser(): Promise<CurrentUser>;

  /** Null when the user has not created a profile yet. */
  getOwnProfile(): Promise<OwnProfile | null>;
  createProfile(input: ProfileInput): Promise<OwnProfile>;
  updateProfile(input: ProfileUpdate): Promise<OwnProfile>;
  deleteProfile(): Promise<void>;
  updateAvailability(input: AvailabilityInput): Promise<OwnProfile>;
  updatePrivacy(input: PrivacyInput): Promise<OwnProfile>;
  getProfilePreview(): Promise<ProfilePreview>;

  sections: { [S in ProfileSection]: SectionApi<S> };

  searchSkills(query: { q?: string; cursor?: string; limit?: number }): Promise<SkillSearchResult>;
  addSelfReportedSkill(input: SelfReportedSkillInput): Promise<SelfReportedSkill>;
  updateSelfReportedSkill(skillId: string, input: SelfReportedSkillUpdate): Promise<SelfReportedSkill>;
  removeSelfReportedSkill(skillId: string): Promise<void>;
  getSkillPassport(): Promise<SkillPassport>;

  getCandidate(profileId: string): Promise<CandidateView>;

  // Taking assessments (candidates). Scores are computed on the server from stored answers;
  // nothing here can send one.
  listTakeableAssessments(): Promise<TakeableAssessmentList>;
  /** Starts an attempt, or returns the one already in progress, so a double tap uses no extra attempt. */
  startAttempt(assessmentId: string): Promise<CandidateAttempt>;
  getAttempt(attemptId: string): Promise<CandidateAttempt>;
  submitAttempt(attemptId: string, answers: AttemptAnswers): Promise<CandidateAttempt>;
  /** `pending` until scored; poll until `scored` or `failed`. */
  getAttemptResult(attemptId: string): Promise<AttemptResult>;

  // Assessments (company members). The AI provider key never reaches clients: generation is a job.
  listAssessments(companyId: string, query?: { page?: number; pageSize?: number; status?: string }): Promise<AssessmentList>;
  createAssessment(companyId: string, input: ManualAssessmentInput): Promise<AssessmentDetail>;
  startGeneration(companyId: string, input: GenerationRequest, idempotencyKey?: string): Promise<GenerationStart>;
  getAssessment(id: string): Promise<AssessmentDetail>;
  updateAssessment(id: string, input: AssessmentUpdate): Promise<AssessmentDetail>;
  deleteAssessment(id: string): Promise<void>;
  createDraft(id: string): Promise<AssessmentDetail>;
  getAssessmentPreview(id: string): Promise<AssessmentPreview>;
  addQuestion(id: string, question: QuestionContent): Promise<AssessmentDetail>;
  updateQuestion(id: string, questionId: string, question: QuestionContent): Promise<AssessmentDetail>;
  removeQuestion(id: string, questionId: string): Promise<AssessmentDetail>;
  reorderQuestions(id: string, questionIds: string[]): Promise<AssessmentDetail>;
  regenerateQuestion(id: string, questionId: string, additionalInstructions?: string | null, idempotencyKey?: string): Promise<GenerationStart>;
  getRubric(id: string): Promise<Rubric | null>;
  updateRubric(id: string, input: RubricInput): Promise<Rubric | null>;
  listVersions(id: string): Promise<VersionList>;
  publishAssessment(id: string): Promise<{ versionId: string; version: number }>;
  restoreVersion(id: string, versionId: string): Promise<AssessmentDetail>;
  getJob(jobId: string): Promise<AiJob>;
  retryJob(jobId: string): Promise<AiJob>;
  cancelJob(jobId: string): Promise<AiJob>;

  // Companies (Milestone 8). Roles are checked by the API on every call; see docs/companies.md.
  /** Needs a verified email (EMAIL_UNVERIFIED); a few per day (RATE_LIMITED, see companyErrorMessageKey). */
  createCompany(input: CompanyCreateInput): Promise<Company>;
  listMyCompanies(): Promise<MyCompany[]>;
  getCompany(companyId: string): Promise<Company>;
  updateCompany(companyId: string, input: CompanyUpdateInput): Promise<Company>;
  listMembers(companyId: string): Promise<CompanyMember[]>;
  updateMember(companyId: string, memberId: string, input: MemberUpdateInput): Promise<CompanyMember>;
  removeMember(companyId: string, memberId: string): Promise<void>;
  /** The signed-in user leaves; LAST_OWNER for the last active owner. Rejoining needs a new invitation. */
  leaveCompany(companyId: string): Promise<void>;
  listInvitations(companyId: string): Promise<Invitation[]>;
  /** The token comes back once; the web link is /invite/<token>. No email is sent. */
  createInvitation(companyId: string, input: InvitationCreateInput): Promise<InvitationCreated>;
  revokeInvitation(companyId: string, invitationId: string): Promise<void>;
  acceptInvitationToken(token: string): Promise<InvitationAccepted>;
  listMyInvitations(): Promise<MyInvitation[]>;
  acceptMyInvitation(invitationId: string): Promise<InvitationAccepted>;
  getVerification(companyId: string): Promise<VerificationStatus>;
  requestVerification(companyId: string, input: VerificationRequestInput): Promise<{ id: string; status: "PENDING"; createdAt: string }>;
  /** Platform administrators only. */
  listPendingVerifications(): Promise<VerificationRequestAdmin[]>;
  // Job posts (Milestone 9). Owners, admins and recruiters create and edit; owners and admins
  // publish and close. Publishing needs a verified company (COMPANY_UNVERIFIED otherwise).
  /** Each with its applicant counts (`applicants.total`, `applicants.new`). */
  listCompanyJobs(companyId: string, query?: { status?: JobPost["status"] }): Promise<JobPostList["items"]>;
  getCompanyJob(companyId: string, jobId: string): Promise<JobPost>;
  createJob(companyId: string, input: JobPostInput): Promise<JobPost>;
  /** CONFLICT if someone saved first; JOB_CLOSED once closed. */
  updateJob(companyId: string, jobId: string, input: JobPostUpdate): Promise<JobPost>;
  /** COMPANY_UNVERIFIED, JOB_REQUIRED_SKILL, JOB_LOCATION_REQUIRED or JOB_CLOSED when it cannot be published. */
  publishJob(companyId: string, jobId: string): Promise<JobPost>;
  /** Final: a closed job cannot reopen. */
  closeJob(companyId: string, jobId: string): Promise<JobPost>;
  /** How many users follow the company (members only); never who. */
  getFollowerCount(companyId: string): Promise<number>;

  // Jobs for candidates: open jobs only, ranked and explained by the user's live fit-v1.
  getJobFeed(query?: { cursor?: string; limit?: number }): Promise<JobFeed>;
  /** The fit breakdown and what would raise it, with takeable assessments linked. 404 unless open. */
  getJobDetail(jobId: string): Promise<JobDetail>;
  saveJob(jobId: string): Promise<void>;
  unsaveJob(jobId: string): Promise<void>;
  listSavedJobs(): Promise<JobFeedItem[]>;
  followCompany(companyId: string): Promise<void>;
  unfollowCompany(companyId: string): Promise<void>;

  // Applications (Milestone 10). The preview lists exactly what the company will see and its fit;
  // applying confirms that preview (PREVIEW_CHANGED if it changed since, ALREADY_APPLIED, JOB_NOT_OPEN).
  getApplyPreview(jobId: string): Promise<ApplyPreview>;
  applyToJob(jobId: string, previewId: string): Promise<MyApplication>;
  listMyApplications(): Promise<MyApplication[]>;
  /** Final: APPLICATION_FINAL if already declined or withdrawn. */
  withdrawApplication(applicationId: string): Promise<MyApplication>;

  // Applicants (owners, admins and recruiters): only what the candidate shared when applying, minus
  // what they hid since; withdrawn ones show status and dates. Opening one marks it viewed.
  listApplicants(companyId: string, jobId: string): Promise<ApplicantSummary[]>;
  getApplicant(companyId: string, applicationId: string): Promise<ApplicantDetail>;
  /** Notifies the candidate. APPLICATION_FINAL once declined or withdrawn. */
  setApplicantStatus(companyId: string, applicationId: string, status: "shortlist" | "decline"): Promise<ApplicantDetail>;

  // Discovery (Milestone 12): owners, admins and recruiters of a verified company (COMPANY_UNVERIFIED
  // otherwise). Candidates as verified companies see them, ranked by live fit for `jobId` if given.
  // Reads are limited per company (RATE_LIMITED). Saving is private; the candidate is never told.
  discoverCandidates(companyId: string, query?: DiscoveryFilters): Promise<DiscoveryList>;
  getDiscoveredCandidate(companyId: string, profileId: string, jobId?: string): Promise<DiscoveredCandidateDetail>;
  listSavedCandidates(companyId: string, jobId?: string): Promise<SavedCandidateList["items"]>;
  saveCandidate(companyId: string, profileId: string): Promise<void>;
  unsaveCandidate(companyId: string, profileId: string): Promise<void>;

  // Assessment invitations (Milestone 12). Companies (owners, admins, recruiters of a verified company)
  // invite by profile ID: INVITATION_OPEN, INVITATION_WAIT, RATE_LIMITED (30 per 24 hours), 404 for
  // anyone they may not invite. Candidates accept with the preview they confirmed (PREVIEW_CHANGED).
  inviteCandidate(companyId: string, input: CreateAssessmentInvitation): Promise<CompanyAssessmentInvitation>;
  /** `profileId`: one candidate, only while this company can see them (otherwise empty). */
  listCompanyAssessmentInvitations(companyId: string, query?: { assessmentId?: string; status?: CompanyAssessmentInvitation["status"]; profileId?: string }): Promise<CompanyAssessmentInvitation[]>;
  /** One invitation; once completed, the result as the candidate consented to show it. Reading a result is audited. */
  getCompanyAssessmentInvitation(companyId: string, invitationId: string): Promise<CompanyAssessmentInvitationDetail>;
  /** Pending only; INVITATION_FINAL otherwise. The candidate is notified. */
  cancelAssessmentInvitation(companyId: string, invitationId: string): Promise<CompanyAssessmentInvitation>;
  listMyAssessmentInvitations(): Promise<MyAssessmentInvitation[]>;
  /** With the accept preview while pending. */
  getMyAssessmentInvitation(invitationId: string): Promise<MyAssessmentInvitationDetail>;
  acceptAssessmentInvitation(invitationId: string, previewId: string): Promise<MyAssessmentInvitation>;
  declineAssessmentInvitation(invitationId: string): Promise<MyAssessmentInvitation>;
  /** The invitation's one attempt; continue with the usual take flow. */
  startInvitedAttempt(invitationId: string): Promise<{ attemptId: string; created: boolean }>;

  /** "What to do next" on the Home (Milestone 11a): at most six ranked items, each with the IDs its screen needs. */
  getNextSteps(): Promise<NextStepItem[]>;

  // Share links (Milestone 11a): up to 5 active, labelled, expiring after 7, 30 (default) or 90
  // days or never. The token comes back once, from create; LINK_LIMIT with 5 active.
  listPassportLinks(): Promise<PassportLink[]>;
  createPassportLink(input: PassportLinkCreateInput): Promise<PassportLinkCreated>;
  revokePassportLink(linkId: string): Promise<void>;
  /** Public, no session: the token travels in a header, never in the URL. 404 for any bad token; RATE_LIMITED when blocked. */
  getSharedPassport(token: string): Promise<SharedPassport>;

  // Notifications (Milestone 10): the signed-in user's own, newest first, each with its message and
  // where it leads. `unreadCount` covers all of them. Marking one read twice keeps the first time.
  listNotifications(options?: { cursor?: string; limit?: number }): Promise<NotificationList>;
  markNotificationRead(notificationId: string): Promise<Notification>;
  markAllNotificationsRead(): Promise<void>;

  /** Platform administrators only. The note is shown to the company's owners. */
  reviewVerification(companyId: string, input: { decision: "VERIFIED" | "REJECTED"; note?: string | null }): Promise<{ id: string; status: "APPROVED" | "REJECTED"; reviewedAt: string | null }>;
}

type RequestOptions = { authenticated?: boolean; body?: unknown; query?: Record<string, string | number | undefined>; headers?: Record<string, string> };

export function createApiClient({ baseUrl, getToken, fetch: fetchFn, locale, timeoutMs = REQUEST_TIMEOUT_MS }: ApiClientOptions): ApiClient {
  const root = baseUrl.replace(/\/+$/, "");

  /** Fails with `TIMEOUT` if the whole request (token, response and body) takes too long. */
  async function request<T>(method: "GET" | "POST" | "PUT" | "DELETE", path: string, schema: z.ZodType<T>, options: RequestOptions = {}): Promise<T> {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timedOut = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new ApiClientError("TIMEOUT", "The API did not respond in time."));
      }, timeoutMs);
    });
    try {
      return await Promise.race([perform(method, path, schema, options, controller.signal), timedOut]);
    } finally {
      clearTimeout(timer);
    }
  }

  async function perform<T>(method: "GET" | "POST" | "PUT" | "DELETE", path: string, schema: z.ZodType<T>, options: RequestOptions, signal: AbortSignal): Promise<T> {
    const headers: Record<string, string> = { Accept: "application/json" };
    if (options.authenticated) {
      const token = await getToken?.();
      if (!token) throw new ApiClientError("UNAUTHENTICATED", "You are not signed in.");
      headers.Authorization = `Bearer ${token}`;
    }
    if (options.body !== undefined) headers["Content-Type"] = "application/json";
    Object.assign(headers, options.headers);

    const params = new URLSearchParams();
    for (const [key, value] of Object.entries({ locale, ...options.query })) {
      if (value !== undefined && String(value) !== "") params.set(key, String(value));
    }
    const search = params.size > 0 ? `?${params.toString()}` : "";

    let response: Response;
    try {
      response = await (fetchFn ?? globalThis.fetch)(`${root}${API_BASE_PATH}${path}${search}`, {
        method,
        headers,
        ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
        signal,
      });
    } catch {
      throw new ApiClientError("NETWORK_ERROR", "The API could not be reached.");
    }

    const body: unknown = await response.json().catch(() => undefined);

    const failure = apiFailureSchema.safeParse(body);
    if (failure.success) {
      const { code, message, fields, details } = failure.data.error;
      throw new ApiClientError(code, message, response.status, fields, details);
    }

    const success = apiSuccessSchema(schema).safeParse(body);
    if (!response.ok || !success.success) {
      // The paths name the fields that did not match, for logs and debugging. Users see the
      // translated message for INVALID_RESPONSE, never this text.
      const paths = success.success ? [] : [...new Set(success.error.issues.map((issue) => issue.path.join(".")))].slice(0, 5);
      throw new ApiClientError("INVALID_RESPONSE", `The API returned an unexpected response${paths.length ? ` (${paths.join(", ")})` : ""}.`, response.status);
    }
    return success.data.data;
  }

  const get = <T>(path: string, schema: z.ZodType<T>, authenticated = false, query?: Record<string, string | number | undefined>) =>
    request("GET", path, schema, { authenticated, query });
  const send = <T>(method: "POST" | "PUT", path: string, schema: z.ZodType<T>, body: unknown) =>
    request(method, path, schema, { authenticated: true, body });
  const remove = async (path: string) => {
    await request("DELETE", path, deletedSchema, { authenticated: true });
  };
  const segment = encodeURIComponent;
  const removeWith = async (path: string, key: "removed" | "revoked" | "left") => {
    await request("DELETE", path, z.object({ [key]: z.literal(true) }), { authenticated: true });
  };
  const company = (id: string) => `/companies/${segment(id)}`;

  function sectionApi<S extends ProfileSection>(section: S, schema: z.ZodType<SectionItems[S]>): SectionApi<S> {
    return {
      add: (input) => send("POST", `/me/profile/${section}`, schema, input),
      update: (id, input) => send("PUT", `/me/profile/${section}/${segment(id)}`, schema, input),
      remove: (id) => remove(`/me/profile/${section}/${segment(id)}`),
    };
  }

  return {
    getHealth: () => get("/health", healthSchema),
    getReadiness: () => get("/health/ready", readinessSchema),
    getCurrentUser: () => get("/me", currentUserSchema, true),

    getOwnProfile: async () => {
      try {
        return await get("/me/profile", ownProfileSchema, true);
      } catch (error) {
        if (error instanceof ApiClientError && error.code === "NOT_FOUND") return null;
        throw error;
      }
    },
    createProfile: (input) => send("POST", "/me/profile", ownProfileSchema, input),
    updateProfile: (input) => send("PUT", "/me/profile", ownProfileSchema, input),
    deleteProfile: () => remove("/me/profile"),
    updateAvailability: (input) => send("PUT", "/me/profile/availability", ownProfileSchema, input),
    updatePrivacy: (input) => send("PUT", "/me/profile/privacy", ownProfileSchema, input),
    getProfilePreview: () => get("/me/profile/preview", profilePreviewSchema, true),

    sections: {
      experiences: sectionApi("experiences", experienceSchema),
      education: sectionApi("education", educationSchema),
      certificates: sectionApi("certificates", certificateSchema),
      portfolio: sectionApi("portfolio", portfolioItemSchema),
      languages: sectionApi("languages", languageSchema),
    },

    searchSkills: (query) => get("/skills", skillSearchResultSchema, true, query),
    addSelfReportedSkill: (input) => send("POST", "/me/skills", selfReportedSkillSchema, input),
    updateSelfReportedSkill: (skillId, input) => send("PUT", `/me/skills/${segment(skillId)}`, selfReportedSkillSchema, input),
    removeSelfReportedSkill: (skillId) => remove(`/me/skills/${segment(skillId)}`),
    getSkillPassport: () => get("/me/skill-passport", skillPassportSchema, true),

    getCandidate: (profileId) => get(`/candidates/${segment(profileId)}`, candidateViewSchema, true),

    listTakeableAssessments: () => get("/me/assessments", takeableAssessmentListSchema, true),
    startAttempt: (assessmentId) => send("POST", `/me/assessments/${segment(assessmentId)}/attempts`, candidateAttemptSchema, undefined),
    getAttempt: (attemptId) => get(`/me/attempts/${segment(attemptId)}`, candidateAttemptSchema, true),
    submitAttempt: (attemptId, answers) => send("POST", `/me/attempts/${segment(attemptId)}/submit`, candidateAttemptSchema, { answers }),
    getAttemptResult: (attemptId) => get(`/me/attempts/${segment(attemptId)}/result`, attemptResultSchema, true),

    listAssessments: (companyId, query) => get(`/companies/${segment(companyId)}/assessments`, assessmentListSchema, true, query),
    createAssessment: (companyId, input) => send("POST", `/companies/${segment(companyId)}/assessments`, assessmentDetailSchema, input),
    startGeneration: (companyId, input, idempotencyKey) =>
      request("POST", `/companies/${segment(companyId)}/assessments/generate`, generationStartSchema, {
        authenticated: true,
        body: input,
        headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
      }),
    getAssessment: (id) => get(`/assessments/${segment(id)}`, assessmentDetailSchema, true),
    updateAssessment: (id, input) => send("PUT", `/assessments/${segment(id)}`, assessmentDetailSchema, input),
    deleteAssessment: (id) => remove(`/assessments/${segment(id)}`),
    createDraft: (id) => send("POST", `/assessments/${segment(id)}/draft`, assessmentDetailSchema, undefined),
    getAssessmentPreview: (id) => get(`/assessments/${segment(id)}/preview`, assessmentPreviewSchema, true),
    addQuestion: (id, question) => send("POST", `/assessments/${segment(id)}/questions`, assessmentDetailSchema, question),
    updateQuestion: (id, questionId, question) =>
      send("PUT", `/assessments/${segment(id)}/questions/${segment(questionId)}`, assessmentDetailSchema, question),
    removeQuestion: (id, questionId) =>
      request("DELETE", `/assessments/${segment(id)}/questions/${segment(questionId)}`, assessmentDetailSchema, { authenticated: true }),
    reorderQuestions: (id, questionIds) => send("PUT", `/assessments/${segment(id)}/questions/reorder`, assessmentDetailSchema, { questionIds }),
    regenerateQuestion: (id, questionId, additionalInstructions, idempotencyKey) =>
      request("POST", `/assessments/${segment(id)}/questions/${segment(questionId)}/regenerate`, generationStartSchema, {
        authenticated: true,
        body: { additionalInstructions: additionalInstructions ?? null },
        headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
      }),
    getRubric: (id) => get(`/assessments/${segment(id)}/rubric`, rubricSchema.nullable(), true),
    updateRubric: (id, input) => send("PUT", `/assessments/${segment(id)}/rubric`, rubricSchema.nullable(), input),
    listVersions: (id) => get(`/assessments/${segment(id)}/versions`, versionListSchema, true),
    publishAssessment: (id) => send("POST", `/assessments/${segment(id)}/publish`, publishResultSchema, undefined),
    restoreVersion: (id, versionId) =>
      send("POST", `/assessments/${segment(id)}/versions/${segment(versionId)}/restore`, assessmentDetailSchema, undefined),
    getJob: (jobId) => get(`/ai/jobs/${segment(jobId)}`, aiJobSchema, true),
    retryJob: (jobId) => send("POST", `/ai/jobs/${segment(jobId)}/retry`, aiJobSchema, undefined),
    cancelJob: (jobId) => send("POST", `/ai/jobs/${segment(jobId)}/cancel`, aiJobSchema, undefined),

    createCompany: (input) => send("POST", "/companies", companySchema, input),
    listMyCompanies: async () => (await get("/me/companies", myCompanyListSchema, true)).items,
    getCompany: (id) => get(company(id), companySchema, true),
    updateCompany: (id, input) => send("PUT", company(id), companySchema, input),
    listMembers: async (id) => (await get(`${company(id)}/members`, companyMemberListSchema, true)).items,
    updateMember: (id, memberId, input) => send("PUT", `${company(id)}/members/${segment(memberId)}`, companyMemberSchema, input),
    removeMember: (id, memberId) => removeWith(`${company(id)}/members/${segment(memberId)}`, "removed"),
    leaveCompany: (id) => removeWith(`${company(id)}/members/me`, "left"),
    listInvitations: async (id) => (await get(`${company(id)}/invitations`, invitationListSchema, true)).items,
    createInvitation: (id, input) => send("POST", `${company(id)}/invitations`, invitationCreatedSchema, input),
    revokeInvitation: (id, invitationId) => removeWith(`${company(id)}/invitations/${segment(invitationId)}`, "revoked"),
    acceptInvitationToken: (token) => send("POST", "/invitations/accept", acceptedSchema, { token }),
    listMyInvitations: async () => (await get("/me/invitations", myInvitationListSchema, true)).items,
    acceptMyInvitation: (invitationId) => send("POST", `/me/invitations/${segment(invitationId)}/accept`, acceptedSchema, undefined),
    getVerification: (id) => get(`${company(id)}/verification`, verificationStatusSchema, true),
    requestVerification: (id, input) => send("POST", `${company(id)}/verification`, verificationCreatedSchema, input),
    listPendingVerifications: async () => (await get("/admin/verification-requests", verificationRequestAdminListSchema, true)).items,
    reviewVerification: (id, input) => send("POST", `/admin${company(id)}/verification`, verificationReviewedSchema, input),

    listCompanyJobs: async (id, query) => (await get(`${company(id)}/jobs`, jobPostListSchema, true, query)).items,
    getCompanyJob: (id, jobId) => get(`${company(id)}/jobs/${segment(jobId)}`, jobPostSchema, true),
    createJob: (id, input) => send("POST", `${company(id)}/jobs`, jobPostSchema, input),
    updateJob: (id, jobId, input) => send("PUT", `${company(id)}/jobs/${segment(jobId)}`, jobPostSchema, input),
    publishJob: (id, jobId) => send("POST", `${company(id)}/jobs/${segment(jobId)}/publish`, jobPostSchema, undefined),
    closeJob: (id, jobId) => send("POST", `${company(id)}/jobs/${segment(jobId)}/close`, jobPostSchema, undefined),
    getFollowerCount: async (id) => (await get(`${company(id)}/followers`, followerCountSchema, true)).count,

    getJobFeed: (query) => get("/jobs", jobFeedSchema, true, query),
    getJobDetail: (jobId) => get(`/jobs/${segment(jobId)}`, jobDetailSchema, true),
    saveJob: async (jobId) => {
      await send("POST", `/jobs/${segment(jobId)}/save`, z.object({ saved: z.literal(true) }), undefined);
    },
    unsaveJob: async (jobId) => {
      await request("DELETE", `/jobs/${segment(jobId)}/save`, z.object({ saved: z.literal(false) }), { authenticated: true });
    },
    listSavedJobs: async () => (await get("/me/saved-jobs", savedJobListSchema, true)).items,
    getApplyPreview: (jobId) => get(`/jobs/${segment(jobId)}/apply`, applyPreviewSchema, true),
    applyToJob: (jobId, previewId) => send("POST", `/jobs/${segment(jobId)}/apply`, myApplicationSchema, { confirm: true, previewId }),
    listMyApplications: async () => (await get("/me/applications", myApplicationListSchema, true)).items,
    withdrawApplication: (applicationId) => send("POST", `/me/applications/${segment(applicationId)}/withdraw`, myApplicationSchema, undefined),
    getNextSteps: async () => (await get("/me/next-steps", nextStepsSchema, true)).items,
    listPassportLinks: async () => (await get("/me/passport/links", passportLinkListSchema, true)).items,
    createPassportLink: (input) => send("POST", "/me/passport/links", passportLinkCreatedSchema, input),
    revokePassportLink: async (linkId) => {
      await request("DELETE", `/me/passport/links/${segment(linkId)}`, z.object({ revoked: z.literal(true) }), { authenticated: true });
    },
    getSharedPassport: (token) => request("GET", "/passport", sharedPassportSchema, { headers: { "X-Passport-Token": token } }),
    listNotifications: (options = {}) => get("/me/notifications", notificationListSchema, true, { cursor: options.cursor, limit: options.limit }),
    markNotificationRead: (notificationId) => send("POST", `/me/notifications/${segment(notificationId)}/read`, notificationSchema, undefined),
    markAllNotificationsRead: async () => {
      await send("POST", "/me/notifications/read-all", notificationsMarkedSchema, undefined);
    },
    listApplicants: async (id, jobId) => (await get(`${company(id)}/jobs/${segment(jobId)}/applications`, applicantListSchema, true)).items,
    getApplicant: (id, applicationId) => get(`${company(id)}/applications/${segment(applicationId)}`, applicantDetailSchema, true),
    setApplicantStatus: (id, applicationId, status) => send("POST", `${company(id)}/applications/${segment(applicationId)}/${status}`, applicantDetailSchema, undefined),
    inviteCandidate: (id, input) => send("POST", `${company(id)}/assessment-invitations`, companyAssessmentInvitationSchema, input),
    listCompanyAssessmentInvitations: async (id, query = {}) => (await get(`${company(id)}/assessment-invitations`, companyAssessmentInvitationListSchema, true, query)).items,
    getCompanyAssessmentInvitation: (id, invitationId) => get(`${company(id)}/assessment-invitations/${segment(invitationId)}`, companyAssessmentInvitationDetailSchema, true),
    cancelAssessmentInvitation: (id, invitationId) => send("POST", `${company(id)}/assessment-invitations/${segment(invitationId)}/cancel`, companyAssessmentInvitationSchema, undefined),
    listMyAssessmentInvitations: async () => (await get("/me/assessment-invitations", myAssessmentInvitationListSchema, true)).items,
    getMyAssessmentInvitation: (invitationId) => get(`/me/assessment-invitations/${segment(invitationId)}`, myAssessmentInvitationDetailSchema, true),
    acceptAssessmentInvitation: (invitationId, previewId) => send("POST", `/me/assessment-invitations/${segment(invitationId)}/accept`, myAssessmentInvitationSchema, { confirm: true, previewId }),
    declineAssessmentInvitation: (invitationId) => send("POST", `/me/assessment-invitations/${segment(invitationId)}/decline`, myAssessmentInvitationSchema, undefined),
    startInvitedAttempt: (invitationId) => send("POST", `/me/assessment-invitations/${segment(invitationId)}/start`, invitedAttemptSchema, undefined),
    discoverCandidates: (id, query = {}) => {
      const join = (value?: readonly string[]) => (value?.length ? value.join(",") : undefined);
      return get(`${company(id)}/discovery`, discoveryListSchema, true, {
        jobId: query.jobId,
        skillIds: join(query.skillIds),
        verifiedOnly: query.verifiedOnly === undefined ? undefined : String(query.verifiedOnly),
        city: query.city,
        countryCode: query.countryCode,
        workModes: join(query.workModes),
        employmentTypes: join(query.employmentTypes),
        availabilityStatuses: join(query.availabilityStatuses),
        page: query.page,
        pageSize: query.pageSize,
      });
    },
    getDiscoveredCandidate: (id, profileId, jobId) => get(`${company(id)}/discovery/${segment(profileId)}`, discoveredCandidateDetailSchema, true, { jobId }),
    listSavedCandidates: async (id, jobId) => (await get(`${company(id)}/saved-candidates`, savedCandidateListSchema, true, { jobId })).items,
    saveCandidate: async (id, profileId) => {
      await request("PUT", `${company(id)}/saved-candidates/${segment(profileId)}`, z.object({ saved: z.literal(true) }), { authenticated: true });
    },
    unsaveCandidate: async (id, profileId) => {
      await request("DELETE", `${company(id)}/saved-candidates/${segment(profileId)}`, z.object({ saved: z.literal(false) }), { authenticated: true });
    },
    followCompany: async (id) => {
      await send("POST", `${company(id)}/follow`, z.object({ following: z.literal(true) }), undefined);
    },
    unfollowCompany: async (id) => {
      await request("DELETE", `${company(id)}/follow`, z.object({ following: z.literal(false) }), { authenticated: true });
    },
  };
}

/** Discovery filters as the client takes them; lists are sent comma-separated. */
export interface DiscoveryFilters {
  jobId?: string;
  skillIds?: readonly string[];
  verifiedOnly?: boolean;
  city?: string;
  countryCode?: string;
  workModes?: readonly WorkMode[];
  employmentTypes?: readonly EmploymentType[];
  availabilityStatuses?: readonly AvailabilityStatus[];
  page?: number;
  pageSize?: number;
}

const VALIDATION_KEYS = VALIDATION_MESSAGES;
export type ValidationMessageKey = `validation.${(typeof VALIDATION_KEYS)[number]}`;
export type ErrorMessageKey =
  | ValidationMessageKey
  | "errors.conflict"
  | "errors.network"
  | "errors.invalidResponse"
  | "errors.generic"
  | "errors.rateLimited"
  | "errors.companyRateLimited"
  | "errors.aiUnavailable"
  | "errors.profileRequired"
  | "errors.attemptsExhausted"
  | "errors.attemptExpired"
  | "errors.retriesExhausted"
  | "errors.emailUnverified"
  | "errors.lastOwner"
  | "errors.invitationInvalid"
  | "errors.invitationEmailMismatch"
  | "errors.alreadyMember"
  | "errors.companyUnverified"
  | "errors.jobRequiredSkill"
  | "errors.jobLocationRequired"
  | "errors.jobClosed"
  | "errors.jobNotOpen"
  | "errors.alreadyApplied"
  | "errors.applicationFinal"
  | "errors.previewChanged"
  | "errors.linkLimit"
  | "errors.invitationOpen"
  | "errors.invitationWait"
  | "errors.invitationExpired"
  | "errors.invitationNotAccepted"
  | "errors.invitationFinal";

/** The translation key for a field's validation code, or undefined for anything unrecognised. */
export function validationMessageKey(code: string | undefined): ValidationMessageKey | undefined {
  const known = VALIDATION_KEYS.find((key) => key === code);
  return known ? `validation.${known}` : undefined;
}

/**
 * The translation key for a failed request, shared by web and mobile so both say the same
 * thing. Field errors belong on their fields; this is the message for the form as a whole.
 */
export function errorMessageKey(error: unknown): ErrorMessageKey {
  if (!(error instanceof ApiClientError)) return "errors.generic";
  if (error.code === "NETWORK_ERROR" || error.code === "TIMEOUT") return "errors.network";
  if (error.code === "INVALID_RESPONSE") return "errors.invalidResponse";
  if (error.code === "RATE_LIMITED") return "errors.rateLimited";
  if (error.code === "EMAIL_UNVERIFIED") return "errors.emailUnverified";
  if (error.code === "LAST_OWNER") return "errors.lastOwner";
  if (error.code === "INVITATION_INVALID") return "errors.invitationInvalid";
  if (error.code === "INVITATION_EMAIL_MISMATCH") return "errors.invitationEmailMismatch";
  if (error.code === "ALREADY_MEMBER") return "errors.alreadyMember";
  if (error.code === "COMPANY_UNVERIFIED") return "errors.companyUnverified";
  if (error.code === "JOB_REQUIRED_SKILL") return "errors.jobRequiredSkill";
  if (error.code === "JOB_LOCATION_REQUIRED") return "errors.jobLocationRequired";
  if (error.code === "JOB_CLOSED") return "errors.jobClosed";
  if (error.code === "JOB_NOT_OPEN") return "errors.jobNotOpen";
  if (error.code === "ALREADY_APPLIED") return "errors.alreadyApplied";
  if (error.code === "APPLICATION_FINAL") return "errors.applicationFinal";
  if (error.code === "PREVIEW_CHANGED") return "errors.previewChanged";
  if (error.code === "LINK_LIMIT") return "errors.linkLimit";
  if (error.code === "INVITATION_OPEN") return "errors.invitationOpen";
  if (error.code === "INVITATION_WAIT") return "errors.invitationWait";
  if (error.code === "INVITATION_EXPIRED") return "errors.invitationExpired";
  if (error.code === "INVITATION_NOT_ACCEPTED") return "errors.invitationNotAccepted";
  if (error.code === "INVITATION_FINAL") return "errors.invitationFinal";
  if (error.code === "SERVICE_UNAVAILABLE") return "errors.aiUnavailable";
  if (error.code === "PROFILE_REQUIRED") return "errors.profileRequired";
  if (error.code === "ATTEMPTS_EXHAUSTED") return "errors.attemptsExhausted";
  if (error.code === "ATTEMPT_EXPIRED") return "errors.attemptExpired";
  if (error.code === "RETRIES_EXHAUSTED") return "errors.retriesExhausted";
  if (error.code === "CONFLICT" && !error.fields) return "errors.conflict";
  if (error.code === "CONFLICT" || error.code === "BAD_REQUEST") {
    return validationMessageKey(Object.values(error.fields ?? {})[0]) ?? "errors.generic";
  }
  return "errors.generic";
}

/**
 * Like errorMessageKey, for creating a company: its RATE_LIMITED is the companies-per-day limit,
 * not the AI generation limit.
 */
export function companyErrorMessageKey(error: unknown): ErrorMessageKey {
  if (error instanceof ApiClientError && error.code === "RATE_LIMITED") return "errors.companyRateLimited";
  return errorMessageKey(error);
}

export function fieldErrorsOf(error: unknown): Record<string, string> {
  return error instanceof ApiClientError ? (error.fields ?? {}) : {};
}
