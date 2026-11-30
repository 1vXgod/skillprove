import type { SharingSettings } from "@skillprove/shared";
import type { Prisma, PrismaClient } from "../generated/prisma/client";
import type { CompanyRole } from "../generated/prisma/enums";
import { isUniqueViolation } from "./candidate-errors";

/**
 * Job applications (Milestone 10, decided 2026-11-30; docs/STATUS.md "Milestone 10 plan").
 *
 * - One application per job and candidate, only for an OPEN job of a VERIFIED company. No second
 *   application after withdrawing or being declined.
 * - Each application stores a fit snapshot (taken from the company's view of the candidate) and a
 *   consent record: when the candidate confirmed and exactly what the preview showed. Applying
 *   shares that with this company, for this application only. Both never change.
 * - Owners, admins and recruiters read applicants and change statuses. The first time one of them
 *   opens an application it becomes VIEWED. DECLINED and WITHDRAWN are final.
 * - Notifications (IDs only): recruiters on each new application; the candidate on shortlisted and
 *   declined, never on viewed.
 *
 * The same rules are in migration `20261203100000_job_applications`; this module checks them first
 * with clearer errors.
 */

export type JobApplicationErrorReason = "not_found" | "forbidden" | "job_closed" | "duplicate" | "final" | "transition" | "candidate";

export class JobApplicationError extends Error {
  constructor(readonly reason: JobApplicationErrorReason) {
    super(reason);
    this.name = "JobApplicationError";
  }
}

/** Mirrors COMPANY_ROLE_SETS.recruit in @skillprove/permissions. */
const RECRUIT_ROLES: readonly CompanyRole[] = ["OWNER", "ADMIN", "RECRUITER"];

export interface FitSnapshot {
  version: string;
  fit: number;
  breakdown: Prisma.InputJsonObject;
}

export interface ConsentRecord {
  consentedAt: Date;
  /** Exactly what the preview listed, as the candidate saw it. */
  shown: Prisma.InputJsonObject;
}

const applicationSelect = {
  id: true,
  jobPostId: true,
  companyId: true,
  candidateUserId: true,
  status: true,
  fitVersion: true,
  fit: true,
  fitBreakdown: true,
  consentedAt: true,
  consentShown: true,
  viewedAt: true,
  shortlistedAt: true,
  declinedAt: true,
  withdrawnAt: true,
  createdAt: true,
  updatedAt: true,
  jobPost: { select: { title: true, status: true, company: { select: { id: true, name: true, slug: true } } } },
} satisfies Prisma.JobApplicationSelect;
export type JobApplicationRecord = Prisma.JobApplicationGetPayload<{ select: typeof applicationSelect }>;

/** Turns the database rules' errors into JobApplicationError, for races the checks did not catch. */
function fromDatabase(error: unknown): unknown {
  if (isUniqueViolation(error)) return new JobApplicationError("duplicate");
  const text = error instanceof Error ? error.message : "";
  if (text.includes("job_application_job_closed")) return new JobApplicationError("job_closed");
  if (text.includes("job_application_final")) return new JobApplicationError("final");
  if (text.includes("job_application_transition")) return new JobApplicationError("transition");
  if (text.includes("job_application_candidate")) return new JobApplicationError("candidate");
  return error;
}

async function inTransaction<T>(db: PrismaClient, work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  try {
    return await db.$transaction(work);
  } catch (error) {
    throw fromDatabase(error);
  }
}

async function requireRecruiter(tx: Prisma.TransactionClient, userId: string, companyId: string) {
  const member = await tx.companyMember.findUnique({ where: { companyId_userId: { companyId, userId } }, select: { role: true, status: true } });
  if (!member || member.status !== "ACTIVE" || !RECRUIT_ROLES.includes(member.role)) throw new JobApplicationError("forbidden");
}

function audit(tx: Prisma.TransactionClient, actorId: string, companyId: string, action: string, applicationId: string, metadata: Prisma.InputJsonObject = {}) {
  // IDs and enum values only.
  return tx.auditLog.create({ data: { action, actorType: "USER", actorId, companyId, targetType: "job_application", targetId: applicationId, metadata } });
}

