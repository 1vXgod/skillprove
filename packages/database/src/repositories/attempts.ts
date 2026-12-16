import { cleanWrittenAnswer, orderForAttempt, writtenAnswerLength } from "@skillprove/assessment-engine";
import { SCORING_RETRY_AFTER_SECONDS, SUBMISSION_GRACE_SECONDS, WRITTEN_ANSWER_LIMITS } from "@skillprove/shared";
import type { Prisma, PrismaClient } from "../generated/prisma/client";
import { AttemptDataError } from "./attempt-errors";
import { isUniqueViolation } from "./candidate-errors";
import { skillName, skillWithNames, type SkillLocale } from "./skills";

/*
 * Candidates taking assessments (Milestone 7). Every query here selects question options and
 * prompts only: answer keys and explanations are never read, so they cannot leak into a
 * candidate response by mistake.
 */

/** Question types that hold only objective kinds (multiple choice, true/false, multiple select). */
const OBJECTIVE_TYPES = ["SINGLE_CHOICE", "MULTIPLE_CHOICE"] as const;
/** Question types that hold written kinds. Practical tasks are LONG_TEXT too, but never takeable. */
export const WRITTEN_TYPES: readonly string[] = ["SHORT_TEXT", "LONG_TEXT"];

/**
 * The server switch for written questions (Milestone 13, decided 2026-12-16): off until AI
 * evaluation and human review are built, so no written answer waits with nothing to evaluate it.
 * Read on every call, so tests and a restart with a new value take effect.
 */
export function writtenAnswersTakeable(): boolean {
  return process.env.WRITTEN_ANSWERS_TAKEABLE === "true";
}

const objectiveQuestion: Prisma.AssessmentQuestionWhereInput = { type: { in: [...OBJECTIVE_TYPES] } };
const takeableWrittenQuestion: Prisma.AssessmentQuestionWhereInput = {
  OR: [
    { type: "SHORT_TEXT", options: { path: ["kind"], equals: "short_answer" } },
    { type: "LONG_TEXT", options: { path: ["kind"], equals: "scenario" } },
  ],
};

/**
 * What a candidate may take: a published version of a public, undeleted assessment with a
 * published rubric and a time limit. Publishing has required a duration since Milestone 6; a
 * version without one (older data) is not takeable, so no attempt runs without a real time limit
 * (assessment integrity, item 2). Its questions are all objective, or, with the switch on, also
 * short answer or scenario questions in a company-owned assessment (decisions 1 and 2), whose
 * reviewers come from that company. Practical tasks are never takeable. Callers may override
 * `assessment` (invitations take invite-only assessments) but never the question rule.
 */
export function takeableVersion(): Prisma.AssessmentVersionWhereInput {
  const questions: Prisma.AssessmentVersionWhereInput = writtenAnswersTakeable()
    ? {
        questions: { some: {}, every: { OR: [objectiveQuestion, takeableWrittenQuestion] } },
        AND: [{ OR: [{ questions: { every: objectiveQuestion } }, { assessment: { ownerType: "COMPANY" } }] }],
      }
    : { questions: { some: {}, every: objectiveQuestion } };
  return {
    status: "PUBLISHED",
    durationMinutes: { not: null },
    assessment: { visibility: "PUBLIC", deletedAt: null },
    rubrics: { some: { publishedAt: { not: null } } },
    ...questions,
  };
}

/**
 * The deadline a candidate sees: the start plus the assessment's duration. Only takeable versions
 * start attempts, and they always have a duration; anything else is refused rather than given a
 * long default.
 */
export function attemptDeadline(startedAt: Date, version: { durationMinutes: number | null }): Date {
  if (!version.durationMinutes || version.durationMinutes <= 0) throw new Error("An attempt needs an assessment with a duration.");
  return new Date(startedAt.getTime() + version.durationMinutes * 60_000);
}

/*
 * `expires_at` stores the hard cutoff: the deadline plus the grace period. The database's
 * submission trigger refuses anything after it, so the grace period is enforced there too.
 * Candidates are shown the deadline itself, `expires_at` minus the grace period.
 */
