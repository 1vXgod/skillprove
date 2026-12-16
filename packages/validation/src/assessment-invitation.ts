import { ATTEMPT_STATUSES, DIFFICULTY_LEVELS, INVITATION_DEADLINE_MAX_DAYS, INVITATION_DEADLINE_MIN_DAYS, SKILL_MEDALS } from "@skillprove/shared";
import { z } from "zod";
import { msg } from "./candidate";

// ---------------------------------------------------------------------------
// Assessment invitations (Milestone 12, slice 3). A company invites a discoverable candidate to
// one of its published assessments; the candidate sees exactly what the company will get before
// accepting, and accepting confirms that preview. Once scored, the company sees the frozen result through the
// consent the candidate gave (slice 4).
// ---------------------------------------------------------------------------

const timestamp = z.iso.datetime({ offset: true });

export const ASSESSMENT_INVITATION_STATUSES = ["PENDING", "ACCEPTED", "DECLINED", "EXPIRED", "COMPLETED", "CANCELLED"] as const;

export const createAssessmentInvitationSchema = z.object({
  assessmentId: z.uuid(msg("invalidChoice")),
  profileId: z.uuid(msg("invalidChoice")),
  deadlineDays: z.number(msg("invalidChoice")).int(msg("invalidChoice")).min(INVITATION_DEADLINE_MIN_DAYS, msg("invalidChoice")).max(INVITATION_DEADLINE_MAX_DAYS, msg("invalidChoice")).optional(),
  passingScore: z.number(msg("invalidChoice")).int(msg("invalidChoice")).min(0, msg("invalidChoice")).max(100, msg("invalidChoice")).nullable().optional(),
});
export type CreateAssessmentInvitation = z.input<typeof createAssessmentInvitationSchema>;

export const companyInvitationQuerySchema = z.object({
  assessmentId: z.uuid(msg("invalidChoice")).optional(),
  status: z.enum(ASSESSMENT_INVITATION_STATUSES, msg("invalidChoice")).optional(),
  /** One candidate, by profile ID: only invitations whose candidate this company can still see. */
  profileId: z.uuid(msg("invalidChoice")).optional(),
});

const dates = {
  createdAt: timestamp,
  acceptedAt: timestamp.nullable(),
  declinedAt: timestamp.nullable(),
  expiredAt: timestamp.nullable(),
  completedAt: timestamp.nullable(),
  cancelledAt: timestamp.nullable(),
};


/**
 * The result in a list row, only once completed, and only the parts the candidate's consent record
 * shows (a part left out of the consent never appears: the key is absent, not null).
 */
export const compactInvitationResultSchema = z.strictObject({
  overallScore: z.number().min(0).max(100).optional(),
  /** Absent without a passing score, or when the consent did not show pass or fail. */
  passed: z.boolean().optional(),
});

/** The full result for one invitation: the frozen values, through the same consent guard. Never answers or attempt details. */
export const invitationResultSchema = compactInvitationResultSchema.extend({
  skills: z.array(
    z.strictObject({
      skillId: z.uuid(),
      name: z.string(),
      status: z.enum(["verified", "pending"]),
      level: z.enum(DIFFICULTY_LEVELS).nullable(),
      medal: z.enum(SKILL_MEDALS).nullable(),
    }),
  ),
  completedAt: timestamp,
});
export type InvitationResult = z.infer<typeof invitationResultSchema>;

/** An invitation as the company sees it. The candidate's name is null if they are no longer visible to the company. */
export const companyAssessmentInvitationSchema = z.strictObject({
  id: z.uuid(),
  status: z.enum(ASSESSMENT_INVITATION_STATUSES),
  assessment: z.object({ id: z.uuid(), title: z.string() }),
  candidate: z.object({ profileId: z.uuid().nullable(), fullName: z.string().nullable() }),
  deadline: timestamp,
  passingScore: z.number().int().nullable(),
  ...dates,
  result: compactInvitationResultSchema.nullable(),
});
export type CompanyAssessmentInvitation = z.infer<typeof companyAssessmentInvitationSchema>;

