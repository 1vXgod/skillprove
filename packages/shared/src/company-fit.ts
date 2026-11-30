import type { EmploymentType, SelfReportedLevel, WorkMode } from "./candidate";
import { calculateFit, type FitCandidate, type FitCandidateSkill, type FitJob, type FitResult } from "./fit";

/**
 * The parts of a candidate profile, as a company sees it, that fit reads (Milestone 10, decided
 * 2026-11-30). Structurally the same fields as the view `getCandidateView` and `getProfilePreview`
 * return, so they can be passed straight in. Sections the candidate hides are null there:
 * `location` without "show location", `verifiedSkills` without "show verified skills".
 * Self-reported skills and availability are always part of that view.
 */
export interface CompanyViewOfCandidate {
  location: { city: string | null; countryCode: string } | null;
  availability: { workModes: readonly WorkMode[]; employmentTypes: readonly EmploymentType[] };
  selfReportedSkills: readonly { skill: { id: string }; level: SelfReportedLevel }[];
  verifiedSkills: readonly { skill: { id: string }; score: number; confidence: number }[] | null;
}

/**
 * Fit inputs built only from what the company sees, so the fit a company gets can never reveal what
 * the candidate hid. A hidden location reads as no location, and hidden verified skills leave only
 * the self-reported levels: exactly the credit fit-v1 gives a candidate who never entered them.
 * As in the candidate's own fit, a verified score takes precedence over a self-reported level.
 */
export function fitCandidateFromCompanyView(view: CompanyViewOfCandidate): FitCandidate {
  const skills = new Map<string, FitCandidateSkill>();
  for (const s of view.selfReportedSkills) skills.set(s.skill.id, { skillId: s.skill.id, verified: null, selfReportedLevel: s.level });
  for (const v of view.verifiedSkills ?? []) {
    skills.set(v.skill.id, { skillId: v.skill.id, verified: { score: v.score, confidence: v.confidence }, selfReportedLevel: skills.get(v.skill.id)?.selfReportedLevel ?? null });
  }
  return {
    city: view.location?.city ?? null,
    countryCode: view.location?.countryCode ?? null,
    workModes: [...view.availability.workModes],
    employmentTypes: [...view.availability.employmentTypes],
    skills: [...skills.values()],
  };
}

/** The fit a company sees for a job: the snapshot stored when the candidate applies. */
export function companyViewFit(job: FitJob, view: CompanyViewOfCandidate): FitResult {
  return calculateFit(job, fitCandidateFromCompanyView(view));
}