const isFinal = (status: string) => status === "DECLINED" || status === "WITHDRAWN";

/** Candidate: apply to an open job, storing the fit snapshot and the consent record. */
export async function createJobApplication(db: PrismaClient, candidateUserId: string, jobPostId: string, input: { fit: FitSnapshot; consent: ConsentRecord }): Promise<JobApplicationRecord> {
  return inTransaction(db, async (tx) => {
    const job = await tx.jobPost.findFirst({
      where: { id: jobPostId, status: "OPEN", company: { verificationStatus: "VERIFIED", deletedAt: null } },
      select: { id: true, companyId: true },
    });
    if (!job) throw new JobApplicationError("job_closed");
    if (await tx.jobApplication.findUnique({ where: { jobPostId_candidateUserId: { jobPostId, candidateUserId } }, select: { id: true } })) {
      throw new JobApplicationError("duplicate");
    }
    const created = await tx.jobApplication.create({
      data: {
        jobPostId,
        companyId: job.companyId,
        candidateUserId,
        fitVersion: input.fit.version,
        fit: input.fit.fit,
        fitBreakdown: input.fit.breakdown,
        consentedAt: input.consent.consentedAt,
        consentShown: input.consent.shown,
      },
      select: applicationSelect,
    });
    await audit(tx, candidateUserId, job.companyId, "job_application.submitted", created.id, { jobPostId });
    const recruiters = await tx.companyMember.findMany({
      where: { companyId: job.companyId, status: "ACTIVE", role: { in: [...RECRUIT_ROLES] }, userId: { not: candidateUserId } },
      select: { userId: true },
    });
    if (recruiters.length > 0) {
      await tx.notification.createMany({
        data: recruiters.map(({ userId }) => ({
          userId,
          type: "APPLICATION_UPDATE" as const,
          template: "notifications.applicationReceived",
          payload: { companyId: job.companyId, jobPostId, applicationId: created.id },
        })),
      });
    }
    return created;
  });
}

/** Candidate: withdraw their own application. Final. */
export async function withdrawJobApplication(db: PrismaClient, candidateUserId: string, applicationId: string): Promise<JobApplicationRecord> {
  return inTransaction(db, async (tx) => {
    const application = await tx.jobApplication.findFirst({ where: { id: applicationId, candidateUserId }, select: { id: true, status: true, companyId: true } });
    if (!application) throw new JobApplicationError("not_found");
    if (isFinal(application.status)) throw new JobApplicationError("final");
    const updated = await tx.jobApplication.update({ where: { id: applicationId }, data: { status: "WITHDRAWN", withdrawnAt: new Date() }, select: applicationSelect });
    await audit(tx, candidateUserId, application.companyId, "job_application.withdrawn", applicationId, { from: application.status });
    return updated;
  });
}

/** Candidate: their own applications, newest first, whatever the job's status now. */
export function listMyJobApplications(db: PrismaClient, candidateUserId: string): Promise<JobApplicationRecord[]> {
  return db.jobApplication.findMany({ where: { candidateUserId }, select: applicationSelect, orderBy: { createdAt: "desc" } });
}

/** Company (owners, admins, recruiters): a job's applications, newest first. */
export async function listJobApplications(db: PrismaClient, actorUserId: string, companyId: string, jobPostId: string): Promise<JobApplicationRecord[]> {
  return inTransaction(db, async (tx) => {
    await requireRecruiter(tx, actorUserId, companyId);
    return tx.jobApplication.findMany({ where: { companyId, jobPostId }, select: applicationSelect, orderBy: { createdAt: "desc" } });
  });
}

/**
 * Company (owners, admins, recruiters): one application. The first time it is opened, a SUBMITTED
 * application becomes VIEWED (audited; the candidate is not notified).
 */
