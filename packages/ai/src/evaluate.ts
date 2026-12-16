import { findQuote, normaliseAnswerText } from "@skillprove/assessment-engine";
import { WRITTEN_ANSWER_LIMITS } from "@skillprove/shared";
import { writtenEvaluationOutputSchema, type WrittenEvaluationOutput } from "@skillprove/validation";
import {
  buildWrittenEvaluationPrompt,
  buildWrittenRepairPrompt,
  WRITTEN_EVAL_PROMPT_VERSION,
  WRITTEN_EVAL_SETTINGS,
  WRITTEN_EVAL_SYSTEM_PROMPT,
  type WrittenEvaluationInput,
} from "./evaluation-prompt";
import { addUsage, parseJsonText, PROVIDER_CODE_MAP, schemaProblems } from "./generate";
import { AiProviderError, type AiProvider, type AiUsage } from "./provider";

/** Stable codes stored on the job. They never contain provider text, answer text or model output. */
export type EvaluationErrorCode =
  | "provider_timeout"
  | "provider_unavailable"
  | "provider_rate_limited"
  | "provider_blocked"
  | "provider_misconfigured"
  | "invalid_output"
  | "quote_mismatch"
  | "empty_answer"
  | "answer_too_long"
  | "cancelled";

export class EvaluationError extends Error {
  constructor(
    readonly code: EvaluationErrorCode,
    /** Tokens already spent, so cost is recorded for failed runs too. */
    readonly usage: AiUsage,
    readonly attempts: number,
  ) {
    super(`Evaluation failed: ${code}`);
    this.name = "EvaluationError";
  }
}

export interface EvaluateOptions {
  provider: AiProvider;
  signal?: AbortSignal;
  /** Overridable for tests. Defaults to the pinned settings. */
  timeoutMs?: number;
  maxAttempts?: number;
  sleep?: (ms: number) => Promise<void>;
  /** Overridable for tests, so prompts are predictable. */
  nonce?: () => string;
}

export interface AnswerJudgementDraft {
  criterionIndex: number;
  judgement: "MET" | "PARTLY" | "NOT_MET";
  rationale: string;
  /** The quote exactly as it is in the answer, or null. */
  excerpt: string | null;
}

export interface WrittenEvaluationOutcome {
  judgements: AnswerJudgementDraft[];
  /** The model saw text in the answer that tried to instruct it. Shown to reviewers as a warning. */
  injectionSuspected: boolean;
  usage: AiUsage;
  attempts: number;
  /** The model that answered. */
  model: string;
  promptVersion: typeof WRITTEN_EVAL_PROMPT_VERSION;
}

const QUOTE_PROBLEM = /^criteria\.\d+\.quote(NotInAnswer|Required)$/;

/** The checks a schema cannot express. Returns problem codes; an empty list means the output is usable. */
export function checkWrittenEvaluation(
  output: WrittenEvaluationOutput,
  criteriaCount: number,
  answer: string,
): { problems: string[]; judgements: AnswerJudgementDraft[] } {
  const problems: string[] = [];
  const seen = new Set<number>();
  const judgements: AnswerJudgementDraft[] = [];
  for (const entry of output.criteria) {
    if (entry.index >= criteriaCount) {
      problems.push(`criteria.${entry.index}.unknownIndex`);
      continue;
    }
    if (seen.has(entry.index)) {
      problems.push(`criteria.${entry.index}.duplicate`);
      continue;
    }
    seen.add(entry.index);
    let excerpt: string | null = null;
    if (entry.quote !== null) {
      excerpt = findQuote(answer, entry.quote);
      if (excerpt === null || excerpt.length > WRITTEN_ANSWER_LIMITS.excerptMax) problems.push(`criteria.${entry.index}.quoteNotInAnswer`);
    } else if (entry.judgement !== "NOT_MET") {
      problems.push(`criteria.${entry.index}.quoteRequired`);
    }
    judgements.push({ criterionIndex: entry.index, judgement: entry.judgement, rationale: entry.rationale, excerpt });
  }
  for (let i = 0; i < criteriaCount; i += 1) if (!seen.has(i)) problems.push(`criteria.${i}.missing`);
  judgements.sort((a, b) => a.criterionIndex - b.criterionIndex);
  return { problems, judgements };
}

