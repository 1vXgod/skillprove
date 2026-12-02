import { skillMedal, verifiedSkillLevel, type DifficultyLevel, type SkillMedal } from "@skillprove/shared";
import type { Prisma, PrismaClient } from "../generated/prisma/client";
import type { CompanyRole } from "../generated/prisma/enums";
import { attemptDeadline, takeableVersion, toCutoff } from "./attempts";

/**
 * Assessment invitations and saved candidates (Milestone 12, decided 2026-12-01).
 *
 * - Owners, admins and recruiters of a verified company invite a discoverable candidate to one of
 *   the company's published assessments: a deadline of 3 to 30 days (14 by default) and an
 *   optional passing score. One open invitation per candidate and assessment; 30 days after a
 *   decline, 7 after an expiry; at most 30 per company per 24 hours.
 * - Accepting records exactly what the candidate was told the company will see.
 * - Expiry is lazy: every read, accept and start first expires invitations past their deadline,
 *   so no scheduled job is needed. An attempt cannot start after the deadline, and its own time
 *   limit never runs past it.
 * - When the invited attempt is scored, its result (overall score, pass or fail, and the level and
 *   medal for each of the assessment's skills) is frozen on the invitation. The company reads only
 *   these values, so a later retake outside the invitation never changes what it sees.
 * - Saved candidates are private to the company; nothing here notifies the candidate.
 *
 * The database enforces the same rules (migration 20261205100000_assessment_invitations); this
 * module checks the common cases first, with clearer errors.
 */

export type InvitationErrorReason =
  | "forbidden"
  | "not_found"
  | "company"
  | "assessment"
  | "candidate"
  | "deadline"
  | "duplicate"
  | "wait"
  | "limit"
  | "expired"
  | "final"
  | "profile_required";

export class InvitationError extends Error {
  constructor(readonly reason: InvitationErrorReason) {
    super(reason);
    this.name = "InvitationError";
  }
}

export const INVITATION_DEADLINE_DEFAULT_DAYS = 14;
export const INVITATION_DEADLINE_MIN_DAYS = 3;
export const INVITATION_DEADLINE_MAX_DAYS = 30;

const RECRUIT_ROLES: readonly CompanyRole[] = ["OWNER", "ADMIN", "RECRUITER"];
const OPEN = ["PENDING", "ACCEPTED"] as const;

/** One skill the assessment covers. Confidence below 50 (or no verified score yet) is "pending", with no level or medal. */
export type FrozenSkillResult =
  | { skillId: string; status: "verified"; level: DifficultyLevel; medal: SkillMedal | null }
  | { skillId: string; status: "pending"; level: null; medal: null };

const select = {
  id: true,
  companyId: true,
  assessmentId: true,
  assessmentVersionId: true,
  candidateUserId: true,
  invitedById: true,
  status: true,
  deadline: true,
  passingScore: true,
  consentShown: true,
  resultScore: true,
  resultPassed: true,
  resultSkills: true,
  createdAt: true,
  acceptedAt: true,
  declinedAt: true,
  expiredAt: true,
  completedAt: true,
} satisfies Prisma.AssessmentInvitationSelect;
export type AssessmentInvitationRecord = Prisma.AssessmentInvitationGetPayload<{ select: typeof select }>;

type Db = PrismaClient | Prisma.TransactionClient;

/** Maps the database's own refusals (same rules) to the reasons above. */
function fromDatabase(error: unknown): InvitationError | null {
  if (!(error instanceof Error)) return null;
  const prefixes: [string, InvitationErrorReason][] = [
    ["invitation_company", "company"],
    ["invitation_assessment", "assessment"],
    ["invitation_candidate", "candidate"],
    ["invitation_deadline", "deadline"],
    ["invitation_wait", "wait"],
    ["invitation_limit", "limit"],
    ["invitation_final", "final"],
    ["attempt_invitation_deadline", "expired"],
    ["assessment_invitations_one_open", "duplicate"],
  ];
  const match = prefixes.find(([prefix]) => error.message.includes(prefix));
  if (match) return new InvitationError(match[1]);
  // The one-open index reports itself as a unique violation on its columns.
  if ("code" in error && (error as { code?: string }).code === "P2002") return new InvitationError("duplicate");
  return null;
}

