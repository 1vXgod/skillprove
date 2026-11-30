import type { JobApplicationRecord } from "@skillprove/database";
import { intersectSharedProfile, isWithdrawn, redactFitSnapshot, type SharingSettings } from "@skillprove/shared";
import { applicantDetailSchema, applicantSummarySchema, candidateViewSchema, companyFitSchema, type ApplicantDetail, type ApplicantSummary } from "@skillprove/validation";

/**
 * Applicants as the company sees them (Milestone 10, decided 2026-11-30). Only the consent record,
 * with every section hidden since blanked (`intersectSharedProfile`), never more. The fit snapshot
 * keeps its number, date and version, minus details from sections hidden since. After a withdrawal:
 * status and dates only.
 */

const iso = (date: Date | null) => date?.toISOString() ?? null;

/** The recorded profile, as stored with the consent record, intersected with today's settings. */
function sharedProfile(record: JobApplicationRecord, now: SharingSettings) {
  const content = record.consentShown as { shown?: unknown } | null;
  const recorded = candidateViewSchema.parse(content?.shown);
  return intersectSharedProfile(recorded, now);
}

function fitSnapshot(record: JobApplicationRecord, now: SharingSettings) {
  const recorded = companyFitSchema.parse(record.fitBreakdown);
  return { ...redactFitSnapshot(recorded, now), takenAt: record.createdAt.toISOString() };
}

function summary(record: JobApplicationRecord, now: SharingSettings): ApplicantSummary {
  const withdrawn = isWithdrawn(record.status);
  return applicantSummarySchema.parse({
    id: record.id,
    jobId: record.jobPostId,
    status: record.status,
    name: withdrawn ? null : sharedProfile(record, now).fullName,
    fit: withdrawn ? null : record.fit,
    fitVersion: withdrawn ? null : record.fitVersion,
    createdAt: record.createdAt.toISOString(),
    viewedAt: iso(record.viewedAt),
    shortlistedAt: iso(record.shortlistedAt),
    declinedAt: iso(record.declinedAt),
    withdrawnAt: iso(record.withdrawnAt),
  });
}

export const toApplicantSummary = summary;

export function toApplicantDetail(record: JobApplicationRecord, now: SharingSettings): ApplicantDetail {
  const withdrawn = isWithdrawn(record.status);
  return applicantDetailSchema.parse({
    ...summary(record, now),
    shared: withdrawn ? null : { consentedAt: record.consentedAt.toISOString(), profile: sharedProfile(record, now) },
    fitSnapshot: withdrawn ? null : fitSnapshot(record, now),
  });
}
