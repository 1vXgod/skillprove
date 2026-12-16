import { GENERATION_LIMIT_DEFAULTS } from "@skillprove/shared";
import { z } from "zod";

const originList = z
  .string()
  .default("")
  .transform((value) =>
    value
      .split(",")
      .map((origin) => origin.trim())
      .filter(Boolean),
  )
  .refine((origins) => origins.every(isExactOrigin), {
    message: "Must be comma-separated origins such as https://app.example.com",
  });

const envSchema = z.object({
  DATABASE_URL: z.string().min(1).optional().catch(undefined),
  CORS_ALLOWED_ORIGINS: originList,
  CLERK_SECRET_KEY: z.string().min(1).optional().catch(undefined),
  CLERK_PUBLISHABLE_KEY: z.string().min(1).optional().catch(undefined),
  CLERK_JWT_KEY: z.string().min(1).optional().catch(undefined),
  CLERK_WEBHOOK_SIGNING_SECRET: z.string().min(1).optional().catch(undefined),
  /**
   * Milestone 13: short answer and scenario questions become takeable only when this is "true". Off
   * until AI evaluation and human review are built (slices 4 and 5). The database package reads the
   * same variable when it decides what is takeable.
   */
  WRITTEN_ANSWERS_TAKEABLE: z.enum(["true", "false"]).default("false").catch("false"),
  GEMINI_API_KEY: z.string().min(1).optional().catch(undefined),
  // gemini-2.5-flash is closed to new API keys (404 "no longer available to new users", 2026-11-26).
  GEMINI_MODEL: z.string().min(1).default("gemini-3.8-flash"),
  /**
   * The model that judges written answers (M13). Pinned on its own so a change to GEMINI_MODEL never
   * changes grading, and never replaced by a fallback model. Stable per Google's model list, 2026-12-16.
   */
  GEMINI_EVAL_MODEL: z.string().min(1).default("gemini-3.8-flash"),
  /** How much the model reasons before answering. "low" is much faster; "off" sends no setting. */
  GEMINI_THINKING_LEVEL: z.string().min(1).default("low"),
  /** Comma-separated models tried in order when the main one answers 503 (busy). Empty for none. */
  GEMINI_FALLBACK_MODELS: z
    .string()
    .default("gemini-3.5-flash,gemini-3.5-flash-lite,gemini-3.1-flash-lite")
    .transform((value) => value.split(",").map((m) => m.trim()).filter(Boolean)),
  /**
   * US dollars per million tokens, for cost estimates. Defaults are Google's paid-tier prices for
   * gemini-3.8-flash from 2027-01-01 (aistudio.google.com/docs/pricing, checked 2026-12-16); update
   * them here and in docs/assessments.md when the pinned model or its price changes.
   */
  GEMINI_INPUT_PRICE_PER_MILLION: z.coerce.number().nonnegative().default(1.5).catch(1.5),
  GEMINI_OUTPUT_PRICE_PER_MILLION: z.coerce.number().nonnegative().default(7.5).catch(7.5),
  GENERATION_PER_USER_PER_DAY: z.coerce.number().int().min(0).default(GENERATION_LIMIT_DEFAULTS.perUserPerDay).catch(GENERATION_LIMIT_DEFAULTS.perUserPerDay),
  GENERATION_PER_COMPANY_PER_DAY: z.coerce.number().int().min(0).default(GENERATION_LIMIT_DEFAULTS.perCompanyPerDay).catch(GENERATION_LIMIT_DEFAULTS.perCompanyPerDay),
  GENERATION_MAX_CONCURRENT_PER_COMPANY: z.coerce.number().int().min(1).default(GENERATION_LIMIT_DEFAULTS.maxConcurrentPerCompany).catch(GENERATION_LIMIT_DEFAULTS.maxConcurrentPerCompany),
  GENERATION_PROVIDER_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120_000).default(GENERATION_LIMIT_DEFAULTS.providerTimeoutMs).catch(GENERATION_LIMIT_DEFAULTS.providerTimeoutMs),
  GENERATION_MAX_PROVIDER_ATTEMPTS: z.coerce.number().int().min(1).max(5).default(GENERATION_LIMIT_DEFAULTS.maxProviderAttempts).catch(GENERATION_LIMIT_DEFAULTS.maxProviderAttempts),
  GENERATION_MAX_JOB_RETRIES: z.coerce.number().int().min(0).max(5).default(GENERATION_LIMIT_DEFAULTS.maxJobRetries).catch(GENERATION_LIMIT_DEFAULTS.maxJobRetries),
});

function isExactOrigin(value: string): boolean {
  return URL.canParse(value) && new URL(value).origin === value;
}

export function getEnv(source: Record<string, string | undefined> = process.env) {
  return envSchema.parse(source);
}