async function requireRecruiter(db: Db, userId: string, companyId: string) {
  const member = await db.companyMember.findUnique({ where: { companyId_userId: { companyId, userId } }, select: { role: true, status: true } });
  if (!member || member.status !== "ACTIVE" || !RECRUIT_ROLES.includes(member.role)) throw new InvitationError("forbidden");
}

function audit(db: Db, actorId: string, companyId: string, action: string, invitationId: string) {
  // IDs only.
  return db.auditLog.create({ data: { action, actorType: "USER", actorId, companyId, targetType: "assessment_invitation", targetId: invitationId, metadata: {} } });
}

/**
 * Expires open invitations past their deadline, among those `where` selects. An accepted
 * invitation whose attempt was already submitted is left for scoring to complete.
 */
export async function expireInvitations(db: Db, where: Prisma.AssessmentInvitationWhereInput, now = new Date()) {
  await db.assessmentInvitation.updateMany({
    where: {
      ...where,
      deadline: { lte: now },
      OR: [{ status: "PENDING" }, { status: "ACCEPTED", OR: [{ attempt: { is: null } }, { attempt: { submittedAt: null } }] }],
    },
    data: { status: "EXPIRED", expiredAt: now },
  });
}

/** Company: invite a candidate to the latest published version of one of its assessments. */
export async function createAssessmentInvitation(
  db: PrismaClient,
  actorUserId: string,
  companyId: string,
  input: { assessmentId: string; candidateUserId: string; deadlineDays?: number; passingScore?: number | null },
  now = new Date(),
): Promise<AssessmentInvitationRecord> {
  const days = input.deadlineDays ?? INVITATION_DEADLINE_DEFAULT_DAYS;
  if (!Number.isInteger(days) || days < INVITATION_DEADLINE_MIN_DAYS || days > INVITATION_DEADLINE_MAX_DAYS) throw new InvitationError("deadline");
  try {
    return await db.$transaction(async (tx) => {
      await requireRecruiter(tx, actorUserId, companyId);
      const version = await tx.assessmentVersion.findFirst({
        where: { assessmentId: input.assessmentId, status: "PUBLISHED", assessment: { ownerCompanyId: companyId, deletedAt: null } },
        orderBy: { version: "desc" },
        select: { id: true },
      });
      if (!version) throw new InvitationError("assessment");
      // Expired ones first, so an invitation past its deadline does not count as open.
      await expireInvitations(tx, { assessmentId: input.assessmentId, candidateUserId: input.candidateUserId }, now);
      const invitation = await tx.assessmentInvitation.create({
        data: {
          companyId,
          assessmentId: input.assessmentId,
          assessmentVersionId: version.id,
          candidateUserId: input.candidateUserId,
          invitedById: actorUserId,
          deadline: new Date(now.getTime() + days * 86_400_000),
          passingScore: input.passingScore ?? null,
          createdAt: now,
        },
        select,
      });
      await audit(tx, actorUserId, companyId, "assessment_invitation.created", invitation.id);
      return invitation;
    });
  } catch (error) {
    throw fromDatabase(error) ?? error;
  }
}

/** Candidate: their invitations, newest first, after expiring those past their deadline. */
export async function listCandidateInvitations(db: PrismaClient, candidateUserId: string, now = new Date()): Promise<AssessmentInvitationRecord[]> {
  await expireInvitations(db, { candidateUserId }, now);
  return db.assessmentInvitation.findMany({ where: { candidateUserId }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select });
}

/** Company: its invitations (optionally for one assessment), newest first, after expiring overdue ones. */
export async function listCompanyInvitations(db: PrismaClient, companyId: string, options: { assessmentId?: string } = {}, now = new Date()): Promise<AssessmentInvitationRecord[]> {
  const where = { companyId, ...(options.assessmentId ? { assessmentId: options.assessmentId } : {}) };
  await expireInvitations(db, where, now);
  return db.assessmentInvitation.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select });
}

