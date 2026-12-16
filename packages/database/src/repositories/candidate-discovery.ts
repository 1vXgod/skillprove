import { companyViewFit, type CompanyViewOfCandidate, type FitResult } from "@skillprove/shared";
import type { Prisma, PrismaClient } from "../generated/prisma/client";
import type { AvailabilityStatus, EmploymentType, WorkMode } from "../generated/prisma/enums";
import { getCandidateView, type CandidateViewRecord } from "./candidate-view";
import { toFitJob } from "./job-feed";
import { getCompanyJobForFit, type JobPostRecord } from "./job-posts";
import type { SkillLocale } from "./skills";

/**
 * Candidate discovery (Milestone 12, decided 2026-12-01). Only candidates who switched on
 * "discoverable" and whose visibility reaches verified companies, seen only by verified companies.
 * Everything a company sees, filters on or is ranked by comes from what `getCandidateView` shows a
 * verified company: a hidden location never matches a location filter, and hidden verified skills
 * never count, in filters or in fit. Candidates are never told they were viewed or saved.
 * A company's own members (active or suspended, any role) are never candidates for it: they do not
 * appear in its discovery or saved list, and it cannot save or invite them. A removed member can
 * appear again.
 */

/** How many matching candidates one search ranks. Above this the result says `truncated`. A known limit. */
export const DISCOVERY_RANKED_MAX = 1000;

const RECRUIT_ROLES = ["OWNER", "ADMIN", "RECRUITER"] as const;

export class DiscoveryError extends Error {
  constructor(readonly reason: "forbidden" | "unverified" | "not_found") {
    super(reason);
    this.name = "DiscoveryError";
  }
}

export interface DiscoveryFilters {
  jobId?: string;
  skillIds?: string[];
  verifiedOnly?: boolean;
  city?: string;
  countryCode?: string;
  workModes?: WorkMode[];
  employmentTypes?: EmploymentType[];
  availabilityStatuses?: AvailabilityStatus[];
}

/** Membership statuses that make someone part of a company, so never a candidate for it. */
export const MEMBER_STATUSES_NOT_CANDIDATES = ["ACTIVE", "SUSPENDED"] as const;

/** Profiles this verified company may discover: discoverable, visible to verified companies, and not its own members. */
const discoverableFor = (companyId: string) =>
  ({
    user: {
      status: "ACTIVE",
      companyMemberships: { none: { companyId, status: { in: [...MEMBER_STATUSES_NOT_CANDIDATES] } } },
    },
    privacySettings: { isDiscoverable: true, visibility: { in: ["VERIFIED_COMPANIES", "ALL_COMPANIES", "PUBLIC"] } },
  }) satisfies Prisma.CandidateProfileWhereInput;

/** An active recruiting member of a verified company; anything else is refused. */
export async function requireDiscoveryAccess(db: PrismaClient, actorUserId: string, companyId: string) {
  const member = await db.companyMember.findUnique({
    where: { companyId_userId: { companyId, userId: actorUserId } },
    select: { role: true, status: true, company: { select: { verificationStatus: true, deletedAt: true } } },
  });
  if (!member || member.status !== "ACTIVE" || member.company.deletedAt || !(RECRUIT_ROLES as readonly string[]).includes(member.role)) throw new DiscoveryError("forbidden");
  if (member.company.verificationStatus !== "VERIFIED") throw new DiscoveryError("unverified");
}

/** The company's own job to rank by: any status but CLOSED. */
async function jobFor(db: PrismaClient, companyId: string, jobId: string | undefined): Promise<JobPostRecord | null> {
  if (!jobId) return null;
  const job = await getCompanyJobForFit(db, companyId, jobId);
  if (!job) throw new DiscoveryError("not_found");
  return job;
}

/** The SQL step: only fields a verified company is shown. */
function whereFor(companyId: string, filters: DiscoveryFilters): Prisma.CandidateProfileWhereInput {
  const and: Prisma.CandidateProfileWhereInput[] = [discoverableFor(companyId)];
  const shownVerified = (skillId: string): Prisma.CandidateProfileWhereInput => ({
    privacySettings: { showVerifiedSkills: true },
    user: { verifiedSkillScores: { some: { skillId } } },
  });
  for (const skillId of filters.skillIds ?? []) {
    and.push(filters.verifiedOnly ? shownVerified(skillId) : { OR: [{ user: { skills: { some: { skillId } } } }, shownVerified(skillId)] });
  }
  if (filters.verifiedOnly && !filters.skillIds?.length) {
    and.push({ privacySettings: { showVerifiedSkills: true }, user: { verifiedSkillScores: { some: {} } } });
  }
  if (filters.city || filters.countryCode) {
    and.push({
      privacySettings: { showLocation: true },
      ...(filters.city ? { city: { equals: filters.city.trim(), mode: "insensitive" } } : {}),
      ...(filters.countryCode ? { countryCode: filters.countryCode.toUpperCase() } : {}),
    });
  }
  if (filters.workModes?.length) and.push({ availability: { workModes: { hasSome: filters.workModes } } });
  if (filters.employmentTypes?.length) and.push({ availability: { employmentTypes: { hasSome: filters.employmentTypes } } });
  if (filters.availabilityStatuses?.length) and.push({ availability: { status: { in: filters.availabilityStatuses } } });
  return { AND: and };
}

