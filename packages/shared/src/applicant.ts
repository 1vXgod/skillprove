/**
 * What a company sees of an applicant (Milestone 10, decided 2026-11-30). The base is only the
 * consent record: exactly what the candidate confirmed when applying. Sections the candidate has
 * hidden since are blanked (the record intersected with their current settings, also if the profile
 * has since gone private). Nothing is ever added beyond the record. After a withdrawal the company
 * sees only the status and dates. Pure, so every rule is tested.
 */

/** The candidate's current section settings, as `getCandidateView` applies them. */
export interface SharingSettings {
  showLocation: boolean;
  showContactEmail: boolean;
  showPhoneNumber: boolean;
  showExperience: boolean;
  showEducation: boolean;
  showVerifiedSkills: boolean;
  /** Portfolio items still marked visible. */
  visiblePortfolioIds: readonly string[];
}

/** The sections of the recorded profile these settings control; everything else passes unchanged. */
export interface SharedProfileSections {
  location: unknown;
  contact: { email: string | null; phoneNumber: string | null; linkedinUrl: string | null; githubUrl: string | null; websiteUrl: string | null } | null;
  experiences: readonly unknown[] | null;
  education: readonly unknown[] | null;
  certificates: readonly unknown[] | null;
  portfolio: readonly { id: string }[];
  verifiedSkills: readonly unknown[] | null;
}

/**
 * The recorded profile with every section the candidate has hidden since blanked, the same way
 * `getCandidateView` leaves it out: null sections, contact fields per setting, portfolio items only
 * while still visible. Always a subset of the record.
 */
export function intersectSharedProfile<T extends SharedProfileSections>(recorded: T, now: SharingSettings): T {
  const email = now.showContactEmail;
  const phone = now.showPhoneNumber;
  const contact =
    recorded.contact && (email || phone)
      ? {
          email: email ? recorded.contact.email : null,
          phoneNumber: phone ? recorded.contact.phoneNumber : null,
          linkedinUrl: email ? recorded.contact.linkedinUrl : null,
          githubUrl: email ? recorded.contact.githubUrl : null,
          websiteUrl: email ? recorded.contact.websiteUrl : null,
        }
      : null;
  const visible = new Set(now.visiblePortfolioIds);
  return {
    ...recorded,
    location: now.showLocation ? recorded.location : null,
    contact,
    experiences: now.showExperience ? recorded.experiences : null,
    education: now.showEducation ? recorded.education : null,
    certificates: now.showEducation ? recorded.certificates : null,
    portfolio: recorded.portfolio.filter((item) => visible.has(item.id)),
    verifiedSkills: now.showVerifiedSkills ? recorded.verifiedSkills : null,
  };
}

/** One skill row of the recorded fit breakdown. */
export interface FitSnapshotSkill {
  evidence: "verified" | "verified_low_confidence" | "self_reported" | "none";
  candidateLevel: string | null;
  credit: number;
}

/** A fit breakdown row whose details are hidden because they came from a section hidden since. */
export type RedactedFitSkill<S extends FitSnapshotSkill> = Omit<S, "evidence" | "candidateLevel" | "credit"> & { evidence: S["evidence"] | null; candidateLevel: string | null; credit: number | null };

/**
 * The recorded fit breakdown, with the details that came from sections hidden since left out: a
 * skill whose evidence was a verified score (once verified skills are hidden), and the location
 * match (once location is hidden). The fit number stays: it is the dated snapshot the candidate
 * agreed to share.
 */
export function redactFitSnapshot<S extends FitSnapshotSkill, F extends { skills: readonly S[]; logistics: { workMode: number; employmentType: number; location: number } }>(
  recorded: F,
  now: Pick<SharingSettings, "showLocation" | "showVerifiedSkills">,
): Omit<F, "skills" | "logistics"> & { skills: RedactedFitSkill<S>[]; logistics: { workMode: number; employmentType: number; location: number | null } } {
  const fromVerified = (s: S) => s.evidence === "verified" || s.evidence === "verified_low_confidence";
  return {
    ...recorded,
    logistics: { ...recorded.logistics, location: now.showLocation ? recorded.logistics.location : null },
    skills: recorded.skills.map((s) => (now.showVerifiedSkills || !fromVerified(s) ? s : { ...s, evidence: null, candidateLevel: null, credit: null })),
  };
}

/** Statuses after which the company sees only the status and dates. */
export const isWithdrawn = (status: string) => status === "WITHDRAWN";

/** The company's actions, matching the database rules: declined and withdrawn are final, and shortlisting happens once. */
export const canShortlist = (status: string) => status === "SUBMITTED" || status === "VIEWED";
export const canDecline = (status: string) => status === "SUBMITTED" || status === "VIEWED" || status === "SHORTLISTED";
/** Not yet opened by anyone in the company. */
export const isNewApplication = (status: string) => status === "SUBMITTED";
