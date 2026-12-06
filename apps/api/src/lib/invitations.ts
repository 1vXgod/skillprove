import { createHash } from "node:crypto";
import { getCandidateView, loadInvitationDetails, type AssessmentInvitationRecord, type PrismaClient } from "@skillprove/database";
import { createTranslator } from "@skillprove/shared/i18n";
import {
  companyAssessmentInvitationDetailSchema,
  companyAssessmentInvitationSchema,
  invitationConsentSchema,
  myAssessmentInvitationDetailSchema,
  myAssessmentInvitationSchema,
  type CompanyAssessmentInvitation,
  type CompanyAssessmentInvitationDetail,
  type InvitationResult,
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

/** What the candidate's consent record says the company may see. Anything not set to true is not shown. */
function consentShown(record: AssessmentInvitationRecord) {
  const shown = (record.consentShown as { shown?: { overallScore?: unknown; passed?: unknown; skills?: unknown } } | null)?.shown;
  const skills = Array.isArray(shown?.skills) ? shown.skills.flatMap((s: unknown) => (typeof s === "object" && s !== null && typeof (s as { skillId?: unknown }).skillId === "string" ? [(s as { skillId: string }).skillId] : [])) : [];
  return { overallScore: shown?.overallScore === true, passed: shown?.passed === true, skillIds: new Set(skills) };
}

type FrozenSkill = { skillId: string; status: "verified" | "pending"; level: string | null; medal: string | null };

/**
 * The consent guard, shared by the list and the detail: the frozen result, only once completed, and
 * only the parts the stored consent record showed. A part left out of the consent never appears.
 */
export function consentedResult(record: AssessmentInvitationRecord, skillNames: Map<string, string>): InvitationResult | null {
  if (record.status !== "COMPLETED" || record.resultScore === null || !record.completedAt) return null;
  const shown = consentShown(record);
  const frozen = (Array.isArray(record.resultSkills) ? record.resultSkills : []) as unknown as FrozenSkill[];
  return {
    ...(shown.overallScore ? { overallScore: Number(record.resultScore) } : {}),
    ...(shown.passed && record.resultPassed !== null ? { passed: record.resultPassed } : {}),
    skills: frozen
      .filter((s) => shown.skillIds.has(s.skillId))
      .map((s) => ({ skillId: s.skillId, name: skillNames.get(s.skillId) ?? s.skillId, status: s.status, level: s.level, medal: s.medal })) as InvitationResult["skills"],
    completedAt: record.completedAt.toISOString(),
  };
}

/** The list form: the score and pass/fail only, from a result that already went through the guard. */
export const compactResult = (result: InvitationResult | null) => (result ? { ...("overallScore" in result ? { overallScore: result.overallScore } : {}), ...("passed" in result ? { passed: result.passed } : {}) } : null);

/**
 * The company's invitations. The candidate's name comes from `getCandidateView` for this viewer, so
 * a candidate who has since hidden their profile shows no name; status and dates stay.
 */
export async function presentCompanyInvitations(db: PrismaClient, viewerUserId: string, records: AssessmentInvitationRecord[], locale: Locale): Promise<CompanyAssessmentInvitation[]> {
  return (await presentForCompany(db, viewerUserId, records, locale)).map(({ item }) => item);
}

/** One invitation for the company, with the consent date and the full result through the consent guard. */
export async function presentCompanyInvitationDetail(db: PrismaClient, viewerUserId: string, record: AssessmentInvitationRecord, locale: Locale): Promise<CompanyAssessmentInvitationDetail> {
  const { item, result } = (await presentForCompany(db, viewerUserId, [record], locale))[0]!;
  const consentedAt = (record.consentShown as { consentedAt?: unknown } | null)?.consentedAt;
  return companyAssessmentInvitationDetailSchema.parse({ ...item, consentedAt: typeof consentedAt === "string" ? consentedAt : (record.acceptedAt?.toISOString() ?? null), result });
}

async function presentForCompany(db: PrismaClient, viewerUserId: string, records: AssessmentInvitationRecord[], locale: Locale) {
  const details = await loadInvitationDetails(db, records, locale);
  const profiles = await db.candidateProfile.findMany({ where: { userId: { in: [...new Set(records.map((r) => r.candidateUserId))] } }, select: { id: true, userId: true } });
  const views = new Map<string, { profileId: string; fullName: string } | null>();
  for (const profile of profiles) {
    const view = await getCandidateView(db, profile.id, viewerUserId, locale);
    views.set(profile.userId, view ? { profileId: view.id, fullName: view.fullName } : null);
  }
  return records.map((record) => {
    const detail = details.get(record.id)!;
    const result = consentedResult(record, new Map(detail.assessment.skills.map((s) => [s.skillId, s.name])));
    const item = companyAssessmentInvitationSchema.parse({
      id: record.id,
      status: record.status,
      assessment: { id: record.assessmentId, title: detail.assessment.title },
      candidate: views.get(record.candidateUserId) ?? { profileId: null, fullName: null },
      ...dates(record),
      result: compactResult(result),
    });
    return { item, result };
  });
}
