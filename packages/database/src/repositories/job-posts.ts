import { JOB_LIMITS, jobHasLocation } from "@skillprove/shared";
import type { Prisma, PrismaClient } from "../generated/prisma/client";
import type { CompanyRole, DifficultyLevel, EmploymentType, JobPostStatus, PayPeriod, WorkMode } from "../generated/prisma/enums";
import { isUniqueViolation } from "./candidate-errors";

/**
 * Job posts (Milestone 9). Owners, admins and recruiters create and edit; only owners and admins
 * publish and close. Publishing needs a VERIFIED company, at least one required skill and remote
 * or a city. A job pauses while its company is not verified and reopens when it is again (a
 * database trigger does this, whoever changes the status). CLOSED is final. The same rules are in
 * migration `20261201100000_job_posts`; this module checks them first with clearer errors.
 * Candidates only ever see OPEN jobs.
 */

export type JobDataErrorReason =
  | "not_found"
  | "forbidden"
  | "stale"
  | "unverified"
  | "required_skill"
  | "location"
  | "closed"
  | "transition"
  | "invalid_reference"
  | "limit";

export class JobDataError extends Error {
  constructor(
    readonly reason: JobDataErrorReason,
    readonly field?: string,
  ) {
    super(reason);
    this.name = "JobDataError";
  }
}

/** Mirrors COMPANY_ROLE_SETS.authorJobs and publishJobs in @skillprove/permissions. */
const AUTHOR_ROLES: readonly CompanyRole[] = ["OWNER", "ADMIN", "RECRUITER"];
const PUBLISH_ROLES: readonly CompanyRole[] = ["OWNER", "ADMIN"];

export interface JobSkillData {
  skillId: string;
  isRequired: boolean;
  minimumLevel: DifficultyLevel;
}

export interface JobPostData {
  title: string;
  description: string;
  workMode: WorkMode;
  city: string | null;
  countryCode: string | null;
  employmentType: EmploymentType;
  language: "sq" | "en";
  salaryMin: number | null;
  salaryMax: number | null;
  salaryCurrency: string | null;
  salaryPeriod: PayPeriod | null;
  skills: JobSkillData[];
}

const jobInclude = {
  skills: {
    select: { skillId: true, isRequired: true, minimumLevel: true, skill: { select: { slug: true, translations: { select: { locale: true, name: true } } } } },
    orderBy: [{ isRequired: "desc" }, { skillId: "asc" }],
  },
  company: { select: { id: true, name: true, slug: true } },
} satisfies Prisma.JobPostInclude;
export type JobPostRecord = Prisma.JobPostGetPayload<{ include: typeof jobInclude }>;

const hasLocation = jobHasLocation;

/** Turns the database rules' errors into JobDataError, for races the checks above did not catch. */
function fromDatabase(error: unknown): unknown {
  const text = error instanceof Error ? error.message : "";
  if (text.includes("job_post_unverified")) return new JobDataError("unverified");
  if (text.includes("job_post_required_skill")) return new JobDataError("required_skill", "skills");
  if (text.includes("job_post_closed")) return new JobDataError("closed");
  if (text.includes("job_post_transition")) return new JobDataError("transition");
  if (text.includes("job_posts_location")) return new JobDataError("location", "city");
  return error;
}

async function inTransaction<T>(db: PrismaClient, work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  try {
    return await db.$transaction(work);
  } catch (error) {
    throw fromDatabase(error);
  }
}

async function requireRole(tx: Prisma.TransactionClient, userId: string, companyId: string, allowed: readonly CompanyRole[]) {
  const member = await tx.companyMember.findUnique({ where: { companyId_userId: { companyId, userId } }, select: { role: true, status: true } });
  if (!member || member.status !== "ACTIVE" || !allowed.includes(member.role)) throw new JobDataError("forbidden");
}

async function loadCompanyJob(tx: Prisma.TransactionClient, jobId: string) {
  const job = await tx.jobPost.findFirst({ where: { id: jobId, company: { deletedAt: null } }, select: { id: true, companyId: true, status: true, updatedAt: true, workMode: true, city: true, countryCode: true } });
  if (!job) throw new JobDataError("not_found");
  return job;
}

function audit(tx: Prisma.TransactionClient, userId: string, companyId: string, action: string, jobId: string, metadata: Prisma.InputJsonObject = {}) {
  // IDs and enum values only.
  return tx.auditLog.create({ data: { action, actorType: "USER", actorId: userId, companyId, targetType: "job_post", targetId: jobId, metadata } });
}

async function checkSkills(tx: Prisma.TransactionClient, skills: JobSkillData[]) {
  if (skills.length > JOB_LIMITS.skillsMax) throw new JobDataError("limit", "skills");
  if (new Set(skills.map((s) => s.skillId)).size !== skills.length) throw new JobDataError("invalid_reference", "skills");
  const found = await tx.skill.count({ where: { id: { in: skills.map((s) => s.skillId) }, isActive: true } });
  if (found !== skills.length) throw new JobDataError("invalid_reference", "skills");
}

