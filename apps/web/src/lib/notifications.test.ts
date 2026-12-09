import { describe, expect, it } from "vitest";
import { webDestination } from "./notifications";

const companyId = "11111111-2222-4333-8444-555555555555";
const jobPostId = "22222222-3333-4444-8555-666666666666";
const applicationId = "33333333-4444-4555-8666-777777777777";

describe("webDestination", () => {
  it("opens invitations in company settings, and verification for that company", () => {
    expect(webDestination({ kind: "myInvitations" })).toEqual({ href: "/company", companyId: null });
    expect(webDestination({ kind: "companyVerification", companyId })).toEqual({ href: "/company/verification", companyId });
  });

  it("opens a new application itself, switching to the job's company", () => {
    expect(webDestination({ kind: "applicant", companyId, jobPostId, applicationId })).toEqual({ href: `/jobs/${jobPostId}/applications/${applicationId}`, companyId });
  });

  it("opens the company's invitation, switching to that company", () => {
    const invitationId = "44444444-5555-4666-8777-888888888888";
    expect(webDestination({ kind: "companyAssessmentInvitation", companyId, invitationId })).toEqual({ href: `/candidates/invitations/${invitationId}`, companyId });
  });

  it("has no page for a candidate's own application or invitation, or an unknown notification", () => {
    expect(webDestination({ kind: "myApplication", jobPostId, applicationId })).toBeNull();
    expect(webDestination({ kind: "myAssessmentInvitation", invitationId: applicationId })).toBeNull();
    expect(webDestination(null)).toBeNull();
  });
});
