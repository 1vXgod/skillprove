import { WRITTEN_ANSWER_LIMITS } from "@skillprove/shared";
import type { AttemptAnswer, AttemptQuestion } from "@skillprove/validation";
import { cleanWrittenAnswer, writtenAnswerLength } from "./quote";

/*
 * Pure helpers for taking an attempt, shared by the phone and web apps (Milestone 7, slices 14
 * and 18). Answers stay on the device until submit; the server stores and scores them only then.
 */

/** Answers keyed by question ID, as the API expects them on submit. */
export type Answers = Record<string, AttemptAnswer>;

/** A blank written answer counts as unanswered. */
export function isAnswered(answer: AttemptAnswer | undefined): boolean {
  if (answer === undefined) return false;
  if (Array.isArray(answer)) return answer.length > 0;
  return typeof answer === "string" ? cleanWrittenAnswer(answer).length > 0 : true;
}

export const isWrittenQuestion = (question: AttemptQuestion) => question.kind === "short_answer" || question.kind === "scenario";

/** The most characters a written question accepts, counted with `writtenAnswerLength`. */
export function writtenMaxChars(kind: "short_answer" | "scenario"): number {
  return kind === "scenario" ? WRITTEN_ANSWER_LIMITS.scenarioMaxChars : WRITTEN_ANSWER_LIMITS.shortAnswerMaxChars;
}

/** Written questions without an answer. They are scored 0 (decision 13). */
export function unansweredWrittenCount(questions: readonly AttemptQuestion[], answers: Answers): number {
  return questions.filter((q) => isWrittenQuestion(q) && !isAnswered(answers[q.id])).length;
}

/** Objective questions without an answer. They count as wrong. */
export function unansweredObjectiveCount(questions: readonly AttemptQuestion[], answers: Answers): number {
  return questions.filter((q) => !isWrittenQuestion(q) && !isAnswered(answers[q.id])).length;
}

export function unansweredCount(questions: readonly AttemptQuestion[], answers: Answers): number {
  return questions.filter((q) => !isAnswered(answers[q.id])).length;
}

/** Adds or removes a choice for a multiple-select question, keeping the choices' order. */
export function toggleChoice(question: AttemptQuestion, current: AttemptAnswer | undefined, choiceId: string): string[] {
  const selected = new Set(Array.isArray(current) ? current : []);
  if (selected.has(choiceId)) selected.delete(choiceId);
  else selected.add(choiceId);
  const order = "choices" in question ? question.choices.map((c) => c.id) : [];
  return order.filter((id) => selected.has(id));
}

/** Only answered questions are sent; an empty multiple select counts as unanswered. */
export function answersToSubmit(answers: Answers): Answers {
  return Object.fromEntries(Object.entries(answers).filter(([, answer]) => isAnswered(answer)));
}

/*
 * Answers are saved on the device by question position rather than ID, so they stay small. Anything
 * that does not fit its question is dropped when read back; written answers are kept as typed.
 */
export type StoredAnswers = Record<string, AttemptAnswer>;

export function toStored(questions: readonly AttemptQuestion[], answers: Answers): StoredAnswers {
  const stored: StoredAnswers = {};
  for (const q of questions) {
    const answer = answers[q.id];
    if (isAnswered(answer)) stored[String(q.position)] = answer!;
  }
  return stored;
}

export function fromStored(questions: readonly AttemptQuestion[], stored: unknown): Answers {
  if (typeof stored !== "object" || stored === null || Array.isArray(stored)) return {};
  const answers: Answers = {};
  for (const q of questions) {
    const value = (stored as Record<string, unknown>)[String(q.position)];
    if (fitsQuestion(q, value)) answers[q.id] = value;
  }
  return answers;
}

function fitsQuestion(question: AttemptQuestion, value: unknown): value is AttemptAnswer {
  switch (question.kind) {
    case "true_false":
      return typeof value === "boolean";
    case "multiple_choice":
      return typeof value === "string" && question.choices.some((c) => c.id === value);
    case "multiple_select":
      return Array.isArray(value) && value.length > 0 && value.every((v) => typeof v === "string" && question.choices.some((c) => c.id === v));
    case "short_answer":
    case "scenario":
      return typeof value === "string" && writtenAnswerLength(value) > 0 && writtenAnswerLength(value) <= question.maxChars;
  }
}

/** Whole seconds until the server's deadline, never negative. */
export function secondsLeft(expiresAt: string | null, now: number): number | null {
  if (!expiresAt) return null;
  return Math.max(0, Math.ceil((new Date(expiresAt).getTime() - now) / 1000));
}

/** "4:05" under an hour, "1:04:05" from an hour up. */
export function formatCountdown(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}
