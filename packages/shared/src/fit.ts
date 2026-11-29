import type { DifficultyLevel, EmploymentType, SelfReportedLevel, WorkMode } from "./candidate";
import { foldSearchText } from "./search-text";
import { levelForScore, VERIFIED_LEVEL_MIN_CONFIDENCE } from "./verified-score";

/**
 * Job fit, version `fit-v1` (Milestone 9; the formula is in docs/STATUS.md, "to be tuned").
 * A pure function: the same inputs always give the same result, and every result carries its
 * version, so a stored fit can always be explained later.
 *
 * Inputs are skills and logistics only. Name, photo, age, gender, nationality, profile languages
 * and education are never inputs; the types below leave no room for them. Salary is never an input.
 *
 * Arithmetic is exact: credits are whole tenths and the weighted sum is a fraction of integers,
 * so a fit at exactly .5 always rounds up and never drifts with floating point.
 */
export const FIT_VERSION = "fit-v1";

/** Beginner 1 … Expert 4. */
const LEVEL_RANK: Record<DifficultyLevel, number> = { BEGINNER: 1, INTERMEDIATE: 2, ADVANCED: 3, EXPERT: 4 };

/**
 * Credit in tenths for a skill at the minimum level or above, 1 below and 2 below; lower or none
 * is 0. Medals are not a separate input: a medal is the verified level, so it would count twice.
 */
const CREDIT_TENTHS = {
  /** Verified with confidence 50 or more: the level the screens (and the medal) show. */
  verified: [10, 6, 3],
  /** Verified with confidence below 50: the level the score falls in, worth less. */
  verified_low_confidence: [7, 4, 2],
  /** Only claimed by the candidate; used only when there is no verified score. */
  self_reported: [5, 3, 1],
} as const;

const WEIGHTS = { required: 70, optional: 15, logistics: 15 } as const;

export type FitEvidence = keyof typeof CREDIT_TENTHS | "none";

export interface FitJobSkill {
  skillId: string;
  isRequired: boolean;
  minimumLevel: DifficultyLevel;
}

export interface FitJob {
  workMode: WorkMode;
  /** Null only for remote jobs (and drafts). */
  city: string | null;
  countryCode: string | null;
  employmentType: EmploymentType;
  skills: FitJobSkill[];
}

export interface FitCandidateSkill {
  skillId: string;
  verified: { score: number; confidence: number } | null;
  selfReportedLevel: SelfReportedLevel | null;
}

export interface FitCandidate {
  city: string | null;
  countryCode: string | null;
  /** Empty means no preference given, which counts half. */
  workModes: WorkMode[];
  employmentTypes: EmploymentType[];
  skills: FitCandidateSkill[];
}

export interface FitSkillResult extends FitJobSkill {
  evidence: FitEvidence;
  /** The candidate's level for this skill, or null without any evidence. */
  candidateLevel: DifficultyLevel | null;
  /** 0 to 1. */
  credit: number;
}

export interface FitRaise extends FitJobSkill {
  /** Fit points gained if this skill were verified at the job's minimum level. */
  gain: number;
}

export interface FitResult {
  version: typeof FIT_VERSION;
  /** 0 to 100. */
  fit: number;
  /** Average credit of required skills, optional skills and logistics (0 to 1); null for an empty group. */
  parts: { required: number | null; optional: number | null; logistics: number };
  /** The weights used: a group with no skills hands its weight to the other. */
  weights: { required: number; optional: number; logistics: number };
  skills: FitSkillResult[];
  /** 0, 0.5 or 1 each. */
  logistics: { workMode: number; employmentType: number; location: number };
  /** Skills below full credit, by how much verifying them at the minimum level would add (largest first). */
  raise: FitRaise[];
}

function skillCredit(jobSkill: FitJobSkill, candidate: FitCandidateSkill | undefined): Omit<FitSkillResult, keyof FitJobSkill> & { tenths: number } {
  let evidence: FitEvidence = "none";
  let level: DifficultyLevel | null = null;
  if (candidate?.verified) {
    const lowConfidence = candidate.verified.confidence < VERIFIED_LEVEL_MIN_CONFIDENCE;
    evidence = lowConfidence ? "verified_low_confidence" : "verified";
    level = levelForScore(candidate.verified.score);
  } else if (candidate?.selfReportedLevel) {
    evidence = "self_reported";
    level = candidate.selfReportedLevel;
  }
  if (evidence === "none" || level === null) return { evidence, candidateLevel: null, credit: 0, tenths: 0 };
  const below = Math.max(0, LEVEL_RANK[jobSkill.minimumLevel] - LEVEL_RANK[level]);
  const tenths = CREDIT_TENTHS[evidence][below] ?? 0;
  return { evidence, candidateLevel: level, credit: tenths / 10, tenths };
}

