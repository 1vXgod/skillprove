import type { PrismaClient } from "../generated/prisma/client";
import { getCompany } from "./companies";
import { listPendingInvitations } from "./company-invitations";
import { listCompanyMembers } from "./company-members";
import { getVerificationStatus } from "./company-verification";
import { getCompanyJobPost, listCompanyJobPosts } from "./job-posts";
import type { JobPostStatus } from "../generated/prisma/enums";

/**
 * The tenant boundary for company-facing reads. Every query is filtered by the company fixed
 * at creation, and looking up another company's record returns null. Company-facing API code
 * must use this rather than querying these tables directly.
 */
export function companyScope(client: PrismaClient, companyId: string) {
  const ownAssessment = { ownerCompanyId: companyId, deletedAt: null };
  const ownAttempt = { assessmentVersion: { assessment: ownAssessment } };

  return {
    companyId,

    /** The company itself; null once deleted. */
    getCompany: () => getCompany(client, companyId),

    listMembers: () => client.companyMember.findMany({ where: { companyId } }),

    /** The team as the members page shows it: active and suspended members with their email. */
    listTeam: () => listCompanyMembers(client, companyId),

    listInvitations: () => client.companyInvitation.findMany({ where: { companyId } }),

    /** Verification status and the latest decision, without the contact email. */
    getVerificationStatus: () => getVerificationStatus(client, companyId),

    /** Pending, unexpired invitations, without tokens. */
    listPendingInvitations: () => listPendingInvitations(client, companyId),

    /** The company's job posts, drafts and paused ones included, newest first. */
    listJobPosts: (status?: JobPostStatus) => listCompanyJobPosts(client, companyId, status),

    /** One of the company's job posts; null for another company's. */
    getJobPost: (id: string) => getCompanyJobPost(client, companyId, id),

    listAssessments: () => client.assessment.findMany({ where: ownAssessment }),

    getAssessment: (id: string) => client.assessment.findFirst({ where: { id, ...ownAssessment } }),

    listAttempts: () => client.assessmentAttempt.findMany({ where: ownAttempt }),

    getAttempt: (id: string) =>
      client.assessmentAttempt.findFirst({ where: { id, ...ownAttempt } }),

    getSubmission: (id: string) =>
      client.assessmentSubmission.findFirst({ where: { id, attempt: ownAttempt } }),

    getEvaluation: (id: string) =>
      client.evaluation.findFirst({
        where: { id, attempt: ownAttempt },
        include: { criterionScores: true, evidence: true, reviews: true },
      }),

    listAuditLogs: () => client.auditLog.findMany({ where: { companyId } }),
  };
}

export type CompanyScope = ReturnType<typeof companyScope>;