export async function openJobApplication(db: PrismaClient, actorUserId: string, companyId: string, applicationId: string): Promise<JobApplicationRecord> {
  return inTransaction(db, async (tx) => {
    await requireRecruiter(tx, actorUserId, companyId);
    const application = await tx.jobApplication.findFirst({ where: { id: applicationId, companyId }, select: applicationSelect });
    if (!application) throw new JobApplicationError("not_found");
    if (application.status !== "SUBMITTED") return application;
    const viewed = await tx.jobApplication.update({ where: { id: applicationId }, data: { status: "VIEWED", viewedAt: new Date() }, select: applicationSelect });
    await audit(tx, actorUserId, companyId, "job_application.viewed", applicationId);
    return viewed;
  });
}

/** Company (owners, admins, recruiters): shortlist or decline. Declined is final; the candidate is notified. */
export async function setJobApplicationStatus(
  db: PrismaClient,
  actorUserId: string,
  companyId: string,
  applicationId: string,
  status: "SHORTLISTED" | "DECLINED",
): Promise<JobApplicationRecord> {
  return inTransaction(db, async (tx) => {
    await requireRecruiter(tx, actorUserId, companyId);
    const application = await tx.jobApplication.findFirst({ where: { id: applicationId, companyId }, select: { id: true, status: true, candidateUserId: true, jobPostId: true } });
    if (!application) throw new JobApplicationError("not_found");
    if (isFinal(application.status)) throw new JobApplicationError("final");
    if (application.status === status) throw new JobApplicationError("transition");
    const now = new Date();
    const updated = await tx.jobApplication.update({
      where: { id: applicationId },
      data: status === "SHORTLISTED" ? { status, shortlistedAt: now } : { status, declinedAt: now },
      select: applicationSelect,
    });
    await audit(tx, actorUserId, companyId, status === "SHORTLISTED" ? "job_application.shortlisted" : "job_application.declined", applicationId, { from: application.status });
    await tx.notification.create({
      data: {
        userId: application.candidateUserId,
        type: "APPLICATION_UPDATE",
        template: status === "SHORTLISTED" ? "notifications.applicationShortlisted" : "notifications.applicationDeclined",
        payload: { jobPostId: application.jobPostId, applicationId },
      },
    });
    return updated;
  });
}

/**
 * Each applicant's current section settings (and portfolio items still visible), so the company
 * sees the consent record minus whatever was hidden since. No profile means nothing is shown.
 */
export async function loadSharingSettings(db: PrismaClient, userIds: readonly string[]): Promise<Map<string, SharingSettings>> {
  const profiles = await db.candidateProfile.findMany({
    where: { userId: { in: [...userIds] } },
    select: { userId: true, privacySettings: true, portfolioItems: { where: { isVisible: true }, select: { id: true } } },
  });
  const settings = new Map<string, SharingSettings>();
  for (const userId of userIds) settings.set(userId, NOTHING_SHOWN);
  for (const p of profiles) {
    const s = p.privacySettings;
    if (!s) continue;
    settings.set(p.userId, {
      showLocation: s.showLocation,
      showContactEmail: s.showContactEmail,
      showPhoneNumber: s.showPhoneNumber,
      showExperience: s.showExperience,
      showEducation: s.showEducation,
      showVerifiedSkills: s.showVerifiedSkills,
      visiblePortfolioIds: p.portfolioItems.map((item) => item.id),
    });
  }
  return settings;
}

const NOTHING_SHOWN: SharingSettings = {
  showLocation: false,
  showContactEmail: false,
  showPhoneNumber: false,
  showExperience: false,
  showEducation: false,
  showVerifiedSkills: false,
  visiblePortfolioIds: [],
};

/** Per job: applications that are not withdrawn (`total`) and those not yet opened (`new`). */
export async function countApplicantsByJob(db: PrismaClient, companyId: string, jobIds: readonly string[]): Promise<Map<string, { total: number; new: number }>> {
  const rows = await db.jobApplication.groupBy({
    by: ["jobPostId", "status"],
    where: { companyId, jobPostId: { in: [...jobIds] }, status: { not: "WITHDRAWN" } },
    _count: { _all: true },
  });
  const counts = new Map(jobIds.map((id) => [id, { total: 0, new: 0 }]));
  for (const row of rows) {
    const entry = counts.get(row.jobPostId);
    if (!entry) continue;
    entry.total += row._count._all;
    if (row.status === "SUBMITTED") entry.new += row._count._all;
  }
  return counts;
}
