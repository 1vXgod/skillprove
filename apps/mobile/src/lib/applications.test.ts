import { createTranslator } from "@skillprove/shared/i18n";
import type { CandidateView } from "@skillprove/validation";
import { describe, expect, it } from "vitest";
import { applicationTimeline, sharedProfileSections } from "./applications";

const en = createTranslator("en");
const sq = createTranslator("sq");

const view = (overrides: Partial<CandidateView> = {}): CandidateView => ({
  id: "0f1e2d3c-4b5a-4968-8776-655443322110",
  fullName: "Arta Krasniqi",
  headline: "Backend developer",
  biography: null,
  interests: ["APIs", "Data"],
  location: { city: "Prishtinë", countryCode: "XK" },
  contact: { email: "arta@example.com", phoneNumber: null, linkedinUrl: null, githubUrl: "https://github.com/arta", websiteUrl: null },
  availability: { status: "OPEN_TO_OFFERS", employmentTypes: ["FULL_TIME"], workModes: ["REMOTE"], availableFrom: null },
  languages: [{ languageCode: "sq", proficiency: "NATIVE" }],
  experiences: [{ id: "e1", title: "Developer", companyName: "Shop", employmentType: null, location: null, description: "Long text", startDate: "2022-01-01", endDate: null, isCurrent: true }],
  education: null,
  certificates: [],
  portfolio: [{ id: "p1", title: "Shop app", description: null, technologies: ["React", "SQL"], projectUrl: null, repositoryUrl: null, completedOn: null }],
  selfReportedSkills: [{ skill: { id: "s1", slug: "sql", name: "SQL" }, level: "ADVANCED", yearsOfExperience: 3 }],
  verifiedSkills: null,
  ...overrides,
});

const byKey = (sections: ReturnType<typeof sharedProfileSections>) => Object.fromEntries(sections.map((s) => [s.key, s.items]));

describe("sharedProfileSections", () => {
  it("lists every shared item, marks hidden parts as not shared and empty ones as empty", () => {
    const sections = byKey(sharedProfileSections(en, "en", view()));
    expect(sections.basics).toEqual(["Arta Krasniqi", "Backend developer", "Professional interests: APIs, Data"]);
    expect(sections.availability).toEqual(["Open to offers", "Preferred work arrangement: Remote", "Employment types: Full-time"]);
    expect(sections.location).toEqual(["Prishtinë, Kosovo"]);
    expect(sections.contact).toEqual(["Contact email: arta@example.com", "GitHub: https://github.com/arta"]);
    expect(sections.experiences).toEqual(["Developer · Shop · Jan 2022 – Present"]);
    expect(sections.education).toBeNull();
    expect(sections.certificates).toEqual([]);
    expect(sections.portfolio).toEqual(["Shop app · React, SQL"]);
    expect(sections.languages).toEqual(["Albanian · Native"]);
    expect(sections.selfReported).toEqual(["SQL · Advanced"]);
    expect(sections.verified).toBeNull();
  });

  it("shows verified scores when they are shared, and nothing for hidden contact or location", () => {
    const verified = [{ skill: { id: "s1", slug: "sql", name: "SQL" }, score: 71.6, confidence: 60, assessmentCount: 1, highestDifficulty: "INTERMEDIATE" as const, lastVerifiedAt: "2026-11-30T10:00:00.000Z", evidenceStatus: "CURRENT" as const }];
    const sections = byKey(sharedProfileSections(sq, "sq", view({ verifiedSkills: verified, contact: null, location: null })));
    expect(sections.verified).toEqual(["SQL · 72"]);
    expect(sections.contact).toBeNull();
    expect(sections.location).toBeNull();
  });
});

describe("applicationTimeline", () => {
  it("lists what happened, oldest first, in the user's language", () => {
    const base = { createdAt: "2026-11-30T10:00:00.000Z", shortlistedAt: null, declinedAt: null, withdrawnAt: null };
    expect(applicationTimeline(en, "en", base)).toEqual(["Applied on 30 November 2026"]);
    expect(applicationTimeline(sq, "sq", { ...base, shortlistedAt: "2026-12-01T10:00:00.000Z", withdrawnAt: "2026-12-02T10:00:00.000Z" })).toEqual([
      "Aplikove më 30 nëntor 2026",
      "Në listën e ngushtë më 1 dhjetor 2026",
      "Tërhequr më 2 dhjetor 2026",
    ]);
  });
});