/** A listed preference: 1 when it includes the job's value, 0 when it does not, 0.5 when empty. */
const preferenceTenths = <T>(preferred: readonly T[], value: T) => (preferred.length === 0 ? 5 : preferred.includes(value) ? 10 : 0);

/**
 * Remote jobs fit everywhere. Otherwise the same city (ignoring case and Albanian marks) in the
 * same country is 1 and the same country 0.5. A candidate without a country counts 0.5; one
 * without a city gets at most the country's 0.5.
 */
function locationTenths(job: FitJob, candidate: FitCandidate): number {
  if (job.workMode === "REMOTE") return 10;
  if (!candidate.countryCode) return 5;
  if (!job.countryCode || job.countryCode !== candidate.countryCode) return 0;
  const sameCity = Boolean(job.city?.trim() && candidate.city?.trim()) && foldSearchText(job.city ?? "") === foldSearchText(candidate.city ?? "");
  return sameCity ? 10 : 5;
}

/** Rounds num/den to the nearest integer, halves up, without floating point. */
const roundRatio = (num: number, den: number) => Math.floor((2 * num + den) / (2 * den));

/** The fit for given credits in tenths. Shared by the result and the "what would raise it" list. */
function fitFor(required: number[], optional: number[], logisticsTenths: number[]): { fit: number; weights: FitResult["weights"] } {
  let wR: number = WEIGHTS.required;
  let wO: number = WEIGHTS.optional;
  if (optional.length === 0) [wR, wO] = [wR + wO, 0];
  else if (required.length === 0) [wR, wO] = [0, wR + wO];
  const wG = WEIGHTS.logistics;
  const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
  // fit = (wR·ΣR/nR + wO·ΣO/nO + wG·ΣG/3) / 10, over the common denominator nR·nO·3·10.
  const nR = Math.max(1, required.length);
  const nO = Math.max(1, optional.length);
  const num = wR * sum(required) * nO * 3 + wO * sum(optional) * nR * 3 + wG * sum(logisticsTenths) * nR * nO;
  const den = nR * nO * 3 * 10;
  return { fit: roundRatio(num, den), weights: { required: wR, optional: wO, logistics: wG } };
}

export function calculateFit(job: FitJob, candidate: FitCandidate): FitResult {
  const bySkill = new Map<string, FitCandidateSkill>();
  for (const skill of candidate.skills) if (!bySkill.has(skill.skillId)) bySkill.set(skill.skillId, skill);

  const scored = job.skills.map((jobSkill) => ({ jobSkill, ...skillCredit(jobSkill, bySkill.get(jobSkill.skillId)) }));
  const tenthsOf = (isRequired: boolean, override?: { index: number; tenths: number }) =>
    scored.flatMap((s, index) => (s.jobSkill.isRequired === isRequired ? [override?.index === index ? override.tenths : s.tenths] : []));

  const logistics = {
    workMode: preferenceTenths(candidate.workModes, job.workMode),
    employmentType: preferenceTenths(candidate.employmentTypes, job.employmentType),
    location: locationTenths(job, candidate),
  };
  const logisticsTenths = [logistics.workMode, logistics.employmentType, logistics.location];
  const { fit, weights } = fitFor(tenthsOf(true), tenthsOf(false), logisticsTenths);

  const raise = scored
    .flatMap((s, index): FitRaise[] => {
      if (s.tenths >= 10) return [];
      const better = fitFor(tenthsOf(true, { index, tenths: 10 }), tenthsOf(false, { index, tenths: 10 }), logisticsTenths).fit;
      return better > fit ? [{ ...s.jobSkill, gain: better - fit }] : [];
    })
    .sort((a, b) => b.gain - a.gain || Number(b.isRequired) - Number(a.isRequired) || a.skillId.localeCompare(b.skillId));

  const average = (tenths: number[]) => (tenths.length === 0 ? null : tenths.reduce((a, b) => a + b, 0) / tenths.length / 10);
  return {
    version: FIT_VERSION,
    fit,
    parts: { required: average(tenthsOf(true)), optional: average(tenthsOf(false)), logistics: average(logisticsTenths) ?? 0 },
    weights,
    skills: scored.map(({ jobSkill, evidence, candidateLevel, credit }) => ({ ...jobSkill, evidence, candidateLevel, credit })),
    logistics: { workMode: logistics.workMode / 10, employmentType: logistics.employmentType / 10, location: logistics.location / 10 },
    raise,
  };
}
