import { createHash } from "node:crypto";
import { createJobApplication, getOpenJobPost, getProfilePreview, skillName, toFitJob, type FitSnapshot, type JobApplicationRecord, type PrismaClient } from "@skillprove/database";
import { candidateApplicationStatus, companyViewFit } from "@skillprove/shared";
import { applyPreviewSchema, candidateViewSchema, companyFitSchema, myApplicationSchema, type ApplyPreview, type CandidateView, type CompanyFit, type MyApplication } from "@skillprove/validation";
import { ApiError, notFound } from "../http";

/**
 * Applying to a job (Milestone 10, decided 2026-11-30). The preview shows exactly what the company
 * will see: the profile as verified companies see it under the candidate's settings (also when the
 * profile is otherwise private: applying is consent for this company and this application only),
 * and the fit computed from that view alone. Applying needs an explicit confirmation of that
 * preview; the consent record stores exactly what it showed.
 */

/** What the preview fingerprints and the consent record stores. */
interface ConsentContent {
  jobId: string;
  shown: CandidateView;
  fit: CompanyFit;
}

/** sha256 of the content, as the preview's `previewId`. Key order is fixed by how the content is built. */
const fingerprint = (content: ConsentContent) => createHash("sha256").update(JSON.stringify(content)).digest("hex");

export async function buildApplyPreview(db: PrismaClient, userId: string, jobId: string, locale: "sq" | "en"): Promise<{ preview: ApplyPreview; content: ConsentContent }> {
  const job = await getOpenJobPost(db, jobId);
  if (!job) throw notFound();
  const profile = await getProfilePreview(db, userId, locale);
  if (!profile) throw new ApiError("PROFILE_REQUIRED", "Create your profile before applying.", 409);

  const shown = candidateViewSchema.parse(profile.view);
  const result = companyViewFit(toFitJob(job), shown);
  const names = new Map(job.skills.map((s) => [s.skillId, skillName(s.skill, locale)]));
  const fit = companyFitSchema.parse({
    version: result.version,
    fit: result.fit,
    parts: result.parts,
    weights: result.weights,
    logistics: result.logistics,
    skills: result.skills.map((s) => ({ ...s, name: names.get(s.skillId) ?? s.skillId })),
  });
  const content: ConsentContent = { jobId: job.id, shown, fit };
  const preview = applyPreviewSchema.parse({ job: { id: job.id, title: job.title, company: job.company }, shown, fit, previewId: fingerprint(content) });
  return { preview, content };
}

/**
 * Applies with the preview the candidate confirmed. If what the company would see changed since
 * (a privacy setting, a skill, the language), it is refused with PREVIEW_CHANGED so the candidate
 * sees the new preview first: consent always covers exactly what is shared.
 */
export async function applyWithPreview(db: PrismaClient, userId: string, jobId: string, previewId: string, locale: "sq" | "en"): Promise<JobApplicationRecord> {
  const { preview, content } = await buildApplyPreview(db, userId, jobId, locale);
  if (preview.previewId !== previewId) throw new ApiError("PREVIEW_CHANGED", "What the company would see has changed. Check the new preview and confirm again.", 409);
  const json = <T>(value: T) => JSON.parse(JSON.stringify(value)) as FitSnapshot["breakdown"];
  return createJobApplication(db, userId, jobId, {
    fit: { version: content.fit.version, fit: content.fit.fit, breakdown: json(content.fit) },
    consent: { consentedAt: new Date(), shown: json(content) },
  });
}

const iso = (date: Date | null) => date?.toISOString() ?? null;

export function toMyApplication(record: JobApplicationRecord): MyApplication {
  return myApplicationSchema.parse({
    id: record.id,
    status: candidateApplicationStatus(record.status),
    job: { id: record.jobPostId, title: record.jobPost.title, status: record.jobPost.status, company: record.jobPost.company },
    fit: record.fit,
    fitVersion: record.fitVersion,
    consentedAt: record.consentedAt.toISOString(),
    createdAt: record.createdAt.toISOString(),
    shortlistedAt: iso(record.shortlistedAt),
    declinedAt: iso(record.declinedAt),
    withdrawnAt: iso(record.withdrawnAt),
  });
}
