import { describe, expect, it } from "vitest";
import { mobileDestination } from "./notifications";

const companyId = "11111111-2222-4333-8444-555555555555";
const jobPostId = "22222222-3333-4444-8555-666666666666";
const applicationId = "33333333-4444-4555-8666-777777777777";

describe("mobileDestination", () => {
  it("opens invitations in Settings and verification in the Company tab", () => {
    expect(mobileDestination({ kind: "myInvitations" })).toBe("/settings");
    expect(mobileDestination({ kind: "companyVerification", companyId })).toBe("/company");
  });

  it("opens a new application on the company's job, and a candidate's own on their application", () => {
    expect(mobileDestination({ kind: "applicant", companyId, jobPostId, applicationId })).toEqual({ pathname: "/company/job", params: { companyId, jobId: jobPostId } });
    expect(mobileDestination({ kind: "myApplication", jobPostId, applicationId })).toEqual({ pathname: "/jobs/application", params: { applicationId } });
  });

  it("opens a candidate's assessment invitation, and has no screen for a company's (they use the website)", () => {
    const invitationId = "44444444-5555-4666-8777-888888888888";
    expect(mobileDestination({ kind: "myAssessmentInvitation", invitationId })).toEqual({ pathname: "/invitations/detail", params: { invitationId } });
    expect(mobileDestination({ kind: "companyAssessmentInvitation", companyId, invitationId })).toBeNull();
  });

  it("has no screen for an unknown notification", () => {
    expect(mobileDestination(null)).toBeNull();
  });
});