/** Candidate: one of their invitations, expired first if overdue. Null if it is not theirs. */
export async function getCandidateInvitation(db: PrismaClient, candidateUserId: string, invitationId: string, now = new Date()): Promise<AssessmentInvitationRecord | null> {
  await expireInvitations(db, { id: invitationId, candidateUserId }, now);
  return db.assessmentInvitation.findFirst({ where: { id: invitationId, candidateUserId }, select });
}

async function openForCandidate(tx: Prisma.TransactionClient, candidateUserId: string, invitationId: string, now: Date) {
  await expireInvitations(tx, { id: invitationId, candidateUserId }, now);
  const invitation = await tx.assessmentInvitation.findFirst({ where: { id: invitationId, candidateUserId }, select });
  if (!invitation) throw new InvitationError("not_found");
  if (invitation.status === "EXPIRED") throw new InvitationError("expired");
  return invitation;
}

/** Candidate: accept a pending invitation, recording exactly what they were shown the company will see. */
export async function acceptAssessmentInvitation(db: PrismaClient, candidateUserId: string, invitationId: string, consentShown: Prisma.InputJsonObject, now = new Date()): Promise<AssessmentInvitationRecord> {
  return db.$transaction(async (tx) => {
    const invitation = await openForCandidate(tx, candidateUserId, invitationId, now);
    if (invitation.status !== "PENDING") throw new InvitationError("final");
    return tx.assessmentInvitation.update({ where: { id: invitation.id }, data: { status: "ACCEPTED", acceptedAt: now, consentShown }, select });
  });
}

/** Candidate: decline a pending invitation. Final; the company may invite again after 30 days. */
export async function declineAssessmentInvitation(db: PrismaClient, candidateUserId: string, invitationId: string, now = new Date()): Promise<AssessmentInvitationRecord> {
  return db.$transaction(async (tx) => {
    const invitation = await openForCandidate(tx, candidateUserId, invitationId, now);
    if (invitation.status !== "PENDING") throw new InvitationError("final");
    return tx.assessmentInvitation.update({ where: { id: invitation.id }, data: { status: "DECLINED", declinedAt: now }, select });
  });
}

/**
 * Candidate: start (or return) the one attempt for an accepted invitation, before its deadline.
 * Its time limit is the assessment's, but never past the invitation's deadline.
 */
export async function startInvitedAttempt(db: PrismaClient, candidateUserId: string, invitationId: string, now = new Date()): Promise<{ attemptId: string; created: boolean }> {
  try {
    return await db.$transaction(async (tx) => {
      const invitation = await openForCandidate(tx, candidateUserId, invitationId, now);
      if (invitation.status !== "ACCEPTED") throw new InvitationError("final");
      const existing = await tx.assessmentAttempt.findUnique({ where: { invitationId: invitation.id }, select: { id: true, status: true } });
      if (existing) {
        if (existing.status === "IN_PROGRESS") return { attemptId: existing.id, created: false };
        throw new InvitationError("final");
      }
      const profile = await tx.candidateProfile.findUnique({ where: { userId: candidateUserId }, select: { id: true } });
      if (!profile) throw new InvitationError("profile_required");
      // Invite-only assessments are takeable through an invitation; otherwise the same rules apply.
      const version = await tx.assessmentVersion.findFirst({
        where: { ...takeableVersion, assessment: { deletedAt: null }, id: invitation.assessmentVersionId },
        include: {
          rubrics: { where: { publishedAt: { not: null } }, orderBy: { version: "desc" }, take: 1, select: { id: true } },
          // Only for numbering: an invited attempt is its own, outside the assessment's maxAttempts.
          attempts: { where: { candidateUserId }, orderBy: { attemptNumber: "desc" }, take: 1, select: { attemptNumber: true } },
        },
      });
      const rubric = version?.rubrics[0];
      if (!version || !rubric) throw new InvitationError("assessment");
      const ownLimit = toCutoff(attemptDeadline(now, version));
      const attempt = await tx.assessmentAttempt.create({
        data: {
          assessmentVersionId: version.id,
          rubricVersionId: rubric.id,
          candidateUserId,
          attemptNumber: (version.attempts[0]?.attemptNumber ?? 0) + 1,
          startedAt: now,
          expiresAt: ownLimit < invitation.deadline ? ownLimit : invitation.deadline,
          invitationId: invitation.id,
        },
        select: { id: true },
      });
      return { attemptId: attempt.id, created: true };
    });
  } catch (error) {
    throw fromDatabase(error) ?? error;
  }
}