/**
 * The fit inputs of many candidates in three queries, built exactly as `getCandidateView` shows them
 * to a verified company: self-reported skills and availability always, location and verified skills
 * only when shown. `fitCandidateFromCompanyView` then reads it like any company view.
 */
async function companyViews(db: PrismaClient, rows: { userId: string; city: string | null; countryCode: string; showLocation: boolean; showVerified: boolean; workModes: WorkMode[]; employmentTypes: EmploymentType[] }[]) {
  const userIds = rows.map((r) => r.userId);
  const [claimed, verified] = await Promise.all([
    db.userSkill.findMany({ where: { userId: { in: userIds } }, select: { userId: true, skillId: true, selfReportedLevel: true } }),
    db.verifiedSkillScore.findMany({ where: { userId: { in: rows.filter((r) => r.showVerified).map((r) => r.userId) } }, select: { userId: true, skillId: true, score: true, confidence: true } }),
  ]);
  const views = new Map<string, CompanyViewOfCandidate>();
  for (const r of rows) {
    views.set(r.userId, {
      location: r.showLocation ? { city: r.city, countryCode: r.countryCode } : null,
      availability: { workModes: r.workModes, employmentTypes: r.employmentTypes },
      selfReportedSkills: [],
      verifiedSkills: r.showVerified ? [] : null,
    });
  }
  for (const c of claimed) (views.get(c.userId)!.selfReportedSkills as { skill: { id: string }; level: typeof c.selfReportedLevel }[]).push({ skill: { id: c.skillId }, level: c.selfReportedLevel });
  for (const v of verified) (views.get(v.userId)!.verifiedSkills as { skill: { id: string }; score: number; confidence: number }[]).push({ skill: { id: v.skillId }, score: Number(v.score), confidence: Number(v.confidence) });
  return views;
}

export interface DiscoveredCandidate {
  view: CandidateViewRecord;
  candidateUserId: string;
  saved: boolean;
  savedAt: Date | null;
  fit: FitResult | null;
}

async function savedMap(db: PrismaClient, companyId: string, userIds: string[]) {
  const rows = await db.savedCandidate.findMany({ where: { companyId, candidateUserId: { in: userIds } }, select: { candidateUserId: true, createdAt: true } });
  return new Map(rows.map((r) => [r.candidateUserId, r.createdAt]));
}

/** Loads each view through `getCandidateView`, which applies the privacy settings again. */
async function present(db: PrismaClient, actorUserId: string, companyId: string, entries: { profileId: string; userId: string; fit: FitResult | null }[], locale: SkillLocale) {
  const saved = await savedMap(db, companyId, entries.map((e) => e.userId));
  const out: DiscoveredCandidate[] = [];
  for (const e of entries) {
    const view = await getCandidateView(db, e.profileId, actorUserId, locale);
    if (view) out.push({ view, candidateUserId: e.userId, saved: saved.has(e.userId), savedAt: saved.get(e.userId) ?? null, fit: e.fit });
  }
  return out;
}

const profileSelect = {
  id: true,
  userId: true,
  city: true,
  countryCode: true,
  updatedAt: true,
  privacySettings: { select: { showLocation: true, showVerifiedSkills: true } },
  availability: { select: { workModes: true, employmentTypes: true } },
} satisfies Prisma.CandidateProfileSelect;
type ProfileLite = Prisma.CandidateProfileGetPayload<{ select: typeof profileSelect }>;

/** Ranks the given profiles by fit for the job (fit, then most recently updated, then ID), or keeps their order. */
async function rank(db: PrismaClient, profiles: ProfileLite[], job: JobPostRecord | null) {
  if (!job) return profiles.map((p) => ({ profileId: p.id, userId: p.userId, fit: null as FitResult | null }));
  const views = await companyViews(
    db,
    profiles.map((p) => ({
      userId: p.userId,
      city: p.city,
      countryCode: p.countryCode,
      showLocation: p.privacySettings?.showLocation ?? false,
      showVerified: p.privacySettings?.showVerifiedSkills ?? false,
      workModes: p.availability?.workModes ?? [],
      employmentTypes: p.availability?.employmentTypes ?? [],
    })),
  );
  const fitJob = toFitJob(job);
  return profiles
    .map((p) => ({ profile: p, fit: companyViewFit(fitJob, views.get(p.userId)!) }))
    .sort((a, b) => b.fit.fit - a.fit.fit || b.profile.updatedAt.getTime() - a.profile.updatedAt.getTime() || a.profile.id.localeCompare(b.profile.id))
    .map(({ profile, fit }) => ({ profileId: profile.id, userId: profile.userId, fit: fit as FitResult | null }));
}