const GRACE_MS = SUBMISSION_GRACE_SECONDS * 1000;
export const toCutoff = (deadline: Date) => new Date(deadline.getTime() + GRACE_MS);
const toDeadline = (cutoff: Date | null) => (cutoff ? new Date(cutoff.getTime() - GRACE_MS) : null);

/** Marks the candidate's attempts past their cutoff as expired. Done on read, since there is no background job. */
async function expireOverdueAttempts(db: PrismaClient | Prisma.TransactionClient, userId: string, attemptId?: string) {
  await db.assessmentAttempt.updateMany({
    where: { candidateUserId: userId, status: "IN_PROGRESS", expiresAt: { lte: new Date() }, ...(attemptId ? { id: attemptId } : {}) },
    data: { status: "EXPIRED" },
  });
}

/** Published, public, takeable assessments, with this candidate's attempt counts. */
export async function listTakeableAssessments(db: PrismaClient, userId: string, locale: SkillLocale) {
  await expireOverdueAttempts(db, userId);
  const versions = await db.assessmentVersion.findMany({
    where: takeableVersion(),
    orderBy: [{ publishedAt: "desc" }, { id: "asc" }],
    include: {
      assessment: { select: { ownerCompany: { select: { name: true } } } },
      questions: { select: { type: true } },
      skills: { orderBy: { weight: "desc" }, include: { skill: { include: skillWithNames(locale) } } },
      // Invited attempts are separate: they never use up or show as a public attempt.
      attempts: { where: { candidateUserId: userId, invitationId: null }, select: { id: true, status: true } },
      _count: { select: { questions: true } },
    },
  });

  return versions.map((v) => ({
    assessmentId: v.assessmentId,
    versionId: v.id,
    title: v.title,
    description: v.description,
    language: v.language,
    difficulty: v.difficulty,
    durationMinutes: v.durationMinutes,
    questionCount: v._count.questions,
    skills: v.skills.map((s) => ({ skillId: s.skillId, name: skillName(s.skill, locale) })),
    maxAttempts: v.maxAttempts,
    attemptsUsed: v.attempts.length,
    openAttemptId: v.attempts.find((a) => a.status === "IN_PROGRESS")?.id ?? null,
    writtenQuestionCount: v.questions.filter((q) => WRITTEN_TYPES.includes(q.type)).length,
    ownerCompanyName: v.assessment.ownerCompany?.name ?? null,
  }));
}

/**
 * Starts an attempt, or returns the one already in progress so a double tap or a retry never
 * uses up a second attempt. Requires a candidate profile. Every attempt, including expired and
 * abandoned ones, counts toward `maxAttempts`, so nobody can look at the questions and retake.
 * Attempts taken through a company invitation do not count; each invitation allows one of its own.
 */
export async function startAttempt(db: PrismaClient, userId: string, assessmentId: string): Promise<{ attemptId: string; created: boolean }> {
  await expireOverdueAttempts(db, userId);
  const version = await db.assessmentVersion.findFirst({
    where: { ...takeableVersion(), assessmentId },
    include: {
      rubrics: { where: { publishedAt: { not: null } }, orderBy: { version: "desc" }, take: 1, select: { id: true } },
      attempts: { where: { candidateUserId: userId }, orderBy: { attemptNumber: "desc" }, select: { id: true, status: true, attemptNumber: true, invitationId: true } },
    },
  });
  const rubric = version?.rubrics[0];
  if (!version || !rubric) throw new AttemptDataError("not_found");
  const publicAttempts = version.attempts.filter((a) => a.invitationId === null);

  // Verified scores belong on a candidate's profile, so one must exist before an attempt starts.
  const profile = await db.candidateProfile.findUnique({ where: { userId }, select: { id: true } });
  if (!profile) throw new AttemptDataError("profile_required");

  const open = publicAttempts.find((a) => a.status === "IN_PROGRESS");
  if (open) return { attemptId: open.id, created: false };
  if (publicAttempts.length >= version.maxAttempts) throw new AttemptDataError("attempts_exhausted");

  const startedAt = new Date();
  try {
    const attempt = await db.assessmentAttempt.create({
      data: {
        assessmentVersionId: version.id,
        rubricVersionId: rubric.id,
        candidateUserId: userId,
        attemptNumber: (version.attempts[0]?.attemptNumber ?? 0) + 1,
        startedAt,
        expiresAt: toCutoff(attemptDeadline(startedAt, version)),
      },
      select: { id: true },
    });
    return { attemptId: attempt.id, created: true };
  } catch (error) {
    // Two requests raced for the same attempt number: return whichever attempt won.
    if (!isUniqueViolation(error)) throw error;
    const winner = await db.assessmentAttempt.findFirst({
      where: { assessmentVersionId: version.id, candidateUserId: userId, status: "IN_PROGRESS", invitationId: null },
      select: { id: true },
    });
    if (!winner) throw error;
    return { attemptId: winner.id, created: false };
  }
}

