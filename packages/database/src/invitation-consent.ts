import { createHash } from "node:crypto";
import { createTranslator } from "@skillprove/shared/i18n";

/**
 * What accepting an assessment invitation shares and stores (Milestone 12). The API shows it as the
 * accept preview and compares its fingerprint on accept; the demo seed builds the same record. Key
 * order is fixed here (and matches `invitationConsentSchema`), so the fingerprint is stable.
 */
export interface InvitationConsentInput {
  id: string;
  companyId: string;
  assessmentId: string;
  assessmentVersionId: string;
  deadline: Date;
  passingScore: number | null;
}

/** How the test is run, as the company will also see it: a fixed fact about the test, not about the candidate. */
export interface InvitationConditions {
  questionCount: number;
  durationMinutes: number | null;
  /** Written questions, whose answers the company's reviewers read. Not part of `shown.conditions`. */
  writtenQuestionCount?: number;
}

export function buildInvitationConsent(
  record: InvitationConsentInput,
  skills: { skillId: string; name: string }[],
  conditions: InvitationConditions,
  retakeNotice: string,
) {
  return {
    invitationId: record.id,
    companyId: record.companyId,
    assessmentId: record.assessmentId,
    assessmentVersionId: record.assessmentVersionId,
    deadline: record.deadline.toISOString(),
    passingScore: record.passingScore,
    shown: {
      overallScore: true as const,
      passed: record.passingScore !== null,
      skills: skills.map((s) => ({ skillId: s.skillId, name: s.name })),
      answers: false as const,
      // Assessment integrity, item 4: the company also sees how the test was run.
      conditions: { questionCount: conditions.questionCount, durationMinutes: conditions.durationMinutes },
      // Milestone 13: only when there are written questions, so other previews keep their fingerprint.
      ...((conditions.writtenQuestionCount ?? 0) > 0 ? { writtenAnswers: true as const } : {}),
    },
    retake: { notice: retakeNotice, skillIds: skills.map((s) => s.skillId) },
  };
}

/** sha256 of the content: the preview's `previewId`. */
export const fingerprintInvitationConsent = (content: object) => createHash("sha256").update(JSON.stringify(content)).digest("hex");

/** The retake notice in the candidate's language; part of what is fingerprinted. */
export const invitationRetakeNotice = (locale: "sq" | "en") => createTranslator(locale)("assessmentInvitations.retakeNotice");