/**
 * Asks the AI to judge one written answer against its criteria. Validates the output, checks that
 * every quote is in the answer, and allows one repair. A run that still fails throws an
 * EvaluationError and the answer waits for a person, who reviews every answer anyway.
 */
export async function evaluateWrittenAnswer(options: EvaluateOptions, input: WrittenEvaluationInput): Promise<WrittenEvaluationOutcome> {
  const maxAttempts = options.maxAttempts ?? WRITTEN_EVAL_SETTINGS.maxAttempts;
  const timeoutMs = options.timeoutMs ?? WRITTEN_EVAL_SETTINGS.timeoutMs;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  let usage: AiUsage = { inputTokens: null, outputTokens: null };
  let attempts = 0;

  const answer = normaliseAnswerText(input.answer);
  if (!answer.trim()) throw new EvaluationError("empty_answer", usage, 0);
  const maxChars = input.kind === "scenario" ? WRITTEN_ANSWER_LIMITS.scenarioMaxChars : WRITTEN_ANSWER_LIMITS.shortAnswerMaxChars;
  if (answer.length > maxChars) throw new EvaluationError("answer_too_long", usage, 0);
  if (input.criteria.length < 1) throw new EvaluationError("invalid_output", usage, 0);

  const nonce = (options.nonce ?? (() => crypto.randomUUID()))();
  const basePrompt = buildWrittenEvaluationPrompt(input, answer, nonce);
  let prompt = basePrompt;
  let repaired = false;
  let lastError: EvaluationError | null = null;
  let model = options.provider.model;

  while (attempts < maxAttempts) {
    if (options.signal?.aborted) throw new EvaluationError("cancelled", usage, attempts);
    attempts += 1;

    let text: string;
    try {
      const response = await options.provider.generateJson({
        system: WRITTEN_EVAL_SYSTEM_PROMPT,
        prompt,
        timeoutMs,
        signal: options.signal,
        temperature: WRITTEN_EVAL_SETTINGS.temperature,
        allowFallback: WRITTEN_EVAL_SETTINGS.allowFallback,
      });
      usage = addUsage(usage, response.usage);
      text = response.text;
      model = response.model ?? options.provider.model;
    } catch (error) {
      if (!(error instanceof AiProviderError)) throw new EvaluationError("provider_unavailable", usage, attempts);
      lastError = new EvaluationError(PROVIDER_CODE_MAP[error.code], usage, attempts);
      if (!error.retryable || attempts >= maxAttempts) throw lastError;
      await sleep(Math.min(250 * 2 ** (attempts - 1), 2_000));
      continue;
    }

    let problems: string[];
    try {
      const parsed = writtenEvaluationOutputSchema.safeParse(parseJsonText(text));
      if (parsed.success) {
        const checked = checkWrittenEvaluation(parsed.data, input.criteria.length, answer);
        if (checked.problems.length === 0) {
          return {
            judgements: checked.judgements,
            injectionSuspected: parsed.data.injectionSuspected,
            usage,
            attempts,
            model,
            promptVersion: WRITTEN_EVAL_PROMPT_VERSION,
          };
        }
        problems = checked.problems;
      } else {
        problems = schemaProblems(parsed.error);
      }
    } catch {
      problems = ["notValidJson"];
    }
    const onlyQuotes = problems.every((p) => QUOTE_PROBLEM.test(p));
    lastError = new EvaluationError(onlyQuotes ? "quote_mismatch" : "invalid_output", usage, attempts);
    // One repair only: a second rejected answer fails the run.
    if (repaired) throw lastError;
    repaired = true;
    prompt = buildWrittenRepairPrompt(basePrompt, problems);
  }
  throw lastError ?? new EvaluationError("invalid_output", usage, attempts);
}
