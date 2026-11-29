import { skillName, type FeedEntry, type JobPostRecord, type TakeableLink } from "@skillprove/database";
import type { FitResult } from "@skillprove/shared";
import { candidateJobSchema, jobDetailSchema, jobFeedItemSchema, jobPostSchema, type JobDetail, type JobFeedItem, type JobPost } from "@skillprove/validation";

const iso = (date: Date | null) => date?.toISOString() ?? null;

/** A job post as its company's members see it, with skill names in the requested language. */
export function toJobPost(record: JobPostRecord, locale: "sq" | "en"): JobPost {
  return jobPostSchema.parse({
    id: record.id,
    companyId: record.companyId,
    title: record.title,
    description: record.description,
    workMode: record.workMode,
    city: record.city,
    countryCode: record.countryCode,
    employmentType: record.employmentType,
    language: record.language,
    salaryMin: record.salaryMin,
    salaryMax: record.salaryMax,
    salaryCurrency: record.salaryCurrency,
    salaryPeriod: record.salaryPeriod,
    status: record.status,
    skills: record.skills.map((s) => ({ skillId: s.skillId, name: skillName(s.skill, locale), isRequired: s.isRequired, minimumLevel: s.minimumLevel })),
    publishedAt: iso(record.publishedAt),
    pausedAt: iso(record.pausedAt),
    closedAt: iso(record.closedAt),
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  });
}

const skillsOf = (record: JobPostRecord, locale: "sq" | "en") =>
  record.skills.map((s) => ({ skillId: s.skillId, name: skillName(s.skill, locale), isRequired: s.isRequired, minimumLevel: s.minimumLevel }));

/** A job as candidates see it: open jobs only, so no status, author or internal dates. */
function toCandidateJob(record: JobPostRecord, locale: "sq" | "en") {
  return candidateJobSchema.parse({
    id: record.id,
    company: record.company,
    title: record.title,
    workMode: record.workMode,
    city: record.city,
    countryCode: record.countryCode,
    employmentType: record.employmentType,
    language: record.language,
    salaryMin: record.salaryMin,
    salaryMax: record.salaryMax,
    salaryCurrency: record.salaryCurrency,
    salaryPeriod: record.salaryPeriod,
    skills: skillsOf(record, locale),
    publishedAt: (record.publishedAt ?? record.createdAt).toISOString(),
  });
}

export function toFeedItem({ job, fit }: FeedEntry, locale: "sq" | "en"): JobFeedItem {
  return jobFeedItemSchema.parse({ ...toCandidateJob(job, locale), fit: fit.fit, fitVersion: fit.version });
}

/** The job with its fit explained, skill names attached, and assessment links for what would raise it. */
export function toJobDetail(
  detail: { job: JobPostRecord; fit: FitResult; links: Map<string, TakeableLink>; isSaved: boolean; isFollowing: boolean },
  locale: "sq" | "en",
): JobDetail {
  const names = new Map(skillsOf(detail.job, locale).map((s) => [s.skillId, s.name]));
  const name = (skillId: string) => names.get(skillId) ?? skillId;
  const { fit } = detail;
  return jobDetailSchema.parse({
    ...toCandidateJob(detail.job, locale),
    description: detail.job.description,
    company: { ...detail.job.company, isFollowing: detail.isFollowing },
    isSaved: detail.isSaved,
    fit: {
      version: fit.version,
      fit: fit.fit,
      parts: fit.parts,
      weights: fit.weights,
      logistics: fit.logistics,
      skills: fit.skills.map((s) => ({ ...s, name: name(s.skillId) })),
      raise: fit.raise.map((r) => ({ ...r, name: name(r.skillId), assessment: detail.links.get(r.skillId) ?? null })),
    },
  });
}
