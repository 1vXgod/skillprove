import { hitRateLimit, skillName, type DiscoveredCandidate, type JobPostRecord, type PrismaClient } from "@skillprove/database";
import { DISCOVERY_READS_PER_MINUTE, type FitResult } from "@skillprove/shared";
import { companyFitSchema, discoveredCandidateSchema, type CompanyFit } from "@skillprove/validation";
import { ApiError } from "../http";

/**
 * Discovery reads (the list, one candidate, the saved list) are limited per company: the key is the
 * company, so one company reaching the limit never affects another. Checked after the access checks,
 * so only a verified company's own recruiting members count toward it.
 */
export async function limitDiscoveryReads(db: PrismaClient, companyId: string) {
  if ((await hitRateLimit(db, `discovery:${companyId}`, 60_000)) > DISCOVERY_READS_PER_MINUTE) {
    throw new ApiError("RATE_LIMITED", "Too many requests. Try again later.", 429);
  }
}

/** The fit the company gets, with skill names in the requested language (as in the apply preview). */
export function toCompanyFit(fit: FitResult | null, job: JobPostRecord | null, locale: "sq" | "en"): CompanyFit | null {
  if (!fit || !job) return null;
  const names = new Map(job.skills.map((s) => [s.skillId, skillName(s.skill, locale)]));
  return companyFitSchema.parse({
    version: fit.version,
    fit: fit.fit,
    parts: fit.parts,
    weights: fit.weights,
    logistics: fit.logistics,
    skills: fit.skills.map((s) => ({ ...s, name: names.get(s.skillId) ?? s.skillId })),
  });
}

/** A list item: a summary of exactly what `getCandidateView` returned. */
export function toDiscoveredCandidate(item: DiscoveredCandidate, job: JobPostRecord | null, locale: "sq" | "en") {
  const { view } = item;
  return discoveredCandidateSchema.parse({
    id: view.id,
    fullName: view.fullName,
    headline: view.headline,
    location: view.location,
    availability: view.availability,
    selfReportedSkills: view.selfReportedSkills,
    verifiedSkills: view.verifiedSkills,
    saved: item.saved,
    fit: toCompanyFit(item.fit, job, locale),
  });
}
