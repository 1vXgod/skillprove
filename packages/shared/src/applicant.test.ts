import { describe, expect, it } from "vitest";
import { canDecline, canShortlist, intersectSharedProfile, isNewApplication, isWithdrawn, redactFitSnapshot, type SharingSettings } from "./applicant";

const recorded = {
  fullName: "Arta Krasniqi",
  headline: "Backend developer",
  location: { city: "Prishtinë", countryCode: "XK" },
  contact: { email: "arta@example.com", phoneNumber: "+38344123456", linkedinUrl: "https://linkedin.com/in/arta", githubUrl: null, websiteUrl: null },
  experiences: [{ title: "Developer" }],
  education: [{ school: "UP" }],
  certificates: [{ name: "AWS" }],
  portfolio: [{ id: "p1", title: "Shop" }, { id: "p2", title: "Blog" }],
  verifiedSkills: [{ skill: { id: "sql" }, score: 72 }],
  selfReportedSkills: [{ skill: { id: "react" }, level: "ADVANCED" }],
};
const allOn: SharingSettings = { showLocation: true, showContactEmail: true, showPhoneNumber: true, showExperience: true, showEducation: true, showVerifiedSkills: true, visiblePortfolioIds: ["p1", "p2"] };
const allOff: SharingSettings = { showLocation: false, showContactEmail: false, showPhoneNumber: false, showExperience: false, showEducation: false, showVerifiedSkills: false, visiblePortfolioIds: [] };

describe("intersectSharedProfile", () => {
  it("keeps the record as it is while every section is still shown", () => {
    expect(intersectSharedProfile(recorded, allOn)).toEqual(recorded);
  });

  it("blanks each section the candidate has hidden since, and keeps what is always shown", () => {
    const now = intersectSharedProfile(recorded, allOff);
    expect(now).toMatchObject({ location: null, contact: null, experiences: null, education: null, certificates: null, portfolio: [], verifiedSkills: null });
    expect(now).toMatchObject({ fullName: "Arta Krasniqi", headline: "Backend developer", selfReportedSkills: recorded.selfReportedSkills });
  });

  it("splits contact details like the profile view: email and links, or the phone", () => {
    expect(intersectSharedProfile(recorded, { ...allOn, showPhoneNumber: false }).contact).toEqual({ ...recorded.contact, phoneNumber: null });
    expect(intersectSharedProfile(recorded, { ...allOn, showContactEmail: false }).contact).toEqual({ email: null, phoneNumber: "+38344123456", linkedinUrl: null, githubUrl: null, websiteUrl: null });
  });

  it("keeps only portfolio items still visible, and never adds anything the record lacks", () => {
    expect(intersectSharedProfile(recorded, { ...allOn, visiblePortfolioIds: ["p2", "p3"] }).portfolio).toEqual([{ id: "p2", title: "Blog" }]);
    // Shown today but not shared when applying: still not shown.
    const sparse = { ...recorded, location: null, contact: null, experiences: null, verifiedSkills: null, portfolio: [] };
    expect(intersectSharedProfile(sparse, allOn)).toEqual(sparse);
  });

  it("is always a subset of the record, for every combination of settings", () => {
    const flags = ["showLocation", "showContactEmail", "showPhoneNumber", "showExperience", "showEducation", "showVerifiedSkills"] as const;
    for (let mask = 0; mask < 2 ** flags.length; mask++) {
      const settings: SharingSettings = { ...allOff, visiblePortfolioIds: mask % 2 ? ["p1"] : [] };
      flags.forEach((flag, i) => (settings[flag] = Boolean(mask & (1 << i))));
      const now = intersectSharedProfile(recorded, settings);
      for (const [key, value] of Object.entries(now)) {
        if (value === null) continue;
        const original = recorded[key as keyof typeof recorded];
        if (key === "contact") for (const [field, v] of Object.entries(value as object)) expect(v === null || v === (original as Record<string, unknown>)[field]).toBe(true);
        else if (key === "portfolio") expect(recorded.portfolio).toEqual(expect.arrayContaining(value as object[]));
        else expect(value).toEqual(original);
      }
    }
  });
});

describe("redactFitSnapshot", () => {
  const fit = {
    version: "fit-v1",
    fit: 58,
    logistics: { workMode: 1, employmentType: 1, location: 0.5 },
    skills: [
      { skillId: "sql", name: "SQL", evidence: "verified" as const, candidateLevel: "ADVANCED", credit: 1 },
      { skillId: "react", name: "React", evidence: "self_reported" as const, candidateLevel: "ADVANCED", credit: 0.5 },
      { skillId: "go", name: "Go", evidence: "verified_low_confidence" as const, candidateLevel: "BEGINNER", credit: 0.2 },
    ],
  };

  it("keeps the breakdown while location and verified skills are still shown", () => {
    expect(redactFitSnapshot(fit, { showLocation: true, showVerifiedSkills: true })).toEqual(fit);
  });

  it("hides the details that came from sections hidden since, but keeps the fit number", () => {
    const redacted = redactFitSnapshot(fit, { showLocation: false, showVerifiedSkills: false });
    expect(redacted.fit).toBe(58);
    expect(redacted.logistics).toEqual({ workMode: 1, employmentType: 1, location: null });
    expect(redacted.skills).toEqual([
      { skillId: "sql", name: "SQL", evidence: null, candidateLevel: null, credit: null },
      fit.skills[1],
      { skillId: "go", name: "Go", evidence: null, candidateLevel: null, credit: null },
    ]);
  });
});

describe("isWithdrawn", () => {
  it("is true only for withdrawn applications", () => {
    expect(["SUBMITTED", "VIEWED", "SHORTLISTED", "DECLINED", "WITHDRAWN"].filter(isWithdrawn)).toEqual(["WITHDRAWN"]);
  });
});

describe("company actions", () => {
  const all = ["SUBMITTED", "VIEWED", "SHORTLISTED", "DECLINED", "WITHDRAWN"];
  it("shortlists once, declines until final, and calls only unopened applications new", () => {
    expect(all.filter(canShortlist)).toEqual(["SUBMITTED", "VIEWED"]);
    expect(all.filter(canDecline)).toEqual(["SUBMITTED", "VIEWED", "SHORTLISTED"]);
    expect(all.filter(isNewApplication)).toEqual(["SUBMITTED"]);
  });
});