/**
 * Replaces the job's skills. Required skills are written first and removed skills last, so an OPEN
 * job never has a moment without a required skill (the database checks after each statement).
 */
async function replaceSkills(tx: Prisma.TransactionClient, jobPostId: string, skills: JobSkillData[]) {
  const ordered = [...skills].sort((a, b) => Number(b.isRequired) - Number(a.isRequired));
  for (const { skillId, isRequired, minimumLevel } of ordered) {
    await tx.jobPostSkill.upsert({
      where: { jobPostId_skillId: { jobPostId, skillId } },
      create: { jobPostId, skillId, isRequired, minimumLevel },
      update: { isRequired, minimumLevel },
    });
  }
  await tx.jobPostSkill.deleteMany({ where: { jobPostId, skillId: { notIn: skills.map((s) => s.skillId) } } });
}

const columns = ({ skills: _skills, ...data }: JobPostData) => ({ ...data, city: data.city?.trim() || null });

/** A new DRAFT (owners, admins, recruiters). Drafts may be incomplete apart from the required fields. */
export async function createJobPost(db: PrismaClient, userId: string, companyId: string, data: JobPostData): Promise<JobPostRecord> {
  return inTransaction(db, async (tx) => {
    await requireRole(tx, userId, companyId, AUTHOR_ROLES);
    await checkSkills(tx, data.skills);
    const job = await tx.jobPost.create({ data: { ...columns(data), companyId, createdById: userId } });
    await replaceSkills(tx, job.id, data.skills);
    await audit(tx, userId, companyId, "job_post.created", job.id);
    return tx.jobPost.findUniqueOrThrow({ where: { id: job.id }, include: jobInclude });
  });
}

/**
 * Edits a DRAFT, OPEN or PAUSED job (owners, admins, recruiters), with `expectedUpdatedAt` so two
 * editors do not overwrite each other. A published job must keep a required skill and a location.
 */
export async function updateJobPost(db: PrismaClient, userId: string, jobId: string, data: JobPostData, expectedUpdatedAt: Date): Promise<JobPostRecord> {
  return inTransaction(db, async (tx) => {
    const job = await loadCompanyJob(tx, jobId);
    await requireRole(tx, userId, job.companyId, AUTHOR_ROLES);
    if (job.status === "CLOSED") throw new JobDataError("closed");
    if (job.updatedAt.getTime() !== expectedUpdatedAt.getTime()) throw new JobDataError("stale");
    await checkSkills(tx, data.skills);
    if (job.status !== "DRAFT") {
      if (!data.skills.some((s) => s.isRequired)) throw new JobDataError("required_skill", "skills");
      if (!hasLocation(data)) throw new JobDataError("location", "city");
    }
    const { count } = await tx.jobPost.updateMany({ where: { id: jobId, updatedAt: expectedUpdatedAt }, data: columns(data) });
    if (count === 0) throw new JobDataError("stale");
    await replaceSkills(tx, jobId, data.skills);
    await audit(tx, userId, job.companyId, "job_post.updated", jobId);
    return tx.jobPost.findUniqueOrThrow({ where: { id: jobId }, include: jobInclude });
  });
}

/** DRAFT -> OPEN (owners and admins). Needs a VERIFIED company, a required skill and a location. */
export async function publishJobPost(db: PrismaClient, userId: string, jobId: string, now = new Date()): Promise<JobPostRecord> {
  return inTransaction(db, async (tx) => {
    const job = await loadCompanyJob(tx, jobId);
    await requireRole(tx, userId, job.companyId, PUBLISH_ROLES);
    if (job.status === "CLOSED") throw new JobDataError("closed");
    if (job.status !== "DRAFT") throw new JobDataError("transition");
    const company = await tx.company.findUniqueOrThrow({ where: { id: job.companyId }, select: { verificationStatus: true } });
    if (company.verificationStatus !== "VERIFIED") throw new JobDataError("unverified");
    if ((await tx.jobPostSkill.count({ where: { jobPostId: jobId, isRequired: true } })) === 0) throw new JobDataError("required_skill", "skills");
    if (!hasLocation(job)) throw new JobDataError("location", "city");
    await tx.jobPost.update({ where: { id: jobId }, data: { status: "OPEN", publishedAt: now } });
    await audit(tx, userId, job.companyId, "job_post.published", jobId);
    return tx.jobPost.findUniqueOrThrow({ where: { id: jobId }, include: jobInclude });
  });
}

