import { z } from "zod";
import { msg } from "./candidate";

// ---------------------------------------------------------------------------
// Assessment invitations (Milestone 12, slice 3). A company invites a discoverable candidate to
// one of its published assessments; the candidate sees exactly what the company will get before
// accepting, and accepting confirms that preview. Results for the company come in slice 4.
// ---------------------------------------------------------------------------

const timestamp = z.iso.datetime({ offset: true });

export const ASSESSMENT_INVITATION_STATUSES = ["PENDING", "ACCEPTED", "DECLINED", "EXPIRED", "COMPLETED", "CANCELLED"] as const;

export const createAssessmentInvitationSchema = z.object({
  assessmentId: z.uuid(msg("invalidChoice")),
  profileId: z.uuid(msg("invalidChoice")),
  deadlineDays: z.number(msg("invalidChoice")).int(msg("invalidChoice")).min(3, msg("invalidChoice")).max(30, msg("invalidChoice")).optional(),
  passingScore: z.number(msg("invalidChoice")).int(msg("invalidChoice")).min(0, msg("invalidChoice")).max(100, msg("invalidChoice")).nullable().optional(),
});
export type CreateAssessmentInvitation = z.input<typeof createAssessmentInvitationSchema>;

export const companyInvitationQuerySchema = z.object({
  assessmentId: z.uuid(msg("invalidChoice")).optional(),
  status: z.enum(ASSESSMENT_INVITATION_STATUSES, msg("invalidChoice")).optional(),
});

const dates = {
  createdAt: timestamp,
  acceptedAt: timestamp.nullable(),
  declinedAt: timestamp.nullable(),
  expiredAt: timestamp.nullable(),
  completedAt: timestamp.nullable(),
  cancelledAt: timestamp.nullable(),
};

/** An invitation as the company sees it. The candidate's name is null if they are no longer visible to the company. */
export const companyAssessmentInvitationSchema = z.object({
  id: z.uuid(),
  status: z.enum(ASSESSMENT_INVITATION_STATUSES),
  assessment: z.object({ id: z.uuid(), title: z.string() }),
  candidate: z.object({ profileId: z.uuid().nullable(), fullName: z.string().nullable() }),
  deadline: timestamp,
  passingScore: z.number().int().nullable(),
  ...dates,
});
export type CompanyAssessmentInvitation = z.infer<typeof companyAssessmentInvitationSchema>;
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
