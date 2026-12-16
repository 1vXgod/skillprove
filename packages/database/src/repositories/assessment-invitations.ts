import { INVITATION_DEADLINE_DEFAULT_DAYS, INVITATION_DEADLINE_MAX_DAYS, INVITATION_DEADLINE_MIN_DAYS } from "@skillprove/shared";
import { skillMedal, verifiedSkillLevel, type DifficultyLevel, type SkillMedal } from "@skillprove/shared";
import { Prisma, type PrismaClient } from "../generated/prisma/client";
import type { CompanyRole } from "../generated/prisma/enums";
import { attemptDeadline, takeableVersion, toCutoff, WRITTEN_TYPES } from "./attempts";
import { MEMBER_STATUSES_NOT_CANDIDATES } from "./candidate-discovery";
import { skillName, skillWithNames, type SkillLocale } from "./skills";

/**
 * Assessment invitations and saved candidates (Milestone 12, decided 2026-12-01).
 *
 * - Owners, admins and recruiters of a verified company invite a discoverable candidate (never one
 *   of the company's own active or suspended members) to one of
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
 * - The company may cancel a pending invitation (final; no wait follows, but it counts toward the
 *   30 per day). Saved candidates live in candidate-discovery.ts.
 * - In-app notifications, IDs only: the candidate on a new invitation and on a cancel; the
 *   company's owners, admins and recruiters on accept, decline and expiry (once, in the same
 *   transaction as the change).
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
  | "not_accepted"
  | "profile_required";

export class InvitationError extends Error {
  constructor(
    readonly reason: InvitationErrorReason,
    /** For "wait": when inviting again becomes possible. */
    readonly waitUntil?: Date,
  ) {
    super(reason);
    this.name = "InvitationError";
  }
}

export { INVITATION_DEADLINE_DEFAULT_DAYS, INVITATION_DEADLINE_MAX_DAYS, INVITATION_DEADLINE_MIN_DAYS };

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
  cancelledAt: true,
  attempt: { select: { id: true, status: true } },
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

type Notify =
  | "assessmentInvitationReceived"
  | "assessmentInvitationCancelled"
  | "assessmentInvitationAccepted"
  | "assessmentInvitationDeclined"
  | "assessmentInvitationExpired"
  | "assessmentInvitationCompleted";

/** The candidate's notification: IDs only. */
function notifyCandidate(db: Db, candidateUserId: string, template: Notify, invitationId: string) {
  return db.notification.create({ data: { userId: candidateUserId, type: "ASSESSMENT_INVITATION", template: `notifications.${template}`, payload: { invitationId } } });
}

/** The company's active owners, admins and recruiters: IDs only. */
async function notifyCompany(db: Db, companyId: string, template: Notify, invitationIds: string[]) {
  if (invitationIds.length === 0) return;
  const members = await db.companyMember.findMany({ where: { companyId, status: "ACTIVE", role: { in: [...RECRUIT_ROLES] } }, select: { userId: true } });
  if (members.length === 0) return;
  await db.notification.createMany({
    data: invitationIds.flatMap((invitationId) =>
      members.map(({ userId }) => ({ userId, type: "ASSESSMENT_INVITATION" as const, template: `notifications.${template}`, payload: { companyId, invitationId } })),
    ),
  });
}

export interface InvitationScope {
  id?: string;
  candidateUserId?: string;
  companyId?: string;
  assessmentId?: string;
}

/**
 * Expires open invitations past their deadline, among those the scope selects, and notifies each
 * company once. An accepted invitation whose attempt was already submitted is left for scoring to
 * complete. One UPDATE ... RETURNING: when two requests expire the same invitation at once, the
 * second sees it already EXPIRED and returns nothing, so the company is notified exactly once.
 */
