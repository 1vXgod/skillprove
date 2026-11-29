import { calculateFit, type FitCandidate, type FitJob, type FitResult } from "@skillprove/shared";
import type { PrismaClient } from "../generated/prisma/client";
import { takeableVersion } from "./attempts";
import { getOpenJobPost, listOpenJobPosts, type JobPostRecord } from "./job-posts";

/**
 * The candidate side of jobs (Milestone 9): a feed ranked by live `fit-v1`, and a job with its
 * fit explained. Fit uses only the candidate's skills (verified scores and self-reported levels)
 * and logistics (city and country, preferred work modes and employment types). Nothing else from
 * the profile is read, so name, photo, headline, biography, education, languages, experience,
 * contact details and salary expectations can never affect it.
 */

/** How many of the newest OPEN jobs the feed ranks. Enough for the first market; revisit with search (M12). */
export const JOB_FEED_RANKED_MAX = 500;

/** The fit inputs for one candidate, read in three small queries. Exported for tests. */
export async function loadFitCandidate(db: PrismaClient, userId: string): Promise<FitCandidate> {
  const [profile, claimed, verified] = await Promise.all([
    db.candidateProfile.findUnique({
      where: { userId },
      select: { city: true, countryCode: true, availability: { select: { workModes: true, employmentTypes: true } } },
    }),
    db.userSkill.findMany({ where: { userId }, select: { skillId: true, selfReportedLevel: true } }),
    db.verifiedSkillScore.findMany({ where: { userId }, select: { skillId: true, score: true, confidence: true } }),
  ]);
  const skills = new Map<string, FitCandidate["skills"][number]>();
  for (const c of claimed) skills.set(c.skillId, { skillId: c.skillId, verified: null, selfReportedLevel: c.selfReportedLevel });
  for (const v of verified) {
    skills.set(v.skillId, { skillId: v.skillId, verified: { score: Number(v.score), confidence: Number(v.confidence) }, selfReportedLevel: skills.get(v.skillId)?.selfReportedLevel ?? null });
  }
  return {
    city: profile?.city ?? null,
    countryCode: profile?.countryCode ?? null,
    workModes: profile?.availability?.workModes ?? [],
    employmentTypes: profile?.availability?.employmentTypes ?? [],
    skills: [...skills.values()],
  };
}

export const toFitJob = (job: JobPostRecord): FitJob => ({
  workMode: job.workMode,
  city: job.city,
  countryCode: job.countryCode,
  employmentType: job.employmentType,
  skills: job.skills.map((s) => ({ skillId: s.skillId, isRequired: s.isRequired, minimumLevel: s.minimumLevel })),
});

export interface FeedEntry {
  job: JobPostRecord;
  fit: FitResult;
}

/**
 * OPEN jobs ranked by the candidate's live fit, highest first (newest first on a tie). The cursor
 * is the position in that ranking; the ranking is recomputed per request, so it follows the
 * candidate's latest skills.
 */
export async function listJobFeed(db: PrismaClient, userId: string, options: { offset: number; limit: number }) {
  const [candidate, { items: jobs }] = await Promise.all([loadFitCandidate(db, userId), listOpenJobPosts(db, { limit: JOB_FEED_RANKED_MAX })]);
  const ranked = jobs
    .map((job): FeedEntry => ({ job, fit: calculateFit(toFitJob(job), candidate) }))
    .sort((a, b) => b.fit.fit - a.fit.fit || (b.job.publishedAt?.getTime() ?? 0) - (a.job.publishedAt?.getTime() ?? 0) || a.job.id.localeCompare(b.job.id));
  const items = ranked.slice(options.offset, options.offset + options.limit);
  return { items, nextOffset: options.offset + options.limit < ranked.length ? options.offset + options.limit : null };
}

/** The candidate's saved jobs that are still open, each with its live fit. */
export async function withFit(db: PrismaClient, userId: string, jobs: JobPostRecord[]): Promise<FeedEntry[]> {
  const candidate = await loadFitCandidate(db, userId);
  return jobs.map((job) => ({ job, fit: calculateFit(toFitJob(job), candidate) }));
}

export interface TakeableLink {
  assessmentId: string;
  title: string;
}

/**
 * For each skill, an assessment the candidate can take now that verifies it: published, public,
 * fully objective, with attempts left (or one in progress). The newest one wins.
 */
export async function takeableAssessmentsForSkills(db: PrismaClient, userId: string, skillIds: string[]): Promise<Map<string, TakeableLink>> {
  const links = new Map<string, TakeableLink>();
  if (skillIds.length === 0) return links;
  const versions = await db.assessmentVersion.findMany({
    where: { ...takeableVersion, skills: { some: { skillId: { in: skillIds } } } },
    orderBy: [{ publishedAt: "desc" }, { id: "asc" }],
    select: {
      assessmentId: true,
      title: true,
      maxAttempts: true,
      skills: { where: { skillId: { in: skillIds } }, select: { skillId: true } },
      attempts: { where: { candidateUserId: userId }, select: { status: true } },
    },
  });
  for (const v of versions) {
    const open = v.attempts.some((a) => a.status === "IN_PROGRESS");
    if (!open && v.attempts.length >= v.maxAttempts) continue;
    for (const { skillId } of v.skills) if (!links.has(skillId)) links.set(skillId, { assessmentId: v.assessmentId, title: v.title });
  }
  return links;
}

/** One OPEN job for a candidate: its live fit, assessment links for what would raise it, and saved/following flags. */
export async function getJobForCandidate(db: PrismaClient, userId: string, jobId: string) {
  const job = await getOpenJobPost(db, jobId);
  if (!job) return null;
  const candidate = await loadFitCandidate(db, userId);
  const fit = calculateFit(toFitJob(job), candidate);
  const [links, saved, following] = await Promise.all([
    takeableAssessmentsForSkills(db, userId, fit.raise.map((r) => r.skillId)),
    db.savedJob.count({ where: { userId, jobPostId: job.id } }),
    db.companyFollow.count({ where: { userId, companyId: job.companyId } }),
  ]);
  return { job, fit, links, isSaved: saved > 0, isFollowing: following > 0 };
}
