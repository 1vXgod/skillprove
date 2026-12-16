/*
 * Written answers (Milestone 13, decided 2026-12-16). Short answer and scenario questions are judged
 * per expected criterion: met, partly met or not met. The AI proposes the judgements and a person
 * approves or changes them; the numbers always come from this code, never from the AI.
 *
 * Written results count toward the company's invitation result only. They never reach the public
 * Skill Passport: verified scores come from automatic (objective) evaluations alone, and the database
 * refuses anything else as verified score evidence.
 */

/** Question kinds a candidate can answer in writing. Practical tasks need files or links: not takeable yet. */
export const TAKEABLE_WRITTEN_KINDS = ["short_answer", "scenario"] as const;
export type TakeableWrittenKind = (typeof TAKEABLE_WRITTEN_KINDS)[number];

/** Every question kind that is not scored from an answer key. */
export const WRITTEN_KINDS = ["short_answer", "scenario", "practical_task"] as const;
export type WrittenKind = (typeof WRITTEN_KINDS)[number];

export function isWrittenKind(kind: string): kind is WrittenKind {
  return (WRITTEN_KINDS as readonly string[]).includes(kind);
}

export function isTakeableWrittenKind(kind: string): kind is TakeableWrittenKind {
  return (TAKEABLE_WRITTEN_KINDS as readonly string[]).includes(kind);
}

/** The judgement scale, as stored (`WrittenJudgement` in the database). */
export const WRITTEN_JUDGEMENTS = ["MET", "PARTLY", "NOT_MET"] as const;
export type WrittenJudgement = (typeof WRITTEN_JUDGEMENTS)[number];

/** What each judgement is worth: met 1, partly 0.5, not met 0. */
export const JUDGEMENT_VALUE: Record<WrittenJudgement, number> = { MET: 1, PARTLY: 0.5, NOT_MET: 0 };

export interface CriterionJudgement {
  /** The position of the criterion in the question's expected criteria, from 0. */
  criterionIndex: number;
  judgement: WrittenJudgement;
}

export class WrittenScoringError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WrittenScoringError";
  }
}

/**
 * One written question's score, 0 to 1: the average value of its criteria. Every criterion must be
 * judged exactly once; anything missing, repeated or out of range is refused rather than guessed.
 */
export function writtenQuestionScore(criteriaCount: number, judgements: readonly CriterionJudgement[]): number {
  if (!Number.isInteger(criteriaCount) || criteriaCount < 1) throw new WrittenScoringError("A written question needs at least one criterion.");
  const seen = new Set<number>();
  let total = 0;
  for (const { criterionIndex, judgement } of judgements) {
    if (!Number.isInteger(criterionIndex) || criterionIndex < 0 || criterionIndex >= criteriaCount) {
      throw new WrittenScoringError(`Criterion ${criterionIndex} does not exist.`);
    }
    if (seen.has(criterionIndex)) throw new WrittenScoringError(`Criterion ${criterionIndex} is judged twice.`);
    if (!(judgement in JUDGEMENT_VALUE)) throw new WrittenScoringError(`Unknown judgement ${String(judgement)}.`);
    seen.add(criterionIndex);
    total += JUDGEMENT_VALUE[judgement];
  }
  if (seen.size !== criteriaCount) throw new WrittenScoringError("Every criterion must be judged.");
  return total / criteriaCount;
}

/** One skill's objective part, as the automatic evaluation stores it. */
export interface ObjectiveSkillPart {
  skillId: string;
  questionCount: number;
  answeredCount: number;
  correctCount: number;
}

/** One written question's reviewed score. An unanswered question scores 0 and has no judgements. */
export interface WrittenQuestionPart {
  skillId: string;
  answered: boolean;
  /** 0 to 1, from `writtenQuestionScore`; ignored when unanswered. */
  score: number;
}

export interface CombinedSkillResult {
  skillId: string;
  questionCount: number;
  answeredCount: number;
  /** Correct objective answers plus the written scores, so it can be fractional. */
  points: number;
  /** 0 to 100, two decimals. */
  percent: number;
}

const round2 = (value: number) => Math.round(value * 100) / 100;

/**
 * The invitation result per skill: objective questions as scored automatically, plus reviewed
 * written questions, each question counting once. Skills keep the order they first appear in.
 */
export function combinedSkillResults(objective: readonly ObjectiveSkillPart[], written: readonly WrittenQuestionPart[]): CombinedSkillResult[] {
  const bySkill = new Map<string, { questionCount: number; answeredCount: number; points: number }>();
  const entry = (skillId: string) => {
    let current = bySkill.get(skillId);
    if (!current) bySkill.set(skillId, (current = { questionCount: 0, answeredCount: 0, points: 0 }));
    return current;
  };
  for (const part of objective) {
    const e = entry(part.skillId);
    e.questionCount += part.questionCount;
    e.answeredCount += part.answeredCount;
    e.points += part.correctCount;
  }
  for (const part of written) {
    if (part.answered && !(part.score >= 0 && part.score <= 1)) throw new WrittenScoringError("A written score is between 0 and 1.");
    const e = entry(part.skillId);
    e.questionCount += 1;
    if (part.answered) {
      e.answeredCount += 1;
      e.points += part.score;
    }
  }
  return [...bySkill].map(([skillId, e]) => ({
    skillId,
    questionCount: e.questionCount,
    answeredCount: e.answeredCount,
    points: round2(e.points),
    percent: e.questionCount === 0 ? 0 : round2((e.points / e.questionCount) * 100),
  }));
}

/** The overall invitation result, 0 to 100: every question counts once, whatever its skill. */
export function combinedOverallPercent(results: readonly CombinedSkillResult[]): number {
  const questions = results.reduce((sum, r) => sum + r.questionCount, 0);
  const points = results.reduce((sum, r) => sum + r.points, 0);
  return questions === 0 ? 0 : round2((points / questions) * 100);
}
