import { skillName, type JobPostRecord } from "@skillprove/database";
import { jobPostSchema, type JobPost } from "@skillprove/validation";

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
