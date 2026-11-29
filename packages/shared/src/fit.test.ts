import { describe, expect, it } from "vitest";
import { calculateFit, FIT_VERSION, type FitCandidate, type FitCandidateSkill, type FitJob } from "./fit";

const verified = (skillId: string, score: number, confidence = 80): FitCandidateSkill => ({ skillId, verified: { score, confidence }, selfReportedLevel: null });
const claimed = (skillId: string, level: FitCandidateSkill["selfReportedLevel"]): FitCandidateSkill => ({ skillId, verified: null, selfReportedLevel: level });

/** The worked example in docs/STATUS.md ("Fit formula fit-v1"). */
const backendJob: FitJob = {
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
const exampleCandidate: FitCandidate = {
  city: "Prishtinë",
  countryCode: "XK",
  workModes: ["HYBRID", "REMOTE"],
  employmentTypes: ["FULL_TIME"],
  skills: [verified("sql", 70), verified("javascript", 45), claimed("typescript", "ADVANCED")],
};

describe("calculateFit (fit-v1)", () => {
  it("gives the worked example 64%, with its breakdown and version", () => {
    const result = calculateFit(backendJob, exampleCandidate);
    expect(result).toMatchObject({ version: FIT_VERSION, fit: 64, weights: { required: 70, optional: 15, logistics: 15 }, logistics: { workMode: 1, employmentType: 1, location: 1 } });
    expect(result.version).toBe("fit-v1");
    expect(result.parts.required).toBeCloseTo(0.7);
    expect(result.parts.optional).toBe(0);
    expect(result.parts.logistics).toBe(1);
    expect(result.skills.map((s) => [s.skillId, s.evidence, s.candidateLevel, s.credit])).toEqual([
      ["sql", "verified", "ADVANCED", 1],
      ["javascript", "verified", "INTERMEDIATE", 0.6],
      ["typescript", "self_reported", "ADVANCED", 0.5],
      ["react", "none", null, 0],
    ]);
  });

  it("says what would raise it: React +15, TypeScript +12, JavaScript +9, and nothing for full credit", () => {
    expect(calculateFit(backendJob, exampleCandidate).raise.map((r) => [r.skillId, r.gain])).toEqual([
      ["react", 15],
      ["typescript", 12],
      ["javascript", 9],
    ]);
    const perfect: FitCandidate = { ...exampleCandidate, skills: backendJob.skills.map((s) => verified(s.skillId, 90)) };
    expect(calculateFit(backendJob, perfect)).toMatchObject({ fit: 100, raise: [] });
  });

  it("follows the credit table for each kind of evidence", () => {
    const credit = (minimumLevel: FitJob["skills"][number]["minimumLevel"], skill: FitCandidateSkill) =>
      calculateFit({ ...backendJob, skills: [{ skillId: skill.skillId, isRequired: true, minimumLevel }] }, { ...exampleCandidate, skills: [skill] }).skills[0]!.credit;
    // Verified, confidence 50 or more: 1.0, 0.6, 0.3, then 0.
    expect([credit("ADVANCED", verified("x", 85)), credit("ADVANCED", verified("x", 45)), credit("EXPERT", verified("x", 45)), credit("EXPERT", verified("x", 10))]).toEqual([1, 0.6, 0.3, 0]);
    // Verified, confidence below 50: 0.7, 0.4, 0.2 (level from the score).
    expect([credit("ADVANCED", verified("x", 65, 40)), credit("ADVANCED", verified("x", 45, 40)), credit("ADVANCED", verified("x", 10, 40))]).toEqual([0.7, 0.4, 0.2]);
    // Self-reported only: 0.5, 0.3, 0.1, then 0.
    expect([credit("ADVANCED", claimed("x", "EXPERT")), credit("ADVANCED", claimed("x", "INTERMEDIATE")), credit("ADVANCED", claimed("x", "BEGINNER")), credit("EXPERT", claimed("x", "BEGINNER"))]).toEqual([0.5, 0.3, 0.1, 0]);
    // A verified score always wins over a claim, even a higher one.
    expect(credit("ADVANCED", { skillId: "x", verified: { score: 20, confidence: 80 }, selfReportedLevel: "EXPERT" })).toBe(0.3);
  });

  it("gives the optional weight to required skills when a job has no optional skills", () => {
    const job: FitJob = { ...backendJob, skills: backendJob.skills.filter((s) => s.isRequired) };
    const result = calculateFit(job, exampleCandidate);
    expect(result.weights).toEqual({ required: 85, optional: 0, logistics: 15 });
    expect(result.parts.optional).toBeNull();
    // 85 × 0.7 + 15 = 74.5, which rounds up to 75.
    expect(result.fit).toBe(75);
  });

  it("counts empty preferences as half, and a candidate without a city at most half for location", () => {
    const job: FitJob = { ...backendJob, skills: [{ skillId: "sql", isRequired: true, minimumLevel: "INTERMEDIATE" }] };
    const empty: FitCandidate = { city: null, countryCode: "XK", workModes: [], employmentTypes: [], skills: [verified("sql", 70)] };
    const result = calculateFit(job, empty);
    expect(result.logistics).toEqual({ workMode: 0.5, employmentType: 0.5, location: 0.5 });
    // 85 × 1 + 15 × 0.5 = 92.5: halves round up.
    expect(result.fit).toBe(93);
    expect(calculateFit(job, { ...empty, countryCode: null }).logistics.location).toBe(0.5);
  });

  it("scores location: remote fits everywhere; same city ignores case and Albanian marks; another country is 0", () => {
    const location = (job: Partial<FitJob>, candidate: Partial<FitCandidate>) => calculateFit({ ...backendJob, ...job }, { ...exampleCandidate, ...candidate }).logistics.location;
    expect(location({ workMode: "REMOTE", city: null, countryCode: null }, { city: "Berlin", countryCode: "DE" })).toBe(1);
    expect(location({}, { city: "  prishtine " })).toBe(1);
    expect(location({}, { city: "Prizren" })).toBe(0.5);
    expect(location({}, { city: "Tirana", countryCode: "AL" })).toBe(0);
    expect(location({ workMode: "ONSITE" }, { workModes: ["REMOTE"] })).toBe(1);
  });

  it("scores work mode and employment type against the listed preferences", () => {
    const logistics = calculateFit({ ...backendJob, workMode: "ONSITE", employmentType: "PART_TIME" }, exampleCandidate).logistics;
    expect([logistics.workMode, logistics.employmentType]).toEqual([0, 0]);
  });

  it("is deterministic and never needs personal details", () => {
    // The candidate type has no name, photo, age, gender, nationality, languages or education;
    // extra fields passed anyway change nothing.
    const withExtras = { ...exampleCandidate, fullName: "Someone", gender: "x", nationality: "XK", education: ["MSc"] } as FitCandidate;
    expect(calculateFit(backendJob, withExtras)).toEqual(calculateFit(backendJob, exampleCandidate));
  });

  it("handles a job with only optional skills, or none at all", () => {
    const optionalOnly: FitJob = { ...backendJob, skills: [{ skillId: "react", isRequired: false, minimumLevel: "BEGINNER" }] };
    expect(calculateFit(optionalOnly, { ...exampleCandidate, skills: [verified("react", 50)] })).toMatchObject({ fit: 100, weights: { required: 0, optional: 85, logistics: 15 } });
    expect(calculateFit({ ...backendJob, skills: [] }, exampleCandidate)).toMatchObject({ fit: 15, raise: [] });
  });
});
