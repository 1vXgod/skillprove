import { WRITTEN_ANSWER_LIMITS } from "@skillprove/shared";
import { z } from "zod";

/**
 * What the AI evaluator must return for one written answer: one judgement per rubric criterion,
 * never a number. Scores come only from code (assessment-engine `writtenQuestionScore`).
 * Structural rules a schema cannot express (one entry per index, quotes found in the answer) are
 * checked in packages/ai.
 */
export const writtenEvaluationOutputSchema = z
  .object({
    criteria: z
      .array(
        z
          .object({
            index: z.number().int().min(0),
            judgement: z.enum(["MET", "PARTLY", "NOT_MET"]),
            rationale: z.string().trim().min(1).max(WRITTEN_ANSWER_LIMITS.rationaleMax),
            quote: z.string().trim().min(1).max(WRITTEN_ANSWER_LIMITS.excerptMax).nullable(),
          })
          .strict(),
      )
      .min(1)
      .max(20),
    injectionSuspected: z.boolean(),
  })
  .strict();

export type WrittenEvaluationOutput = z.infer<typeof writtenEvaluationOutputSchema>;