/** One invitation for the company, with when the candidate consented and, once completed, the result. */
/**
 * How the test is run: the question count and time limit of the invited version. A fact about the
 * test, not the candidate. The candidate's accept preview states it, and the company's result
 * shows it in "how this score was produced" (assessment integrity, items 3 and 4). The time limit
 * is null only for older versions published without one, which can no longer be taken.
 */
export const testConditionsSchema = z.object({
  questionCount: z.number().int().min(0),
  durationMinutes: z.number().int().positive().nullable(),
});
export type TestConditions = z.infer<typeof testConditionsSchema>;

export const companyAssessmentInvitationDetailSchema = companyAssessmentInvitationSchema.extend({
  consentedAt: timestamp.nullable(),
  conditions: testConditionsSchema,
  result: invitationResultSchema.nullable(),
});
export type CompanyAssessmentInvitationDetail = z.infer<typeof companyAssessmentInvitationDetailSchema>;
export const companyAssessmentInvitationListSchema = z.object({ items: z.array(companyAssessmentInvitationSchema) });

const skillRef = z.object({ skillId: z.uuid(), name: z.string() });

/**
 * What accepting shares, exactly as the preview shows it and the consent record stores it: what the
 * company will see once the attempt is scored (never answers per question), and the retake notice.
 */
export const invitationConsentSchema = z.object({
  invitationId: z.uuid(),
  companyId: z.uuid(),
  assessmentId: z.uuid(),
  assessmentVersionId: z.uuid(),
  deadline: timestamp,
  passingScore: z.number().int().nullable(),
  shown: z.object({
    overallScore: z.literal(true),
    /** Pass or fail is shown only when the company set a passing score. */
    passed: z.boolean(),
    /** A level and medal per covered skill, or "pending" while confidence is below 50. */
    skills: z.array(skillRef),
    answers: z.literal(false),
    /** How the test is run, which the company also sees next to the result. */
    conditions: testConditionsSchema,
    /**
     * Present (true) only when the assessment has written questions: reviewers at the company read
     * those answers, after AI evaluation (Milestone 13). Left out otherwise, so earlier previews
     * keep their fingerprint.
     */
    writtenAnswers: z.literal(true).optional(),
  }),
  /** The retake rule: this attempt can replace the earlier verified result for these skills. */
  retake: z.object({ notice: z.string().min(1), skillIds: z.array(z.uuid()) }),
});
export type InvitationConsent = z.infer<typeof invitationConsentSchema>;

/** An invitation as the candidate sees it. `preview` is there while it can be accepted. */
export const myAssessmentInvitationSchema = z.object({
  id: z.uuid(),
  status: z.enum(ASSESSMENT_INVITATION_STATUSES),
  company: z.object({ id: z.uuid(), name: z.string(), slug: z.string() }),
  assessment: z.object({ id: z.uuid(), title: z.string(), skills: z.array(skillRef) }),
  deadline: timestamp,
  passingScore: z.number().int().nullable(),
  ...dates,
  /** The invitation's one attempt once started, so the app offers Start, Continue or neither. */
  attempt: z.object({ id: z.uuid(), status: z.enum(ATTEMPT_STATUSES) }).nullable().default(null),
});
export type MyAssessmentInvitation = z.infer<typeof myAssessmentInvitationSchema>;
export const myAssessmentInvitationListSchema = z.object({ items: z.array(myAssessmentInvitationSchema) });

export const myAssessmentInvitationDetailSchema = myAssessmentInvitationSchema.extend({
  preview: z.object({ content: invitationConsentSchema, previewId: z.string().regex(/^[0-9a-f]{64}$/) }).nullable(),
});
export type MyAssessmentInvitationDetail = z.infer<typeof myAssessmentInvitationDetailSchema>;

export const acceptAssessmentInvitationSchema = z.object({
  confirm: z.literal(true, msg("required")),
  previewId: z.string(msg("required")).regex(/^[0-9a-f]{64}$/, msg("invalidChoice")),
});

export const invitedAttemptSchema = z.object({ attemptId: z.uuid(), created: z.boolean() });
