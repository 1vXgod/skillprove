"use client";

import { fieldErrors, type Company } from "@skillprove/validation";
import { useState } from "react";
import type { z } from "zod";
import { useI18n } from "../../lib/i18n";
import { fieldErrorsOf, fieldMessage } from "../../lib/use-api";
import { Badge, type Tone } from "../ui";

type VerificationStatusValue = Company["verificationStatus"];

/**
 * Form values checked with the same schema the API uses, so most mistakes show before sending.
 * Errors the API returns appear on their fields too.
 */
export function useSchemaForm<T extends Record<string, string>>(initial: T) {
  const { t } = useI18n();
  const [values, setValues] = useState(initial);
  const [localErrors, setLocalErrors] = useState<Record<string, string>>({});
  return {
    values,
    set: (key: keyof T, value: string) => setValues((previous) => ({ ...previous, [key]: value })),
    reset: (next: T) => {
      setValues(next);
      setLocalErrors({});
    },
    /** Props for an Input or Textarea bound to one field. */
    text: (key: keyof T & string, serverError: unknown) => ({
      value: values[key],
      onChange: (e: { target: { value: string } }) => setValues((previous) => ({ ...previous, [key]: e.target.value })),
      error: fieldMessage(t, localErrors[key] ?? fieldErrorsOf(serverError)[key]),
    }),
    /** A field's message, for fields that are not one text input (a list of skills, say). */
    errorFor: (key: string, serverError: unknown) => fieldMessage(t, localErrors[key] ?? fieldErrorsOf(serverError)[key]),
    /** The parsed input, or null after showing the errors. */
    parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> | null {
      const parsed = schema.safeParse(input);
      if (!parsed.success) {
        setLocalErrors(fieldErrors(parsed.error));
        return null;
      }
      setLocalErrors({});
      return parsed.data;
    },
  };
}

/** A form-level message only when the API gave no field to put it on. */
export const hasFieldErrors = (error: unknown) => Object.keys(fieldErrorsOf(error)).length > 0;

const VERIFICATION_TONE: Record<VerificationStatusValue, Tone> = { UNVERIFIED: "neutral", PENDING: "warning", VERIFIED: "success", REJECTED: "error" };

export function VerificationBadge({ status }: { status: VerificationStatusValue }) {
  const { t } = useI18n();
  return <Badge tone={VERIFICATION_TONE[status]}>{t(`companies.verificationStatus.${status}`)}</Badge>;
}

/** "" ⇄ null for optional text fields. */
export const orNull = (value: string) => (value.trim() === "" ? null : value);
