import { createTranslator } from "@skillprove/shared/i18n";
import { describe, expect, it } from "vitest";
import { jobLocation, jobSalary, matchLevel, percent } from "./jobs";

const en = createTranslator("en");
const sq = createTranslator("sq");
const noSalary = { salaryMin: null, salaryMax: null, salaryCurrency: null, salaryPeriod: null };

describe("jobLocation", () => {
  it("names the work arrangement and the place when there is one", () => {
    expect(jobLocation(en, { workMode: "REMOTE", city: null, countryCode: null })).toBe("Remote");
    expect(jobLocation(en, { workMode: "REMOTE", city: null, countryCode: "XK" })).toBe("Remote · Kosovo");
    expect(jobLocation(sq, { workMode: "HYBRID", city: "Prishtinë", countryCode: "XK" })).toBe("Hibride · Prishtinë, Kosova");
    expect(jobLocation(en, { workMode: "ONSITE", city: "  ", countryCode: "AL" })).toBe("On-site · Albania");
    // Drafts may not have a place yet.
    expect(jobLocation(en, { workMode: "ONSITE", city: null, countryCode: null })).toBe("On-site · Location not set");
  });
});

describe("jobSalary", () => {
  it("shows nothing without a currency, period or amount", () => {
    expect(jobSalary(en, "en", noSalary)).toBeNull();
    expect(jobSalary(en, "en", { ...noSalary, salaryMin: 1000 })).toBeNull();
  });

  it("shows a range, a single amount, or one side of a range", () => {
    const monthly = { salaryCurrency: "EUR", salaryPeriod: "MONTH" as const };
    expect(jobSalary(en, "en", { ...monthly, salaryMin: 1200, salaryMax: 1800 })).toBe("1,200 – 1,800 EUR · Month");
    expect(jobSalary(en, "en", { ...monthly, salaryMin: 1500, salaryMax: 1500 })).toBe("1,500 EUR · Month");
    expect(jobSalary(en, "en", { ...monthly, salaryMin: null, salaryMax: 2000 })).toBe("2,000 EUR · Month");
    expect(jobSalary(sq, "sq", { ...monthly, salaryMin: 1200, salaryMax: 1800 })).toMatch(/^1.?200 – 1.?800 EUR · Muaj$/);
  });
});

describe("percent and matchLevel", () => {
  it("turns fit-v1 values into what the screen shows", () => {
    expect([0, 0.3, 0.55, 1, 1.2, -1].map(percent)).toEqual([0, 30, 55, 100, 100, 0]);
    expect([0, 0.5, 1].map(matchLevel)).toEqual(["none", "half", "full"]);
  });
});