export async function expireInvitations(db: Db, scope: InvitationScope, now = new Date()) {
  const run = async (tx: Prisma.TransactionClient) => {
    const filters = [
      scope.id ? Prisma.sql`AND i."id" = ${scope.id}::uuid` : Prisma.empty,
      scope.candidateUserId ? Prisma.sql`AND i."candidate_user_id" = ${scope.candidateUserId}::uuid` : Prisma.empty,
      scope.companyId ? Prisma.sql`AND i."company_id" = ${scope.companyId}::uuid` : Prisma.empty,
      scope.assessmentId ? Prisma.sql`AND i."assessment_id" = ${scope.assessmentId}::uuid` : Prisma.empty,
    ];
    const expired = await tx.$queryRaw<{ id: string; company_id: string }[]>`
      UPDATE "assessment_invitations" i SET "status" = 'EXPIRED', "expired_at" = ${now}
      WHERE i."deadline" <= ${now} ${Prisma.join(filters, " ")}
        AND (i."status" = 'PENDING' OR (i."status" = 'ACCEPTED' AND NOT EXISTS (
          SELECT 1 FROM "assessment_attempts" a WHERE a."invitation_id" = i."id" AND a."submitted_at" IS NOT NULL)))
      RETURNING i."id", i."company_id"`;
    const byCompany = new Map<string, string[]>();
    for (const row of expired) byCompany.set(row.company_id, [...(byCompany.get(row.company_id) ?? []), row.id]);
    for (const [companyId, ids] of byCompany) await notifyCompany(tx, companyId, "assessmentInvitationExpired", ids);
    return expired.length;
  };
  return "$transaction" in db ? (db as PrismaClient).$transaction(run) : run(db as Prisma.TransactionClient);
}

