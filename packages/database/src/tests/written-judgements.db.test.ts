import { encodeQuestion } from "@skillprove/assessment-engine";
import { questionContentSchema } from "@skillprove/validation";
import { describe, expect, it } from "vitest";
import type { Prisma } from "../generated/prisma/client";
import type { QuestionRow } from "../repositories/assessments";
import { recordVerifiedSkillScore } from "../repositories/verified-skill-scores";
import { createCandidate, createSkill, createUser, hasNoTestDatabase, useTestDatabase } from "./support";

/**
 * Written answer judgements (Milestone 13, slice 1; migration 20261217100000_written_answer_judgements):
 * who may write them and for which answers, completeness on completion, immutability, one AI
 * evaluation per attempt, and that only automatic evaluations feed verified scores (decision 4).
 */
describe.skipIf(hasNoTestDatabase)("written answer judgements", () => {
  const db = useTestDatabase();

  /**
   * A published version with one objective question, a short answer (2 criteria), a scenario
   * (3 criteria), a second short answer the candidate leaves empty, and a practical task; and a
   * submitted attempt answering the first short answer, the scenario and the practical task.
   */
  async function writtenAttempt() {
    const skill = await createSkill(db);
    const candidate = await createCandidate(db);
    const common = { skillId: skill.id, difficulty: "INTERMEDIATE", estimatedMinutes: 2 };
    const contents = [
      { ...common, kind: "multiple_choice", prompt: "Pick B.", choices: [{ id: "A", text: "A" }, { id: "B", text: "B" }], correctChoiceId: "B", explanation: "B." },
      { ...common, kind: "short_answer", prompt: "What is a closure?", expectedCriteria: ["Mentions the enclosing scope", "Gives an example"] },
      { ...common, kind: "scenario", scenario: "An API is slow.", prompt: "What do you check first?", task: "What do you check first?", expectedCriteria: ["Measures first", "Checks queries", "Considers caching"] },
      { ...common, kind: "short_answer", prompt: "What is hoisting?", expectedCriteria: ["Explains declarations move up"] },
      { ...common, kind: "practical_task", description: "Build it.", requirements: ["Works"], deliverables: ["Code"], evaluationCriteria: ["Runs"] },
    ];
    const questions = contents.map((c, i) => {
      // Encoded exactly as the authoring API stores questions.
      const row = encodeQuestion(questionContentSchema.parse(c)) as QuestionRow;
      return { ...row, position: i + 1, options: row.options as Prisma.InputJsonValue, answerKey: row.answerKey as Prisma.InputJsonValue };
    });
    const assessment = await db.assessment.create({ data: { ownerType: "PLATFORM" } });
    const version = await db.assessmentVersion.create({
      data: {
        assessmentId: assessment.id,
        version: 1,
        title: "Written",
        format: "MIXED",
        difficulty: "INTERMEDIATE",
        durationMinutes: 30,
        questions: { create: questions },
        skills: { create: { skillId: skill.id, weight: 100 } },
      },
      include: { questions: { orderBy: { position: "asc" } } },
    });
    const rubric = await db.assessmentRubricVersion.create({
      data: { assessmentVersionId: version.id, version: 1, criteria: { create: { key: "quality", title: "Quality", weight: 100, skillId: skill.id } } },
      include: { criteria: true },
    });
    await db.assessmentRubricVersion.update({ where: { id: rubric.id }, data: { publishedAt: new Date() } });
    await db.assessmentVersion.update({ where: { id: version.id }, data: { status: "PUBLISHED", publishedAt: new Date() } });
    const [mc, short, scenario, empty, practical] = version.questions;
    const attempt = await db.assessmentAttempt.create({ data: { assessmentVersionId: version.id, rubricVersionId: rubric.id, candidateUserId: candidate.id, attemptNumber: 1 } });
    const submission = await db.assessmentSubmission.create({
      data: { attemptId: attempt.id, responses: { [mc!.id]: "B", [short!.id]: "A function that keeps its scope.", [scenario!.id]: "I would measure first.", [empty!.id]: "  ", [practical!.id]: "Done." } },
    });
    await db.assessmentAttempt.update({ where: { id: attempt.id }, data: { status: "SUBMITTED", submittedAt: new Date() } });
    return { skill, candidate, version, rubric, attempt, submission, q: { mc: mc!, short: short!, scenario: scenario!, empty: empty!, practical: practical! } };
  }

  type Written = Awaited<ReturnType<typeof writtenAttempt>>;

  const aiEvaluation = (w: Written, extra: Partial<Prisma.EvaluationUncheckedCreateInput> = {}) =>
    db.evaluation.create({
      data: { attemptId: w.attempt.id, submissionId: w.submission.id, rubricVersionId: w.rubric.id, evaluatorType: "AI", provider: "test", modelName: "test-model", promptVersion: "written-v1", ...extra },
    });

  const judge = (evaluationId: string, questionId: string, criterionIndex: number, judgement: "MET" | "PARTLY" | "NOT_MET" = "MET") =>
    db.evaluationAnswerJudgement.create({ data: { evaluationId, questionId, criterionIndex, judgement, rationale: "Because.", excerpt: "keeps its scope" } });

  const criterionScore = (w: Written, evaluationId: string) =>
    db.evaluationCriterionScore.create({ data: { evaluationId, rubricVersionId: w.rubric.id, criterionId: w.rubric.criteria[0]!.id, score: 70 } });

  /** Judges all five criteria of the two answered written questions. */
  async function judgeAll(w: Written, evaluationId: string) {
    for (const i of [0, 1]) await judge(evaluationId, w.q.short.id, i);
    for (const i of [0, 1, 2]) await judge(evaluationId, w.q.scenario.id, i, "PARTLY");
  }

  it("takes judgements only for answered short answer and scenario questions of the attempt, for criteria that exist", async () => {
    const w = await writtenAttempt();
    const evaluation = await aiEvaluation(w);
    await judge(evaluation.id, w.q.short.id, 1);
    await judge(evaluation.id, w.q.scenario.id, 2);

    const refused = /judgement must be by an AI or human evaluation/;
    await expect(judge(evaluation.id, w.q.short.id, 2)).rejects.toThrow(refused); // only two criteria
    await expect(judge(evaluation.id, w.q.mc.id, 0)).rejects.toThrow(refused); // objective
    await expect(judge(evaluation.id, w.q.practical.id, 0)).rejects.toThrow(refused); // not takeable
    await expect(judge(evaluation.id, w.q.empty.id, 0)).rejects.toThrow(refused); // blank answer
    await expect(judge(evaluation.id, w.q.short.id, 1)).rejects.toThrow(); // judged twice
    await expect(db.evaluationAnswerJudgement.create({ data: { evaluationId: evaluation.id, questionId: w.q.short.id, criterionIndex: -1, judgement: "MET", rationale: "x" } })).rejects.toThrow();
    await expect(db.evaluationAnswerJudgement.create({ data: { evaluationId: evaluation.id, questionId: w.q.short.id, criterionIndex: 0, judgement: "MET", rationale: " " } })).rejects.toThrow();

    // A question from another version, and an automatic evaluation, are refused too.
    const other = await writtenAttempt();
    await expect(judge(evaluation.id, other.q.short.id, 0)).rejects.toThrow(refused);
    const automatic = await db.evaluation.create({
      data: { attemptId: other.attempt.id, submissionId: other.submission.id, rubricVersionId: other.rubric.id, evaluatorType: "AUTOMATIC", promptVersion: "auto-v1" },
    });
    await expect(judge(automatic.id, other.q.short.id, 0)).rejects.toThrow(refused);
  });

  it("completes only when every criterion of every answered written question is judged, then freezes except erasing the quote", async () => {
    const w = await writtenAttempt();
    const evaluation = await aiEvaluation(w);
    await criterionScore(w, evaluation.id);
    await judge(evaluation.id, w.q.short.id, 0);
    const complete = () => db.evaluation.update({ where: { id: evaluation.id }, data: { status: "COMPLETED", overallScore: 70, completedAt: new Date() } });
    await expect(complete()).rejects.toThrow(/must judge every criterion .*\(1 of 5\)/);

    for (const i of [1]) await judge(evaluation.id, w.q.short.id, i);
    for (const i of [0, 1, 2]) await judge(evaluation.id, w.q.scenario.id, i, "PARTLY");
    await complete();

    const [first] = await db.evaluationAnswerJudgement.findMany({ where: { evaluationId: evaluation.id }, orderBy: [{ questionId: "asc" }, { criterionIndex: "asc" }] });
    await expect(judge(evaluation.id, w.q.short.id, 0)).rejects.toThrow(/immutable|Unique/);
    await expect(db.evaluationAnswerJudgement.update({ where: { id: first!.id }, data: { judgement: "NOT_MET" } })).rejects.toThrow(/immutable/);
    await expect(db.evaluationAnswerJudgement.delete({ where: { id: first!.id } })).rejects.toThrow(/immutable/);
    // Erasing the quote is the one change allowed, and it cannot be undone.
    const erased = await db.evaluationAnswerJudgement.update({ where: { id: first!.id }, data: { excerpt: null, contentErasedAt: new Date() } });
    expect(erased).toMatchObject({ excerpt: null, judgement: first!.judgement, rationale: "Because." });
    await expect(db.evaluationAnswerJudgement.update({ where: { id: first!.id }, data: { excerpt: "back again" } })).rejects.toThrow();
  });

  it("allows one AI evaluation per attempt at a time; a failed one can be retried and a correction supersedes", async () => {
    const w = await writtenAttempt();
    const failed = await aiEvaluation(w);
    await expect(aiEvaluation(w)).rejects.toThrow(/evaluations_one_ai_per_attempt|Unique constraint/);
    await db.evaluation.update({ where: { id: failed.id }, data: { status: "FAILED" } });

    const retry = await aiEvaluation(w);
    await criterionScore(w, retry.id);
    await judgeAll(w, retry.id);
    await db.evaluation.update({ where: { id: retry.id }, data: { status: "COMPLETED", overallScore: 70, completedAt: new Date() } });
    await expect(aiEvaluation(w)).rejects.toThrow(/evaluations_one_ai_per_attempt|Unique constraint/);

    // A person's correction is a new evaluation superseding the AI one, with its own judgements.
    const reviewer = await createUser(db);
    const correction = await db.evaluation.create({
      data: { attemptId: w.attempt.id, submissionId: w.submission.id, rubricVersionId: w.rubric.id, evaluatorType: "HUMAN", evaluatorUserId: reviewer.id, supersedesEvaluationId: retry.id },
    });
    await criterionScore(w, correction.id);
    await judgeAll(w, correction.id);
    await db.evaluation.update({ where: { id: correction.id }, data: { status: "COMPLETED", overallScore: 80, completedAt: new Date() } });
    expect(await db.evaluationAnswerJudgement.count({ where: { evaluationId: correction.id } })).toBe(5);
  });

  it("never lets an AI or human evaluation feed a verified score (decision 4)", async () => {
    const w = await writtenAttempt();
    const evaluation = await aiEvaluation(w);
    await criterionScore(w, evaluation.id);
    await judgeAll(w, evaluation.id);
    await db.evaluation.update({ where: { id: evaluation.id }, data: { status: "COMPLETED", overallScore: 90, completedAt: new Date() } });
    await db.evaluationReview.create({ data: { evaluationId: evaluation.id, decision: "APPROVED" } });
    await expect(
      recordVerifiedSkillScore(db, {
        userId: w.candidate.id,
        skillId: w.skill.id,
        score: 90,
        confidence: 60,
        highestDifficulty: "INTERMEDIATE",
        formulaVersion: "test",
        evidence: [{ evaluationId: evaluation.id, weight: 100 }],
      }),
    ).rejects.toThrow(/not valid evidence/);
    expect(await db.verifiedSkillScore.count({ where: { userId: w.candidate.id } })).toBe(0);
  });
});
