import type { AttemptQuestion } from "@skillprove/validation";
import { describe, expect, it } from "vitest";
import { answersToSubmit, fromStored, isAnswered, toStored, unansweredObjectiveCount, unansweredWrittenCount, writtenMaxChars } from "./attempt";
import { cleanWrittenAnswer, writtenAnswerLength } from "./quote";
import { scoreObjectivePart, type ScorableQuestion } from "./scoring";
import { combinedOverallPercent, combinedSkillResults } from "./written";

const tf: AttemptQuestion = { id: "22222222-2222-4222-8222-222222222222", position: 1, kind: "true_false", prompt: "True?" };
const short: AttemptQuestion = { id: "44444444-4444-4444-8444-444444444444", position: 2, kind: "short_answer", prompt: "Why?", maxChars: 1500 };
const scenario: AttemptQuestion = {
  id: "55555555-5555-4555-8555-555555555555",
  position: 3,
  kind: "scenario",
  scenario: "A customer is waiting.",
  prompt: "Reply.",
  maxChars: 4000,
};
const questions = [tf, short, scenario];

describe("written answer length", () => {
  it("counts in JavaScript units after cleaning: NFC, invisible characters removed, trimmed", () => {
    expect(writtenAnswerLength("  ë  ")).toBe(1);
    expect(writtenAnswerLength("ë")).toBe(1);
    expect(writtenAnswerLength("a​b")).toBe(2);
    expect(writtenAnswerLength("👍")).toBe(2);
    expect(cleanWrittenAnswer("  Line one\n\nLine two \u0000 ")).toBe("Line one\n\nLine two");
  });

  it("uses each kind's own limit", () => {
    expect(writtenMaxChars("short_answer")).toBe(1500);
    expect(writtenMaxChars("scenario")).toBe(4000);
  });
});

describe("taking written questions", () => {
  it("treats blank text as unanswered and counts written and objective gaps apart", () => {
    expect(isAnswered("  \n ")).toBe(false);
    expect(isAnswered("​")).toBe(false);
    expect(isAnswered("Yes")).toBe(true);
    const answers = { [short.id]: "   ", [scenario.id]: "I would apologise." };
    expect(unansweredWrittenCount(questions, answers)).toBe(1);
    expect(unansweredObjectiveCount(questions, answers)).toBe(1);
    expect(answersToSubmit(answers)).toEqual({ [scenario.id]: "I would apologise." });
  });

  it("keeps written drafts as typed and drops ones that do not fit", () => {
    const stored = toStored(questions, { [short.id]: "  draft with spaces ", [tf.id]: true });
    expect(fromStored(questions, JSON.parse(JSON.stringify(stored)))).toEqual({ [short.id]: "  draft with spaces ", [tf.id]: true });
    expect(fromStored(questions, { "2": 5, "3": "x".repeat(4001) })).toEqual({});
  });
});

describe("scoring an attempt with written questions", () => {
  const SKILL = "11111111-1111-4111-8111-111111111111";
  const base = { skillId: SKILL, difficulty: "INTERMEDIATE", estimatedMinutes: 1 } as const;
  const objective: ScorableQuestion = { id: "q1", content: { kind: "true_false", prompt: "p", correct: true, explanation: "e", ...base } };
  const written: ScorableQuestion = { id: "q2", content: { kind: "short_answer", prompt: "p", expectedCriteria: ["c"], ...base } };

  it("scores only the objective part, and nothing when there is none", () => {
    expect(scoreObjectivePart([objective, written], { q1: true, q2: "text" })).toMatchObject({ questionCount: 1, correctCount: 1, percent: 100 });
    expect(scoreObjectivePart([written], { q2: "text" })).toBeNull();
  });

  it("counts an unanswered written question as 0 for its skill (decision 13)", () => {
    const results = combinedSkillResults([{ skillId: SKILL, questionCount: 1, answeredCount: 1, correctCount: 1 }], [{ skillId: SKILL, answered: false, score: 0 }]);
    expect(results).toEqual([{ skillId: SKILL, questionCount: 2, answeredCount: 1, points: 1, percent: 50 }]);
    expect(combinedOverallPercent(results)).toBe(50);
  });
});