type OptionsJson = { kind?: unknown; choices?: unknown; scenario?: unknown };

const optionsOf = (options: Prisma.JsonValue) =>
  (typeof options === "object" && options !== null && !Array.isArray(options) ? options : {}) as OptionsJson;

const WRITTEN_MAX_CHARS = { short_answer: WRITTEN_ANSWER_LIMITS.shortAnswerMaxChars, scenario: WRITTEN_ANSWER_LIMITS.scenarioMaxChars } as const;
const writtenKindOf = (options: Prisma.JsonValue) => {
  const kind = optionsOf(options).kind;
  return kind === "short_answer" || kind === "scenario" ? kind : null;
};

/** Builds the candidate's view of a question from its options and prompt alone. */
function toAttemptQuestion(row: { id: string; position: number; prompt: string; options: Prisma.JsonValue }) {
  const options = optionsOf(row.options);
  const choices = Array.isArray(options.choices)
    ? options.choices.map((c: { id?: unknown; text?: unknown }) => ({ id: String(c.id), text: String(c.text) }))
    : [];
  switch (options.kind) {
    case "multiple_choice":
    case "multiple_select":
      return { id: row.id, position: row.position, kind: options.kind, prompt: row.prompt, choices };
    case "true_false":
      return { id: row.id, position: row.position, kind: options.kind, prompt: row.prompt };
    // Written questions: what to answer and the length limit, never the expected criteria.
    case "short_answer":
      return { id: row.id, position: row.position, kind: options.kind, prompt: row.prompt, maxChars: WRITTEN_MAX_CHARS.short_answer };
    case "scenario":
      return { id: row.id, position: row.position, kind: options.kind, scenario: String(options.scenario ?? ""), prompt: row.prompt, maxChars: WRITTEN_MAX_CHARS.scenario };
    default:
      // Takeable versions hold only objective and written questions, so this means corrupted data.
      throw new Error(`Question ${row.id} cannot be taken.`);
  }
}

/** The candidate's own attempt, or null if it does not exist or belongs to someone else. */
export async function getCandidateAttempt(db: PrismaClient, userId: string, attemptId: string) {
  await expireOverdueAttempts(db, userId, attemptId);
  const attempt = await db.assessmentAttempt.findFirst({
    where: { id: attemptId, candidateUserId: userId },
    include: {
      invitation: { select: { id: true, company: { select: { name: true } } } },
      assessmentVersion: {
        select: {
          assessmentId: true,
          title: true,
          instructions: true,
          language: true,
          difficulty: true,
          maxAttempts: true,
          questions: { orderBy: { position: "asc" }, select: { id: true, position: true, prompt: true, options: true } },
        },
      },
    },
  });
  if (!attempt) return null;

  const v = attempt.assessmentVersion;
  return {
    id: attempt.id,
    assessmentId: v.assessmentId,
    title: v.title,
    instructions: v.instructions,
    language: v.language,
    difficulty: v.difficulty,
    status: attempt.status,
    attemptNumber: attempt.attemptNumber,
    maxAttempts: v.maxAttempts,
    startedAt: attempt.startedAt.toISOString(),
    expiresAt: toDeadline(attempt.expiresAt)?.toISOString() ?? null,
    submittedAt: attempt.submittedAt?.toISOString() ?? null,
    // So the app can say who invited the candidate and go back to the invitation.
    invitation: attempt.invitation ? { id: attempt.invitation.id, companyName: attempt.invitation.company.name } : null,
    // Questions are only needed, and only shown, while the attempt can still be answered. Their
    // order, and their choices' order, is this attempt's own (stable on reload).
    questions: attempt.status === "IN_PROGRESS" ? orderForAttempt(attempt.id, v.questions.map(toAttemptQuestion)) : [],
  };
}

