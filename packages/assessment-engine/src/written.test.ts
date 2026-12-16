import { describe, expect, it } from "vitest";
import {
  combinedOverallPercent,
  combinedSkillResults,
  isTakeableWrittenKind,
  isWrittenKind,
  JUDGEMENT_VALUE,
  writtenQuestionScore,
  WrittenScoringError,
} from "./written";

describe("written kinds", () => {
  it("makes short answer and scenario takeable, never practical tasks or objective kinds", () => {
    expect(["short_answer", "scenario", "practical_task", "multiple_choice"].map(isTakeableWrittenKind)).toEqual([true, true, false, false]);
    expect(["short_answer", "scenario", "practical_task", "true_false"].map(isWrittenKind)).toEqual([true, true, true, false]);
  });
});

describe("writtenQuestionScore", () => {
  it("averages met 1, partly 0.5 and not met 0", () => {
    expect(JUDGEMENT_VALUE).toEqual({ MET: 1, PARTLY: 0.5, NOT_MET: 0 });
    expect(
      writtenQuestionScore(4, [
        { criterionIndex: 0, judgement: "MET" },
        { criterionIndex: 1, judgement: "PARTLY" },
        { criterionIndex: 2, judgement: "NOT_MET" },
        { criterionIndex: 3, judgement: "MET" },
      ]),
    ).toBe(0.625);
    expect(writtenQuestionScore(1, [{ criterionIndex: 0, judgement: "NOT_MET" }])).toBe(0);
  });

  it("refuses a missing, repeated, out of range or unknown judgement instead of guessing", () => {
    const refused = [
      () => writtenQuestionScore(2, [{ criterionIndex: 0, judgement: "MET" }]),
      () => writtenQuestionScore(1, [{ criterionIndex: 0, judgement: "MET" }, { criterionIndex: 0, judgement: "MET" }]),
      () => writtenQuestionScore(1, [{ criterionIndex: 1, judgement: "MET" }]),
      () => writtenQuestionScore(1, [{ criterionIndex: -1, judgement: "MET" }]),
      () => writtenQuestionScore(1, [{ criterionIndex: 0.5, judgement: "MET" }]),
      () => writtenQuestionScore(1, [{ criterionIndex: 0, judgement: "MOSTLY" as "MET" }]),
      () => writtenQuestionScore(0, []),
    ];
    for (const call of refused) expect(call).toThrow(WrittenScoringError);
  });
});

describe("combinedSkillResults", () => {
  it("adds reviewed written scores to the objective part, each question counting once", () => {
    const results = combinedSkillResults(
      [
        { skillId: "js", questionCount: 4, answeredCount: 4, correctCount: 3 },
        { skillId: "react", questionCount: 2, answeredCount: 1, correctCount: 1 },
      ],
      [
        { skillId: "js", answered: true, score: 0.5 },
        { skillId: "react", answered: false, score: 0 },
        { skillId: "sql", answered: true, score: 0.75 },
      ],
    );
    expect(results).toEqual([
      { skillId: "js", questionCount: 5, answeredCount: 5, points: 3.5, percent: 70 },
      { skillId: "react", questionCount: 3, answeredCount: 1, points: 1, percent: 33.33 },
      { skillId: "sql", questionCount: 1, answeredCount: 1, points: 0.75, percent: 75 },
    ]);
    // 5.25 points out of 9 questions.
    expect(combinedOverallPercent(results)).toBe(58.33);
  });

  it("ignores the score of an unanswered written question, and refuses one outside 0 to 1", () => {
    expect(combinedSkillResults([], [{ skillId: "js", answered: false, score: 1 }])).toEqual([{ skillId: "js", questionCount: 1, answeredCount: 0, points: 0, percent: 0 }]);
    expect(() => combinedSkillResults([], [{ skillId: "js", answered: true, score: 1.5 }])).toThrow(WrittenScoringError);
    expect(() => combinedSkillResults([], [{ skillId: "js", answered: true, score: Number.NaN }])).toThrow(WrittenScoringError);
    expect(combinedOverallPercent([])).toBe(0);
  });
});
