"use client";

import {
  ASSESSMENT_DIFFICULTIES,
  ASSESSMENT_LANGUAGES,
  ASSESSMENT_TYPES,
  QUESTION_KINDS,
} from "@skillprove/shared";
import { useI18n } from "../../lib/i18n";
import type { SelectOption } from "../ui";

export { useCompany } from "../../lib/company";

/** Translated option lists, so no visible label is hardcoded. */
export function useOptions() {
  const { t } = useI18n();
  return {
    difficulty: ASSESSMENT_DIFFICULTIES.map((value): SelectOption => ({ value, label: t(`assessments.difficulty.${value}`) })),
    type: ASSESSMENT_TYPES.map((value): SelectOption => ({ value, label: t(`assessments.type.${value}`) })),
    language: ASSESSMENT_LANGUAGES.map((value): SelectOption => ({ value, label: t(`assessments.language.${value}`) })),
    kind: QUESTION_KINDS.map((value): SelectOption => ({ value, label: t(`assessments.kind.${value}`) })),
  };
}

/** One item per line, as the question forms edit lists. */
export const splitLines = (text: string) => text.split("\n").map((line) => line.trim()).filter(Boolean);
export const joinLines = (items: readonly string[] | undefined) => (items ?? []).join("\n");

const FAILURE_CODES = ["provider_timeout", "provider_unavailable", "provider_rate_limited", "provider_blocked", "provider_misconfigured", "invalid_output", "timeout", "internal", "invalid_job"] as const;

/** The message key for a job's stable error code. Unknown codes read as a generic failure, never raw. */
export function failureReasonKey(code: string | null) {
  const known = FAILURE_CODES.find((c) => c === code) ?? "internal";
  return `assessments.generation.reason.${known}` as const;
}