/** The database's submission trigger reports these as plain errors; turn them into reasons. */
function fromSubmissionTrigger(error: unknown): AttemptDataError | null {
  const message = error instanceof Error ? error.message : "";
  if (message.includes("attempt has expired")) return new AttemptDataError("expired");
  if (message.includes("attempt is not in progress")) return new AttemptDataError("not_in_progress");
  return null;
}

/**
 * Stores the candidate's answers and closes the attempt, once. Only answers to this attempt's
 * own questions are kept; anything else in the request is dropped. Accepted until the hard
 * cutoff (deadline plus grace period). Nothing here scores: scoring reads the stored
 * submission later, so nothing a client sends can reach a score.
 *
 * Written answers are stored cleaned (`cleanWrittenAnswer`), which is the text the AI quotes from.
 * A blank one is dropped, so it counts as unanswered: 0, and never sent to the AI or a reviewer
 * (decision 13). Anything but text, or text over the question's limit, is refused, never shortened.
 */
export async function submitAttempt(
  db: PrismaClient,
  userId: string,
  attemptId: string,
  answers: Record<string, unknown>,
): Promise<{ submissionId: string; submittedAt: string }> {
  const attempt = await db.assessmentAttempt.findFirst({
    where: { id: attemptId, candidateUserId: userId },
    select: { status: true, expiresAt: true, assessmentVersion: { select: { questions: { select: { id: true, options: true } } } } },
  });
  if (!attempt) throw new AttemptDataError("not_found");
  if (attempt.status === "IN_PROGRESS" && attempt.expiresAt && attempt.expiresAt <= new Date()) {
    await expireOverdueAttempts(db, userId, attemptId);
    throw new AttemptDataError("expired");
  }
  if (attempt.status === "EXPIRED") throw new AttemptDataError("expired");
  if (attempt.status !== "IN_PROGRESS") throw new AttemptDataError("not_in_progress");

  const responses: Record<string, Prisma.InputJsonValue> = {};
  for (const question of attempt.assessmentVersion.questions) {
    if (!Object.hasOwn(answers, question.id)) continue;
    const value = answers[question.id];
    const writtenKind = writtenKindOf(question.options);
    if (!writtenKind) {
      // Objective: kept as sent; a wrong shape is scored as wrong.
      if (value !== undefined && value !== null) responses[question.id] = value as Prisma.InputJsonValue;
      continue;
    }
    if (typeof value !== "string") throw new AttemptDataError("invalid_answer", question.id);
    const text = cleanWrittenAnswer(value);
    if (writtenAnswerLength(text) > WRITTEN_MAX_CHARS[writtenKind]) throw new AttemptDataError("answer_too_long", question.id);
    if (text) responses[question.id] = text;
  }

  try {
    return await db.$transaction(async (tx) => {
      const submission = await tx.assessmentSubmission.create({
        data: { attemptId, responses: responses as Prisma.InputJsonObject },
        select: { id: true, submittedAt: true },
      });
      const closed = await tx.assessmentAttempt.updateMany({
        where: { id: attemptId, status: "IN_PROGRESS" },
        data: { status: "SUBMITTED", submittedAt: submission.submittedAt },
      });
      if (closed.count !== 1) throw new AttemptDataError("not_in_progress");
      return { submissionId: submission.id, submittedAt: submission.submittedAt.toISOString() };
    });
  } catch (error) {
    // A second submit racing the first hits the unique (attempt, revision) key.
    if (isUniqueViolation(error)) throw new AttemptDataError("not_in_progress");
    throw fromSubmissionTrigger(error) ?? error;
  }
}

