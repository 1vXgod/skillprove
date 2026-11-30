import { describe, expect, it } from "vitest";
import type { EmploymentType, SelfReportedLevel, WorkMode } from "./candidate";
import { companyViewFit, fitCandidateFromCompanyView, type CompanyViewOfCandidate } from "./company-fit";
import { calculateFit, type FitJob } from "./fit";

/** A whole profile, including what the candidate may hide. */
interface FullProfile {
  city: string | null;
  countryCode: string | null;
  workModes: WorkMode[];
  employmentTypes: EmploymentType[];
  claimed: { skillId: string; level: SelfReportedLevel }[];
  verified: { skillId: string; score: number; confidence: number }[];
}

/** The same rules getCandidateView applies: location and verified skills only when shown. */
function companyView(p: FullProfile, privacy: { showLocation: boolean; showVerifiedSkills: boolean }): CompanyViewOfCandidate {
  return {
    location: privacy.showLocation && p.countryCode ? { city: p.city, countryCode: p.countryCode } : null,
    availability: { workModes: p.workModes, employmentTypes: p.employmentTypes },
    selfReportedSkills: p.claimed.map((c) => ({ skill: { id: c.skillId }, level: c.level })),
    verifiedSkills: privacy.showVerifiedSkills ? p.verified.map((v) => ({ skill: { id: v.skillId }, score: v.score, confidence: v.confidence })) : null,
  };
}

/** The worked example in docs/STATUS.md ("Fit formula fit-v1"). */
const job: FitJob = {
  workMode: "HYBRID",
  city: "Prishtinë",
  countryCode: "XK",
  employmentType: "FULL_TIME",
  skills: [
    { skillId: "sql", isRequired: true, minimumLevel: "INTERMEDIATE" },
    { skillId: "javascript", isRequired: true, minimumLevel: "ADVANCED" },
    { skillId: "typescript", isRequired: true, minimumLevel: "INTERMEDIATE" },
    { skillId: "react", isRequired: false, minimumLevel: "BEGINNER" },
  ],
};
const example: FullProfile = {
  city: "Prishtinë",
  countryCode: "XK",
  workModes: ["HYBRID", "REMOTE"],
  employmentTypes: ["FULL_TIME"],
  claimed: [{ skillId: "typescript", level: "ADVANCED" }],
  verified: [
    { skillId: "sql", score: 70, confidence: 80 },
    { skillId: "javascript", score: 45, confidence: 80 },
  ],
};
const allShown = { showLocation: true, showVerifiedSkills: true };

describe("companyViewFit", () => {
  it("with everything shown, is the candidate's own fit (the worked example, 64)", () => {
    const result = companyViewFit(job, companyView(example, allShown));
    expect(result.fit).toBe(64);
    expect(result).toEqual(
      calculateFit(job, {
        city: "Prishtinë",
        countryCode: "XK",
        workModes: ["HYBRID", "REMOTE"],
        employmentTypes: ["FULL_TIME"],
        skills: [
          { skillId: "typescript", verified: null, selfReportedLevel: "ADVANCED" },
          { skillId: "sql", verified: { score: 70, confidence: 80 }, selfReportedLevel: null },
          { skillId: "javascript", verified: { score: 45, confidence: 80 }, selfReportedLevel: null },
        ],
      }),
    );
  });

  it("never changes with a hidden location, and counts it as no location entered", () => {
    const hidden = { showLocation: false, showVerifiedSkills: true };
    const places: [string | null, string | null][] = [["Prishtinë", "XK"], ["Tirana", "AL"], [null, "XK"], [null, null], ["Berlin", "DE"]];
    const results = places.map(([city, countryCode]) => companyViewFit(job, companyView({ ...example, city, countryCode }, hidden)));
    for (const r of results) expect(r).toEqual(results[0]);
    expect(results[0]).toEqual(companyViewFit(job, companyView({ ...example, city: null, countryCode: null }, allShown)));
    expect(results[0]?.logistics.location).toBe(0.5);
  });

  it("never changes with hidden verified scores, and then uses only the self-reported levels", () => {
    const hidden = { showLocation: true, showVerifiedSkills: false };
    const variants = [example.verified, [], [{ skillId: "sql", score: 100, confidence: 100 }, { skillId: "react", score: 95, confidence: 70 }], [{ skillId: "typescript", score: 5, confidence: 90 }]];
    const results = variants.map((verified) => companyViewFit(job, companyView({ ...example, verified }, hidden)));
    for (const r of results) expect(r).toEqual(results[0]);
    expect(results[0]).toEqual(companyViewFit(job, companyView({ ...example, verified: [] }, allShown)));
    // A hidden verified skill the candidate never claimed counts as no evidence at all.
    expect(results[0]?.skills.find((s) => s.skillId === "sql")).toMatchObject({ evidence: "none", credit: 0 });
  });

  it("lets a shown verified score take precedence over the candidate's own claim", () => {
    const profile = { ...example, claimed: [{ skillId: "sql", level: "EXPERT" as const }], verified: [{ skillId: "sql", score: 30, confidence: 80 }] };
    const sql = fitCandidateFromCompanyView(companyView(profile, allShown)).skills.find((s) => s.skillId === "sql");
    expect(sql).toEqual({ skillId: "sql", verified: { score: 30, confidence: 80 }, selfReportedLevel: "EXPERT" });
  });

  it("gives the same fit for random profiles that differ only in what is hidden (300 seeded cases)", () => {
    let seed = 20261130;
    const next = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
    const pick = <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)] as T;
    const skillIds = ["sql", "javascript", "typescript", "react", "excel"];
    const levels: SelfReportedLevel[] = ["BEGINNER", "INTERMEDIATE", "ADVANCED", "EXPERT"];
    const randomVerified = () => skillIds.filter(() => next() < 0.5).map((skillId) => ({ skillId, score: Math.round(next() * 100), confidence: Math.round(next() * 100) }));
    const randomPlace = (): [string | null, string | null] => pick([["Prishtinë", "XK"], ["Prizren", "XK"], ["Tirana", "AL"], [null, "XK"], [null, null]]);

    for (let i = 0; i < 300; i++) {
      const privacy = { showLocation: next() < 0.5, showVerifiedSkills: next() < 0.5 };
      const [city, countryCode] = randomPlace();
      const base: FullProfile = {
        city,
        countryCode,
        workModes: (["ONSITE", "HYBRID", "REMOTE"] as const).filter(() => next() < 0.5),
        employmentTypes: (["FULL_TIME", "PART_TIME", "CONTRACT"] as const).filter(() => next() < 0.5),
        claimed: skillIds.filter(() => next() < 0.5).map((skillId) => ({ skillId, level: pick(levels) })),
        verified: randomVerified(),
      };
      // Change only what this candidate hides.
      const [otherCity, otherCountry] = randomPlace();
      const changed: FullProfile = {
        ...base,
        ...(privacy.showLocation ? {} : { city: otherCity, countryCode: otherCountry }),
        ...(privacy.showVerifiedSkills ? {} : { verified: randomVerified() }),
      };
      expect(companyViewFit(job, companyView(changed, privacy))).toEqual(companyViewFit(job, companyView(base, privacy)));
    }
  });
});
