import type { NotificationTarget } from "@skillprove/shared";
import type { Href } from "expo-router";
import { invitationRoute } from "./invitations";

/**
 * The app's screen for a notification's target, or null when there is none. The screen checks
 * access again.
 */
export function mobileDestination(target: NotificationTarget | null): Href | null {
  if (!target) return null;
  switch (target.kind) {
    case "myInvitations":
      // Settings lists pending invitations for everyone; the Company tab is only there for members.
      return "/settings";
    case "companyVerification":
      // The Company tab shows the verification status. It opens on the first company, which is the
      // right one for most people; the tab's switcher covers the rest.
      return "/company";
    case "applicant":
      // The applicants screen comes with the website's in M10 slice 7; until then, the job.
      return { pathname: "/company/job", params: { companyId: target.companyId, jobId: target.jobPostId } };
    case "myApplication":
      // The application, not the job: it stays readable once the job is closed.
      return { pathname: "/jobs/application", params: { applicationId: target.applicationId } };
    case "myAssessmentInvitation":
      return invitationRoute(target.invitationId);
    case "companyAssessmentInvitation":
      // Companies follow invitations on the website (M12 slice 5).
      return null;
  }
}
