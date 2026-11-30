import { formatNumber, type Locale, type Translate } from "@skillprove/shared/i18n";
import type { CandidateJob } from "@skillprove/validation";

type Place = Pick<CandidateJob, "workMode" | "city" | "countryCode">;
type Salary = Pick<CandidateJob, "salaryMin" | "salaryMax" | "salaryCurrency" | "salaryPeriod">;

/**
 * "Remote", "Remote · Kosovo" or "Hybrid · Prishtinë, Kosovo". Open jobs always have one of these; a
 * draft may not have a place yet, which reads "On-site · Location not set".
 */
export function jobLocation(t: Translate, job: Place): string {
  const country = job.countryCode ? t(`profile.countries.${job.countryCode as "XK"}`) : null;
  const place = [job.city?.trim() || null, country].filter(Boolean).join(", ");
  const mode = t(`workMode.${job.workMode}`);
  if (place) return `${mode} · ${place}`;
  return job.workMode === "REMOTE" ? mode : `${mode} · ${t("jobs.list.noLocation")}`;
}

/**
 * "1,200 – 1,800 EUR · Month", "From 1,200 EUR · Month" style text, or null without a salary.
 * Information for the candidate only: fit never reads it.
 */
export function jobSalary(t: Translate, locale: Locale, job: Salary): string | null {
  if (!job.salaryCurrency || !job.salaryPeriod || (job.salaryMin === null && job.salaryMax === null)) return null;
  const amounts = [job.salaryMin, job.salaryMax].filter((n): n is number => n !== null);
  const range = amounts[0] === amounts[1] ? formatNumber(locale, amounts[0] ?? 0) : amounts.map((n) => formatNumber(locale, n)).join(" – ");
  return `${range} ${job.salaryCurrency} · ${t(`jobs.periods.${job.salaryPeriod}`)}`;
}

/** A credit or part from 0 to 1 as a whole percentage. */
export const percent = (value: number) => Math.round(Math.min(1, Math.max(0, value)) * 100);

/** fit-v1 logistics values are 0, 0.5 or 1. */
export function matchLevel(value: number): "full" | "half" | "none" {
  if (value >= 1) return "full";
  return value > 0 ? "half" : "none";
}
