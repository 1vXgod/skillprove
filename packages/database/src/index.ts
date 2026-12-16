import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/prisma/client";

export { Prisma, PrismaClient } from "./generated/prisma/client";
export * from "./generated/prisma/enums";
export {
  findActiveCompanyMembership,
  findActivePlatformAdmin,
  findUserByAuthSubject,
  loadUserAccess,
} from "./repositories/authorization";
export { companyScope, type CompanyScope } from "./repositories/company-scope";
export {
  CompanyDataError,
  companiesCreatedSince,
  createCompany,
  getCompany,
  listMyCompanies,
  updateCompanyProfile,
  type CompanyCreateData,
  type CompanyDataErrorReason,
  type CompanyProfileData,
  type CompanyRecord,
  type MyCompanyRecord,
} from "./repositories/companies";
export {
  acceptInvitation,
  createInvitation,
  INVITATION_TTL_DAYS,
  listMyInvitations,
  listPendingInvitations,
  MAX_PENDING_INVITATIONS,
  revokeInvitation,
  type InvitationRecord,
  type MyInvitationRecord,
} from "./repositories/company-invitations";
export {
  getVerificationStatus,
  listPendingVerificationRequests,
  reviewVerificationRequest,
  submitVerificationRequest,
  type Reviewer,
  type VerificationRequestData,
  type VerificationRequestRecord,
  type VerificationStatusRecord,
} from "./repositories/company-verification";
export { leaveCompany, listCompanyMembers, removeCompanyMember, updateCompanyMember, type CompanyMemberRecord, type MemberChange } from "./repositories/company-members";
export { CandidateDataError, type CandidateDataErrorReason } from "./repositories/candidate-errors";
export {
  addSectionItem,
  createProfile,
  deleteProfile,
  deleteSectionItem,
  getOwnProfile,
  updateAvailability,
  updatePrivacy,
  updateProfile,
  updateSectionItem,
  type OwnProfileRecord,
  type SectionName,
} from "./repositories/candidate-profile";
export {
  audienceCanView,
  getCandidateView,
  getProfilePreview,
  resolveViewerAudience,
  type CandidateViewRecord,
  type ViewerAudience,
} from "./repositories/candidate-view";
export { countPassportSkills, getSkillPassport } from "./repositories/skill-passport";
export {
  addSelfReportedSkill,
  removeSelfReportedSkill,
  searchSkills,
  skillName,
  updateSelfReportedSkill,
  type SkillLocale,
} from "./repositories/skills";
export { anonymizeIdentity, syncIdentity, type VerifiedIdentity } from "./repositories/identity";
export {
  recordVerifiedSkillScore,
  recordVerifiedSkillScoreInTransaction,
  type VerifiedSkillScoreInput,
} from "./repositories/verified-skill-scores";
export { seedSkillTaxonomy } from "./seed/skill-taxonomy";

export function createPrismaClient(connectionString: string): PrismaClient {
  // pg waits indefinitely by default, which would hang requests on an unreachable database.
  // 15 seconds covers a Neon compute waking from suspend over a slow network; 5 was too tight.
  const adapter = new PrismaPg({ connectionString, connectionTimeoutMillis: 15_000 });
  return new PrismaClient({ adapter });
}

// Kept on globalThis so hot reloads in development do not open a new pool each time.
const store = globalThis as { skillproveDb?: PrismaClient };

/** The process-wide client. Application code uses this; tests create their own. */
export function getSharedPrismaClient(connectionString: string): PrismaClient {
  store.skillproveDb ??= createPrismaClient(connectionString);
  return store.skillproveDb;
}

/** Resolves when the database answers a query. Rejects otherwise. */
export async function checkDatabaseConnection(client: PrismaClient): Promise<void> {
  await client.$queryRaw`SELECT 1`;
}

export { AssessmentDataError, type AssessmentDataErrorReason } from "./repositories/assessment-errors";
export * from "./repositories/assessments";
export * from "./repositories/ai-jobs";
export { AttemptDataError, type AttemptDataErrorReason } from "./repositories/attempt-errors";
export { attemptDeadline, getAttemptResult, getCandidateAttempt, listTakeableAssessments, startAttempt, submitAttempt } from "./repositories/attempts";
export { scoreAttempt, type ScoreAttemptResult } from "./repositories/attempt-scoring";
export {
  closeJobPost,
  countFollowers,
  createJobPost,
  followCompany,
  getCompanyJobPost,
  getCompanyJobForFit,
  getOpenJobPost,
  isFollowing,
  JobDataError,
  listCompanyJobPosts,
  listOpenJobPosts,
  listSavedJobs,
  publishJobPost,
  saveJob,
  unfollowCompany,
  unsaveJob,
  updateJobPost,
  type JobDataErrorReason,
  type JobPostData,
  type JobPostRecord,
  type JobSkillData,
} from "./repositories/job-posts";
export {
  getJobForCandidate,
  JOB_FEED_RANKED_MAX,
  listJobFeed,
  loadFitCandidate,
  takeableAssessmentsForSkills,
  toFitJob,
  withFit,
  type FeedEntry,
  type TakeableLink,
} from "./repositories/job-feed";
export {
  countApplicantsByJob,
  createJobApplication,
  JobApplicationError,
  listJobApplications,
  listMyJobApplications,
  loadSharingSettings,
  openJobApplication,
  setJobApplicationStatus,
  withdrawJobApplication,
  type ConsentRecord,
  type FitSnapshot,
  type JobApplicationErrorReason,
  type JobApplicationRecord,
} from "./repositories/job-applications";
export { listNotifications, listUnreadApplicationUpdates, markAllNotificationsRead, markNotificationRead, type NotificationRecord } from "./repositories/notifications";
export {
  createPassportShareLink,
  hitRateLimit,
  listPassportShareLinks,
  openSharedPassport,
  PassportLinkError,
  peekRateLimit,
  revokePassportShareLink,
  type PassportLinkRecord,
} from "./repositories/passport-share";
export {
  acceptAssessmentInvitation,
  auditInvitationResultRead,
  cancelAssessmentInvitation,
  createAssessmentInvitation,
  declineAssessmentInvitation,
  expireInvitations,
  getCandidateInvitation,
  getCompanyInvitation,
  INVITATION_DEADLINE_DEFAULT_DAYS,
  INVITATION_DEADLINE_MAX_DAYS,
  INVITATION_DEADLINE_MIN_DAYS,
  InvitationError,
  listCandidateInvitations,
  listCompanyInvitations,
  loadInvitationDetails,
  startInvitedAttempt,
  type FrozenSkillResult,
  type InvitationScope,
  type InvitationErrorReason,
  type AssessmentInvitationRecord,
} from "./repositories/assessment-invitations";
export {
  discoverableCandidateUserId,
  discoverCandidates,
  requireDiscoveryAccess,
  DISCOVERY_RANKED_MAX,
  DiscoveryError,
  getDiscoveredCandidate,
  listSavedDiscoveredCandidates,
  saveDiscoveredCandidate,
  unsaveDiscoveredCandidate,
  type DiscoveredCandidate,
  type DiscoveryFilters,
} from "./repositories/candidate-discovery";
export { buildInvitationConsent, fingerprintInvitationConsent, invitationRetakeNotice, type InvitationConditions, type InvitationConsentInput } from "./invitation-consent";
