import { createHash } from "node:crypto";
import { getCandidateView, loadInvitationDetails, type AssessmentInvitationRecord, type PrismaClient } from "@skillprove/database";
import { createTranslator } from "@skillprove/shared/i18n";
import {
  companyAssessmentInvitationSchema,
  invitationConsentSchema,
  myAssessmentInvitationDetailSchema,
  myAssessmentInvitationSchema,
  type CompanyAssessmentInvitation,
  type InvitationConsent,
  type MyAssessmentInvitation,
  type MyAssessmentInvitationDetail,
} from "@skillprove/validation";

/**
 * Assessment invitations for the API (Milestone 12, slice 3). The accept preview lists exactly what
 * the company will see once the attempt is scored, and the retake notice; accepting sends back the
 * preview's fingerprint, so the consent record stores exactly what the candidate confirmed.
 */

type Locale = "sq" | "en";
type Details = Awaited<ReturnType<typeof loadInvitationDetails>> extends Map<string, infer D> ? D : never;

const iso = (date: Date | null) => date?.toISOString() ?? null;

function dates(record: AssessmentInvitationRecord) {
  return {
    deadline: record.deadline.toISOString(),
    passingScore: record.passingScore,
    createdAt: record.createdAt.toISOString(),
    acceptedAt: iso(record.acceptedAt),
    declinedAt: iso(record.declinedAt),
    expiredAt: iso(record.expiredAt),
    completedAt: iso(record.completedAt),
    cancelledAt: iso(record.cancelledAt),
  };
}

/** What accepting shares and stores. Key order is fixed here, so the fingerprint is stable. */
export function invitationConsentContent(record: AssessmentInvitationRecord, details: Details, retakeNotice: string): InvitationConsent {
  return invitationConsentSchema.parse({
    invitationId: record.id,
    companyId: record.companyId,
    assessmentId: record.assessmentId,
    assessmentVersionId: record.assessmentVersionId,
    deadline: record.deadline.toISOString(),
    passingScore: record.passingScore,
    shown: { overallScore: true, passed: record.passingScore !== null, skills: details.assessment.skills, answers: false },
    retake: { notice: retakeNotice, skillIds: details.assessment.skills.map((s) => s.skillId) },
  });
}

/** sha256 of the content, as the preview's `previewId`. */
export const fingerprintConsent = (content: InvitationConsent) => createHash("sha256").update(JSON.stringify(content)).digest("hex");

export const retakeNotice = (locale: Locale) => createTranslator(locale)("assessmentInvitations.retakeNotice");

function toMine(record: AssessmentInvitationRecord, details: Details): MyAssessmentInvitation {
  return myAssessmentInvitationSchema.parse({
    id: record.id,
    status: record.status,
    company: details.company,
    assessment: { id: record.assessmentId, title: details.assessment.title, skills: details.assessment.skills },
    ...dates(record),
  });
}

export async function presentMyInvitations(db: PrismaClient, records: AssessmentInvitationRecord[], locale: Locale): Promise<MyAssessmentInvitation[]> {
  const details = await loadInvitationDetails(db, records, locale);
  // Open ones first (pending, then accepted), then the rest; newest first within each.
  const rank = (status: string) => (status === "PENDING" ? 0 : status === "ACCEPTED" ? 1 : 2);
  return [...records].sort((a, b) => rank(a.status) - rank(b.status) || b.createdAt.getTime() - a.createdAt.getTime()).map((r) => toMine(r, details.get(r.id)!));
}

/** One invitation for the candidate, with the accept preview while it is pending. */
export async function presentMyInvitation(db: PrismaClient, record: AssessmentInvitationRecord, locale: Locale): Promise<{ detail: MyAssessmentInvitationDetail; consent: InvitationConsent }> {
  const details = (await loadInvitationDetails(db, [record], locale)).get(record.id)!;
  const consent = invitationConsentContent(record, details, retakeNotice(locale));
  const detail = myAssessmentInvitationDetailSchema.parse({
    ...toMine(record, details),
    preview: record.status === "PENDING" ? { content: consent, previewId: fingerprintConsent(consent) } : null,
  });
  return { detail, consent };
}

/**
 * The company's invitations. The candidate's name comes from `getCandidateView` for this viewer, so
 * a candidate who has since hidden their profile shows no name; status and dates stay.
 */
export async function presentCompanyInvitations(db: PrismaClient, viewerUserId: string, records: AssessmentInvitationRecord[], locale: Locale): Promise<CompanyAssessmentInvitation[]> {
  const details = await loadInvitationDetails(db, records, locale);
  const profiles = await db.candidateProfile.findMany({ where: { userId: { in: [...new Set(records.map((r) => r.candidateUserId))] } }, select: { id: true, userId: true } });
  const views = new Map<string, { profileId: string; fullName: string } | null>();
  for (const profile of profiles) {
    const view = await getCandidateView(db, profile.id, viewerUserId, locale);
    views.set(profile.userId, view ? { profileId: view.id, fullName: view.fullName } : null);
  }
  return records.map((record) =>
    companyAssessmentInvitationSchema.parse({
      id: record.id,
      status: record.status,
      assessment: { id: record.assessmentId, title: details.get(record.id)!.assessment.title },
      candidate: views.get(record.candidateUserId) ?? { profileId: null, fullName: null },
      ...dates(record),
    }),
  );
}