/**
 * The candidate's result for a submitted attempt: overall and per-skill percentages only, never
 * which questions were right. `pending` while scoring runs, `failed` if it cannot be scored
 * automatically. `retryScoring` is true when a pending result is old enough that the scoring
 * run was probably lost; the caller then starts it again. Throws `not_found` for someone else's
 * attempt, `expired` and `not_submitted` for attempts that have no result.
 */
export async function getAttemptResult(db: PrismaClient, userId: string, attemptId: string, locale: SkillLocale) {
  await expireOverdueAttempts(db, userId, attemptId);
  const attempt = await db.assessmentAttempt.findFirst({
    where: { id: attemptId, candidateUserId: userId },
    select: {
      status: true,
      submittedAt: true,
      invitation: { select: { company: { select: { name: true } } } },
      submissions: { orderBy: { revision: "desc" }, take: 1, select: { responses: true } },
      assessmentVersion: { select: { questions: { select: { id: true, options: true } } } },
      evaluations: {
        where: { evaluatorType: "AUTOMATIC", supersedesEvaluationId: null, status: { in: ["COMPLETED", "FAILED"] } },
        select: {
          status: true,
          overallScore: true,
          completedAt: true,
          skillResults: { select: { questionCount: true, answeredCount: true, percent: true, skill: { include: skillWithNames(locale) } } },
        },
      },
    },
  });
  if (!attempt) throw new AttemptDataError("not_found");
  if (attempt.status === "EXPIRED") throw new AttemptDataError("expired");
  if (attempt.status !== "SUBMITTED" || !attempt.submittedAt) throw new AttemptDataError("not_submitted");

  const questions = attempt.assessmentVersion.questions;
  const writtenIds = questions.filter((q) => writtenKindOf(q.options)).map((q) => q.id);
  const responses = attempt.submissions[0]?.responses;
  const stored = typeof responses === "object" && responses !== null && !Array.isArray(responses) ? responses : {};
  const written = writtenIds.length > 0 ? { questionCount: writtenIds.length, answeredCount: writtenIds.filter((id) => Object.hasOwn(stored, id)).length } : null;
  // An attempt with only written questions has no automatic evaluation (Milestone 13).
  const needsAutomatic = questions.length > writtenIds.length;

  // A successful evaluation wins over a failed one, which only remains after a re-score.
  const evaluation = attempt.evaluations.find((e) => e.status === "COMPLETED") ?? attempt.evaluations[0] ?? null;
  const automaticPending = needsAutomatic && !evaluation;
  type State = "pending" | "scored" | "failed" | "awaitingReview";
  let state: State = evaluation ? (evaluation.status === "COMPLETED" ? "scored" : "failed") : "pending";
  // Written answers: nothing is shown until they are evaluated and reviewed, whatever the objective
  // part says. Its verified scores may already be on the Skill Passport (decision 4).
  if (written && state !== "failed") state = "awaitingReview";
  const scored = state === "scored" ? evaluation : null;

  return {
    result: {
      attemptId,
      state,
      submittedAt: attempt.submittedAt.toISOString(),
      scoredAt: scored?.completedAt?.toISOString() ?? null,
      questionCount: questions.length,
      // A completed evaluation always has an overall score; the database requires one.
      percent: scored ? Number(scored.overallScore) : null,
      skills: (scored?.skillResults ?? [])
        .map((r) => ({
          skillId: r.skill.id,
          name: skillName(r.skill, locale),
          questionCount: r.questionCount,
          answeredCount: r.answeredCount,
          percent: Number(r.percent),
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
      written,
      companyName: attempt.invitation?.company.name ?? null,
    },
    retryScoring: automaticPending && Date.now() - attempt.submittedAt.getTime() >= SCORING_RETRY_AFTER_SECONDS * 1000,
  };
}
