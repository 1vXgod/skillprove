import { JOB_LIMITS } from "@skillprove/shared";
import { describe, expect, it } from "vitest";
import { fieldErrors } from "./index";
import { jobPostInputSchema, jobPostUpdateSchema } from "./job";

const skill = (n: number, isRequired = true) => ({ skillId: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`, isRequired, minimumLevel: "INTERMEDIATE" });
const valid = {
  title: " Backend developer ",
  description: "Build our API.",
  workMode: "HYBRID",
  city: "Prishtinë",
  countryCode: "XK",
  employmentType: "FULL_TIME",
  language: "sq",
  salaryMin: 1200,
  salaryMax: 1800,
  salaryCurrency: "EUR",
  salaryPeriod: "MONTH",
  skills: [skill(1), skill(2, false)],
};
const errorsOf = (input: unknown) => {
  const result = jobPostInputSchema.safeParse(input);
  return result.success ? {} : fieldErrors(result.error);
};

describe("job post validation", () => {
  it("accepts a complete job and trims text", () => {
    expect(jobPostInputSchema.parse(valid)).toMatchObject({ title: "Backend developer", salaryCurrency: "EUR" });
  });

  it("lets a draft leave the location empty, but a city needs its country", () => {
    expect(errorsOf({ ...valid, city: "", countryCode: null })).toEqual({});
    expect(errorsOf({ ...valid, countryCode: null })).toEqual({ countryCode: "required" });
  });

  it("checks salary: whole amounts of 0 or more, minimum not above maximum, currency and period with any amount", () => {
    expect(errorsOf({ ...valid, salaryMin: 2000 })).toEqual({ salaryMax: "salaryRange" });
    expect(errorsOf({ ...valid, salaryMin: -1 })).toEqual({ salaryMin: "invalidAmount" });
    expect(errorsOf({ ...valid, salaryMin: 10.5 })).toEqual({ salaryMin: "invalidAmount" });
    expect(errorsOf({ ...valid, salaryCurrency: null, salaryPeriod: null })).toEqual({ salaryCurrency: "required", salaryPeriod: "required" });
    expect(errorsOf({ ...valid, salaryCurrency: "BTC" })).toEqual({ salaryCurrency: "invalidChoice" });
  });

  it("drops a currency and period sent without any amount, since they mean nothing", () => {
    expect(jobPostInputSchema.parse({ ...valid, salaryMin: null, salaryMax: null })).toMatchObject({ salaryCurrency: null, salaryPeriod: null });
  });

  it("refuses duplicate skills and more than the limit", () => {
    expect(errorsOf({ ...valid, skills: [skill(1), skill(1, false)] })).toEqual({ skills: "duplicate" });
    expect(errorsOf({ ...valid, skills: Array.from({ length: JOB_LIMITS.skillsMax + 1 }, (_, i) => skill(i)) })).toEqual({ skills: "tooMany" });
  });

  it("needs expectedUpdatedAt to edit", () => {
    expect(jobPostUpdateSchema.safeParse(valid).success).toBe(false);
    expect(jobPostUpdateSchema.parse({ ...valid, expectedUpdatedAt: "2026-11-29T10:00:00.000Z" }).expectedUpdatedAt).toBe("2026-11-29T10:00:00.000Z");
  });
});