/**
 * One entry per skill the assessment covers, in its order. A skill whose verified confidence is below
 * 50, or that has no verified score, is "pending" with no level or medal.
 */
export function frozenSkillResults(skillIds: string[], scores: { skillId: string; score: number; confidence: number }[]): FrozenSkillResult[] {
  const bySkill = new Map(scores.map((s) => [s.skillId, s]));
  return skillIds.map((skillId) => {
    const s = bySkill.get(skillId);
    const level = s ? verifiedSkillLevel(s.score, s.confidence) : null;
    return s && level ? { skillId, status: "verified", level, medal: skillMedal(s.score, s.confidence) } : { skillId, status: "pending", level: null, medal: null };
  });
}

/**
 * Called by scoring, in its transaction, once an invited attempt is evaluated: freezes the result on
 * the invitation and completes it. The level and medal are those of the candidate's verified score
 * right after this attempt was counted. Does nothing for attempts without an accepted invitation.
 */
export async function freezeInvitationResult(tx: Prisma.TransactionClient, attemptId: string, overallScore: number, now = new Date()) {
  const attempt = await tx.assessmentAttempt.findUnique({
    where: { id: attemptId },
    select: { candidateUserId: true, invitation: { select: { id: true, status: true, passingScore: true } }, assessmentVersion: { select: { skills: { select: { skillId: true } } } } },
  });
  const invitation = attempt?.invitation;
  if (!attempt || !invitation || invitation.status !== "ACCEPTED") return;
  const skillIds = attempt.assessmentVersion.skills.map((s) => s.skillId);
  const scores = await tx.verifiedSkillScore.findMany({ where: { userId: attempt.candidateUserId, skillId: { in: skillIds } }, select: { skillId: true, score: true, confidence: true } });
  const resultSkills = frozenSkillResults(skillIds, scores.map((s) => ({ skillId: s.skillId, score: Number(s.score), confidence: Number(s.confidence) })));
  await tx.assessmentInvitation.update({
    where: { id: invitation.id },
    data: {
      status: "COMPLETED",
      completedAt: now,
      resultScore: overallScore,
      resultPassed: invitation.passingScore === null ? null : overallScore >= invitation.passingScore,
      resultSkills: resultSkills as unknown as Prisma.InputJsonArray,
    },
  });
}

// ---------------------------------------------------------------------------
// Saved candidates: private to the company; the candidate is never told.
// ---------------------------------------------------------------------------

export async function saveCandidate(db: PrismaClient, actorUserId: string, companyId: string, candidateUserId: string, now = new Date()) {
  await requireRecruiter(db, actorUserId, companyId);
  try {
    await db.savedCandidate.upsert({
      where: { companyId_candidateUserId: { companyId, candidateUserId } },
      create: { companyId, candidateUserId, savedById: actorUserId, createdAt: now },
      update: {},
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes("saved_candidate_company")) throw new InvitationError("company");
    throw error;
  }
}

export async function unsaveCandidate(db: PrismaClient, actorUserId: string, companyId: string, candidateUserId: string) {
  await requireRecruiter(db, actorUserId, companyId);
  await db.savedCandidate.deleteMany({ where: { companyId, candidateUserId } });
}

/** The company's saved candidates, newest first: IDs only; their profiles are read through getCandidateView. */
export async function listSavedCandidates(db: PrismaClient, actorUserId: string, companyId: string) {
  await requireRecruiter(db, actorUserId, companyId);
  return db.savedCandidate.findMany({ where: { companyId }, orderBy: { createdAt: "desc" }, select: { candidateUserId: true, createdAt: true } });
}

export { OPEN as OPEN_INVITATION_STATUSES };