/** When the latest wait ends (30 days after a decline, 7 after an expiry), or null if there is none now. */
async function waitEnds(tx: Prisma.TransactionClient, assessmentId: string, candidateUserId: string, now: Date): Promise<Date | null> {
  const recent = await tx.assessmentInvitation.findMany({
    where: {
      assessmentId,
      candidateUserId,
      OR: [
        { status: "DECLINED", declinedAt: { gt: new Date(now.getTime() - 30 * 86_400_000) } },
        { status: "EXPIRED", expiredAt: { gt: new Date(now.getTime() - 7 * 86_400_000) } },
      ],
    },
    select: { status: true, declinedAt: true, expiredAt: true },
  });
  const ends = recent.map((r) => (r.status === "DECLINED" ? r.declinedAt!.getTime() + 30 * 86_400_000 : r.expiredAt!.getTime() + 7 * 86_400_000));
  return ends.length > 0 ? new Date(Math.max(...ends)) : null;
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
  // Expired ones first, in their own transaction, so an invitation past its deadline does not count
  // as open, and its expiry (with the company's notification) stays even if this invitation is refused.
  await expireInvitations(db, { assessmentId: input.assessmentId, candidateUserId: input.candidateUserId }, now);
  try {
    return await db.$transaction(async (tx) => {
      await requireRecruiter(tx, actorUserId, companyId);
      const version = await tx.assessmentVersion.findFirst({
        // The same rule as taking it (questions, time limit, rubric, the written-answers switch), so no
        // candidate accepts an invitation they cannot start. Invite-only assessments included.
        where: { ...takeableVersion(), assessmentId: input.assessmentId, assessment: { ownerCompanyId: companyId, deletedAt: null } },
        orderBy: { version: "desc" },
        select: { id: true },
      });
      if (!version) throw new InvitationError("assessment");
      // Never one of the company's own members (active or suspended); the database checks this again.
      const member = await tx.companyMember.findFirst({
        where: { companyId, userId: input.candidateUserId, status: { in: [...MEMBER_STATUSES_NOT_CANDIDATES] } },
        select: { id: true },
      });
      if (member) throw new InvitationError("candidate");
      // The waits, checked here to say when they end; the database checks them again.
      const waitUntil = await waitEnds(tx, input.assessmentId, input.candidateUserId, now);
      if (waitUntil) throw new InvitationError("wait", waitUntil);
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
      await notifyCandidate(tx, input.candidateUserId, "assessmentInvitationReceived", invitation.id);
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

/** Company: its invitations (optionally for one assessment or status), newest first, after expiring overdue ones. Recruiting roles only. */
export async function listCompanyInvitations(
  db: PrismaClient,
  actorUserId: string,
  companyId: string,
  options: { assessmentId?: string; status?: AssessmentInvitationRecord["status"]; candidateUserId?: string } = {},
  now = new Date(),
): Promise<AssessmentInvitationRecord[]> {
  await requireRecruiter(db, actorUserId, companyId);
  await expireInvitations(db, { companyId, assessmentId: options.assessmentId }, now);
  return db.assessmentInvitation.findMany({
    where: { companyId, ...(options.assessmentId ? { assessmentId: options.assessmentId } : {}), ...(options.status ? { status: options.status } : {}), ...(options.candidateUserId ? { candidateUserId: options.candidateUserId } : {}) },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 500,
    select,
  });
}

/** Company: one of its invitations, after expiring it if overdue; null if it is not the company's. Recruiting roles only. */
export async function getCompanyInvitation(db: PrismaClient, actorUserId: string, companyId: string, invitationId: string, now = new Date()): Promise<AssessmentInvitationRecord | null> {
  await requireRecruiter(db, actorUserId, companyId);
  await expireInvitations(db, { id: invitationId, companyId }, now);
  return db.assessmentInvitation.findFirst({ where: { id: invitationId, companyId }, select });
}

/**
 * Audits that a company member read an invitation's result: IDs only, never shown to the
 * candidate. At most one entry per person, invitation and UTC day; a lock on that triple keeps two
 * reads at the same moment from both writing one.
 */
export async function auditInvitationResultRead(db: PrismaClient, actorUserId: string, companyId: string, invitationId: string, now = new Date()) {
  const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`invitation_result_read:${actorUserId}:${invitationId}`}))`;
    const already = await tx.auditLog.findFirst({
      where: { action: "assessment_invitation.result_viewed", actorId: actorUserId, targetId: invitationId, createdAt: { gte: dayStart, lt: new Date(dayStart.getTime() + 86_400_000) } },
      select: { id: true },
    });
    if (!already) {
      await tx.auditLog.create({
        data: { action: "assessment_invitation.result_viewed", actorType: "USER", actorId: actorUserId, companyId, targetType: "assessment_invitation", targetId: invitationId, metadata: {}, createdAt: now },
      });
    }
  });
}

/**
 * Company: cancel one of its pending invitations. Final, with its date; no wait follows, but it
 * still counts toward the 30 per day. The candidate is notified. Audited (IDs only).
 */
export async function cancelAssessmentInvitation(db: PrismaClient, actorUserId: string, companyId: string, invitationId: string, now = new Date()): Promise<AssessmentInvitationRecord> {
  await expireInvitations(db, { id: invitationId, companyId }, now);
  try {
    return await db.$transaction(async (tx) => {
      await requireRecruiter(tx, actorUserId, companyId);
      await expireInvitations(tx, { id: invitationId, companyId }, now);
      const invitation = await tx.assessmentInvitation.findFirst({ where: { id: invitationId, companyId }, select });
      if (!invitation) throw new InvitationError("not_found");
      if (invitation.status === "EXPIRED") throw new InvitationError("expired");
      if (invitation.status !== "PENDING") throw new InvitationError("final");
      const cancelled = await tx.assessmentInvitation.update({ where: { id: invitation.id }, data: { status: "CANCELLED", cancelledAt: now }, select });
      await audit(tx, actorUserId, companyId, "assessment_invitation.cancelled", invitation.id);
      await notifyCandidate(tx, invitation.candidateUserId, "assessmentInvitationCancelled", invitation.id);
      return cancelled;
    });
  } catch (error) {
    throw fromDatabase(error) ?? error;
  }
}

/** Candidate: one of their invitations, expired first if overdue. Null if it is not theirs. */
export async function getCandidateInvitation(db: PrismaClient, candidateUserId: string, invitationId: string, now = new Date()): Promise<AssessmentInvitationRecord | null> {
  await expireInvitations(db, { id: invitationId, candidateUserId }, now);
  return db.assessmentInvitation.findFirst({ where: { id: invitationId, candidateUserId }, select });
}

/**
 * Inside the caller's transaction. Each caller has already expired overdue invitations in their own
 * transaction, so that expiry stays when this one is refused; expiring again here only covers a
 * deadline passed in between.
 */
async function openForCandidate(tx: Prisma.TransactionClient, candidateUserId: string, invitationId: string, now: Date) {
  await expireInvitations(tx, { id: invitationId, candidateUserId }, now);
  const invitation = await tx.assessmentInvitation.findFirst({ where: { id: invitationId, candidateUserId }, select });
  if (!invitation) throw new InvitationError("not_found");
  if (invitation.status === "EXPIRED") throw new InvitationError("expired");
  return invitation;
}

/** Candidate: accept a pending invitation, recording exactly what they were shown the company will see. */
export async function acceptAssessmentInvitation(db: PrismaClient, candidateUserId: string, invitationId: string, consentShown: Prisma.InputJsonObject, now = new Date()): Promise<AssessmentInvitationRecord> {
  await expireInvitations(db, { id: invitationId, candidateUserId }, now);
  return db.$transaction(async (tx) => {
    const invitation = await openForCandidate(tx, candidateUserId, invitationId, now);
    if (invitation.status !== "PENDING") throw new InvitationError("final");
    const accepted = await tx.assessmentInvitation.update({ where: { id: invitation.id }, data: { status: "ACCEPTED", acceptedAt: now, consentShown }, select });
    await notifyCompany(tx, invitation.companyId, "assessmentInvitationAccepted", [invitation.id]);
    return accepted;
  });
}

/** Candidate: decline a pending invitation. Final; the company may invite again after 30 days. */
export async function declineAssessmentInvitation(db: PrismaClient, candidateUserId: string, invitationId: string, now = new Date()): Promise<AssessmentInvitationRecord> {
  await expireInvitations(db, { id: invitationId, candidateUserId }, now);
  return db.$transaction(async (tx) => {
    const invitation = await openForCandidate(tx, candidateUserId, invitationId, now);
    if (invitation.status !== "PENDING") throw new InvitationError("final");
    const declined = await tx.assessmentInvitation.update({ where: { id: invitation.id }, data: { status: "DECLINED", declinedAt: now }, select });
    await notifyCompany(tx, invitation.companyId, "assessmentInvitationDeclined", [invitation.id]);
    return declined;
  });
}

/**
 * Candidate: start (or return) the one attempt for an accepted invitation, before its deadline.
 * Its time limit is the assessment's, but never past the invitation's deadline.
 */
export async function startInvitedAttempt(db: PrismaClient, candidateUserId: string, invitationId: string, now = new Date()): Promise<{ attemptId: string; created: boolean }> {
  await expireInvitations(db, { id: invitationId, candidateUserId }, now);
  try {
    return await db.$transaction(async (tx) => {
      const invitation = await openForCandidate(tx, candidateUserId, invitationId, now);
      if (invitation.status === "PENDING") throw new InvitationError("not_accepted");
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
        where: { ...takeableVersion(), assessment: { deletedAt: null }, id: invitation.assessmentVersionId },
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
  const companyId = (await tx.assessmentInvitation.findUniqueOrThrow({ where: { id: invitation.id }, select: { companyId: true } })).companyId;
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
  // Once: the invitation is final from here, so this never runs again for it.
  await notifyCompany(tx, companyId, "assessmentInvitationCompleted", [invitation.id]);
}

export { OPEN as OPEN_INVITATION_STATUSES };

/**
 * What screens show next to invitations, by invitation ID: the company, the assessment title and
 * its skills, and how the test is run (question count and time limit), which the accept preview
 * and the company's "how this score was produced" note both state.
 */
export async function loadInvitationDetails(db: PrismaClient, invitations: Pick<AssessmentInvitationRecord, "id" | "companyId" | "assessmentVersionId">[], locale: SkillLocale) {
  const [companies, versions] = await Promise.all([
    db.company.findMany({ where: { id: { in: [...new Set(invitations.map((i) => i.companyId))] } }, select: { id: true, name: true, slug: true } }),
    db.assessmentVersion.findMany({
      where: { id: { in: [...new Set(invitations.map((i) => i.assessmentVersionId))] } },
      select: {
        id: true,
        title: true,
        durationMinutes: true,
        questions: { select: { type: true } },
        skills: { orderBy: [{ weight: "desc" }, { skillId: "asc" }], select: { skillId: true, skill: { include: skillWithNames(locale) } } },
      },
    }),
  ]);
  const company = new Map(companies.map((c) => [c.id, c]));
  const version = new Map(
    versions.map((v) => [
      v.id,
      {
        title: v.title,
        skills: v.skills.map((s) => ({ skillId: s.skillId, name: skillName(s.skill, locale) })),
        conditions: {
          questionCount: v.questions.length,
          durationMinutes: v.durationMinutes,
          writtenQuestionCount: v.questions.filter((q) => WRITTEN_TYPES.includes(q.type)).length,
        },
      },
    ]),
  );
  return new Map(invitations.map((i) => [i.id, { company: company.get(i.companyId)!, assessment: version.get(i.assessmentVersionId)! }]));
}
