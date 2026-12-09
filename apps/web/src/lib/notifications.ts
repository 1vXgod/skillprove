import type { NotificationTarget } from "@skillprove/shared";

/** Where a notification opens on the website, and which company to switch to first (if any). */
export interface WebDestination {
  href: string;
  companyId: string | null;
}

/**
 * The website's page for a notification's target, or null when the website has none. The page
 * checks access again; switching company only changes which company is shown.
 */
export function webDestination(target: NotificationTarget | null): WebDestination | null {
  if (!target) return null;
  switch (target.kind) {
    case "myInvitations":
      // Company settings list pending invitations, with or without a company.
      return { href: "/company", companyId: null };
    case "companyVerification":
      return { href: "/company/verification", companyId: target.companyId };
    case "applicant":
      return { href: `/jobs/${encodeURIComponent(target.jobPostId)}/applications/${encodeURIComponent(target.applicationId)}`, companyId: target.companyId };
    case "myApplication":
      // Candidates follow their applications in the mobile app; the website has no page for them.
      return null;
    case "myAssessmentInvitation":
      // Candidates answer invitations in the mobile app (M12 slice 6); the website has no page for them.
      return null;
    case "companyAssessmentInvitation":
      return { href: `/candidates/invitations/${encodeURIComponent(target.invitationId)}`, companyId: target.companyId };
  }
}
