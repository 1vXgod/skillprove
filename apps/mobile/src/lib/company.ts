import { COMPANY_ROLE_SETS, type CompanyRole } from "@skillprove/permissions";

/** The Company hub's sections, in order. Jobs join in the next slice. */
export type CompanySection = "assessments" | "team" | "invitations";

/**
 * Which sections a role sees. Every member reads assessments and the team; only owners and admins
 * see invitations, matching the API (it refuses the others anyway). Mobile is read-only.
 */
export function companySections(role: CompanyRole): CompanySection[] {
  const sections: CompanySection[] = ["assessments", "team"];
  if ((COMPANY_ROLE_SETS.manageCompany as readonly CompanyRole[]).includes(role)) sections.push("invitations");
  return sections;
}