export async function discoverCandidates(
  db: PrismaClient,
  actorUserId: string,
  companyId: string,
  filters: DiscoveryFilters,
  page: { page: number; pageSize: number },
  locale: SkillLocale,
  rankedMax = DISCOVERY_RANKED_MAX,
) {
  await requireDiscoveryAccess(db, actorUserId, companyId);
  const job = await jobFor(db, companyId, filters.jobId);
  const matches = await db.candidateProfile.findMany({
    where: whereFor(companyId, filters),
    orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
    take: rankedMax + 1,
    select: profileSelect,
  });
  const truncated = matches.length > rankedMax;
  const ranked = await rank(db, matches.slice(0, rankedMax), job);
  const start = (page.page - 1) * page.pageSize;
  const items = await present(db, actorUserId, companyId, ranked.slice(start, start + page.pageSize), locale);
  return { items, total: ranked.length, truncated, job };
}

/** One discoverable candidate, or null when this company may not discover them (same answer as unknown). */
export async function getDiscoveredCandidate(db: PrismaClient, actorUserId: string, companyId: string, profileId: string, jobId: string | undefined, locale: SkillLocale) {
  await requireDiscoveryAccess(db, actorUserId, companyId);
  const job = await jobFor(db, companyId, jobId);
  const profile = await db.candidateProfile.findFirst({ where: { id: profileId, ...discoverableFor(companyId) }, select: profileSelect });
  if (!profile) return null;
  const [entry] = await rank(db, [profile], job);
  const [item] = await present(db, actorUserId, companyId, [entry!], locale);
  return item ? { ...item, job } : null;
}

/** The company's saved candidates who are still discoverable, newest saved first, each with fit when a job is given. */
export async function listSavedDiscoveredCandidates(db: PrismaClient, actorUserId: string, companyId: string, jobId: string | undefined, locale: SkillLocale) {
  await requireDiscoveryAccess(db, actorUserId, companyId);
  const job = await jobFor(db, companyId, jobId);
  const saved = await db.savedCandidate.findMany({ where: { companyId }, orderBy: [{ createdAt: "desc" }, { candidateUserId: "asc" }], take: DISCOVERY_RANKED_MAX, select: { candidateUserId: true } });
  const profiles = await db.candidateProfile.findMany({ where: { userId: { in: saved.map((s) => s.candidateUserId) }, ...discoverableFor(companyId) }, select: profileSelect });
  const byUser = new Map((await rank(db, profiles, job)).map((e) => [e.userId, e]));
  const ordered = saved.flatMap((s) => (byUser.has(s.candidateUserId) ? [byUser.get(s.candidateUserId)!] : []));
  return { items: await present(db, actorUserId, companyId, ordered, locale), job };
}

/** The candidate user behind a profile this company may discover, or null (also for its own members). */
export async function discoverableCandidateUserId(db: PrismaClient, companyId: string, profileId: string) {
  const profile = await db.candidateProfile.findFirst({ where: { id: profileId, ...discoverableFor(companyId) }, select: { userId: true } });
  return profile?.userId ?? null;
}

const auditSaved = (db: PrismaClient, actorId: string, companyId: string, action: string, candidateUserId: string) =>
  // IDs only.
  db.auditLog.create({ data: { action, actorType: "USER", actorId, companyId, targetType: "user", targetId: candidateUserId, metadata: {} } });

/** Saves a discoverable candidate for the company. Idempotent; private to the company; nobody is notified. */
export async function saveDiscoveredCandidate(db: PrismaClient, actorUserId: string, companyId: string, profileId: string, now = new Date()) {
  await requireDiscoveryAccess(db, actorUserId, companyId);
  const candidateUserId = await discoverableCandidateUserId(db, companyId, profileId);
  if (!candidateUserId) throw new DiscoveryError("not_found");
  const created = await db.savedCandidate.createMany({ data: [{ companyId, candidateUserId, savedById: actorUserId, createdAt: now }], skipDuplicates: true });
  if (created.count > 0) await auditSaved(db, actorUserId, companyId, "saved_candidate.saved", candidateUserId);
}

/** Removes a saved candidate. Idempotent; works even if they are no longer discoverable. */
export async function unsaveDiscoveredCandidate(db: PrismaClient, actorUserId: string, companyId: string, profileId: string) {
  await requireDiscoveryAccess(db, actorUserId, companyId);
  const profile = await db.candidateProfile.findUnique({ where: { id: profileId }, select: { userId: true } });
  if (!profile) return;
  const removed = await db.savedCandidate.deleteMany({ where: { companyId, candidateUserId: profile.userId } });
  if (removed.count > 0) await auditSaved(db, actorUserId, companyId, "saved_candidate.removed", profile.userId);
}