/** Any job not already closed -> CLOSED (owners and admins). Final: it cannot reopen. */
export async function closeJobPost(db: PrismaClient, userId: string, jobId: string, now = new Date()): Promise<JobPostRecord> {
  return inTransaction(db, async (tx) => {
    const job = await loadCompanyJob(tx, jobId);
    await requireRole(tx, userId, job.companyId, PUBLISH_ROLES);
    if (job.status === "CLOSED") throw new JobDataError("closed");
    await tx.jobPost.update({ where: { id: jobId }, data: { status: "CLOSED", closedAt: now } });
    await audit(tx, userId, job.companyId, "job_post.closed", jobId, { from: job.status });
    return tx.jobPost.findUniqueOrThrow({ where: { id: jobId }, include: jobInclude });
  });
}

/** Every job of a company, newest first, for its members. */
export function listCompanyJobPosts(db: PrismaClient, companyId: string, status?: JobPostStatus): Promise<JobPostRecord[]> {
  return db.jobPost.findMany({ where: { companyId, ...(status ? { status } : {}) }, include: jobInclude, orderBy: { createdAt: "desc" } });
}

export function getCompanyJobPost(db: PrismaClient, companyId: string, jobId: string): Promise<JobPostRecord | null> {
  return db.jobPost.findFirst({ where: { id: jobId, companyId }, include: jobInclude });
}

// ---------------------------------------------------------------------------
// Candidates: OPEN jobs only. Paused, draft and closed jobs are never shown.
// ---------------------------------------------------------------------------

const visible = { status: "OPEN", company: { deletedAt: null, verificationStatus: "VERIFIED" } } satisfies Prisma.JobPostWhereInput;

/** OPEN jobs, newest first. Ranking by fit comes with `fit-v1` (slice 2). */
export async function listOpenJobPosts(db: PrismaClient, options: { cursor?: string; limit: number }) {
  const rows = await db.jobPost.findMany({
    where: visible,
    include: jobInclude,
    orderBy: [{ publishedAt: "desc" }, { id: "desc" }],
    take: options.limit + 1,
    ...(options.cursor ? { cursor: { id: options.cursor }, skip: 1 } : {}),
  });
  const page = rows.slice(0, options.limit);
  return { items: page, nextCursor: rows.length > options.limit ? (page[page.length - 1]?.id ?? null) : null };
}

export function getOpenJobPost(db: PrismaClient, jobId: string): Promise<JobPostRecord | null> {
  return db.jobPost.findFirst({ where: { id: jobId, ...visible }, include: jobInclude });
}

/** Saves an OPEN job for later. Saving twice is harmless. */
export async function saveJob(db: PrismaClient, userId: string, jobId: string): Promise<void> {
  if (!(await getOpenJobPost(db, jobId))) throw new JobDataError("not_found");
  if ((await db.savedJob.count({ where: { userId } })) >= JOB_LIMITS.savedMax) throw new JobDataError("limit", "saved");
  try {
    await db.savedJob.create({ data: { userId, jobPostId: jobId } });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
  }
}

export async function unsaveJob(db: PrismaClient, userId: string, jobId: string): Promise<void> {
  await db.savedJob.deleteMany({ where: { userId, jobPostId: jobId } });
}

/** The candidate's saved jobs that are still OPEN, newest saved first. */
export async function listSavedJobs(db: PrismaClient, userId: string): Promise<JobPostRecord[]> {
  const rows = await db.savedJob.findMany({ where: { userId, jobPost: visible }, include: { jobPost: { include: jobInclude } }, orderBy: { createdAt: "desc" } });
  return rows.map((row) => row.jobPost);
}

/** Follows a company (any company that is not deleted). Following twice is harmless. */
export async function followCompany(db: PrismaClient, userId: string, companyId: string): Promise<void> {
  if (!(await db.company.findFirst({ where: { id: companyId, deletedAt: null }, select: { id: true } }))) throw new JobDataError("not_found");
  try {
    await db.companyFollow.create({ data: { userId, companyId } });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
  }
}

export async function unfollowCompany(db: PrismaClient, userId: string, companyId: string): Promise<void> {
  await db.companyFollow.deleteMany({ where: { userId, companyId } });
}

/** All a company ever learns about its followers: how many there are. */
export function countFollowers(db: PrismaClient, companyId: string): Promise<number> {
  return db.companyFollow.count({ where: { companyId } });
}

export async function isFollowing(db: PrismaClient, userId: string, companyId: string): Promise<boolean> {
  return (await db.companyFollow.count({ where: { userId, companyId } })) > 0;
}

/** One of the company's own jobs that is not closed, with what fit needs; null otherwise. */
export function getCompanyJobForFit(db: PrismaClient, companyId: string, jobId: string): Promise<JobPostRecord | null> {
  return db.jobPost.findFirst({ where: { id: jobId, companyId, status: { not: "CLOSED" } }, include: jobInclude });
}
