import { describe, expect, it } from "vitest";
import { NOTIFICATION_MESSAGES, presentNotification, unreadBadge } from "./notification";

const company = "11111111-2222-4333-8444-555555555555";
const job = "22222222-3333-4444-8555-666666666666";
const application = "33333333-4444-4555-8666-777777777777";

describe("presentNotification", () => {
  it("leads a company invitation to the user's invitations", () => {
    expect(presentNotification("notifications.companyInvitation", { invitationId: application, companyId: company })).toEqual({
      message: "companyInvitation",
      target: { kind: "myInvitations" },
    });
  });

  it("leads verification decisions to that company's verification", () => {
    for (const template of ["notifications.companyVerified", "notifications.companyRejected"]) {
      expect(presentNotification(template, { companyId: company }).target).toEqual({ kind: "companyVerification", companyId: company });
    }
  });

  it("leads a new application to the company's applicant, and a status change to the candidate's own application", () => {
    expect(presentNotification("notifications.applicationReceived", { companyId: company, jobPostId: job, applicationId: application })).toEqual({
      message: "applicationReceived",
      target: { kind: "applicant", companyId: company, jobPostId: job, applicationId: application },
    });
    for (const template of ["notifications.applicationShortlisted", "notifications.applicationDeclined"]) {
      expect(presentNotification(template, { jobPostId: job, applicationId: application }).target).toEqual({ kind: "myApplication", jobPostId: job, applicationId: application });
    }
  });

  it("keeps only the IDs it needs, lower-cased, and ignores anything else in the payload", () => {
    const target = presentNotification("notifications.companyVerified", { companyId: company.toUpperCase(), name: "Acme", score: 90 }).target;
    expect(target).toEqual({ kind: "companyVerification", companyId: company });
  });

  it("keeps the message but gives no link when an ID is missing or malformed", () => {
    for (const payload of [null, undefined, "x", [company], {}, { companyId: "not-a-uuid" }, { companyId: 42 }, { companyId: company, jobPostId: job }]) {
      expect(presentNotification("notifications.applicationReceived", payload)).toEqual({ message: "applicationReceived", target: null });
    }
  });

  it("leads assessment invitation notifications to the candidate's invitation or the company's", () => {
    const invitationId = "b1111111-1111-4111-8111-111111111111";
    for (const message of ["assessmentInvitationReceived", "assessmentInvitationCancelled"] as const) {
      expect(presentNotification(`notifications.${message}`, { invitationId })).toEqual({ message, target: { kind: "myAssessmentInvitation", invitationId } });
    }
    for (const message of ["assessmentInvitationAccepted", "assessmentInvitationDeclined", "assessmentInvitationExpired", "assessmentInvitationCompleted"] as const) {
      expect(presentNotification(`notifications.${message}`, { companyId: company, invitationId })).toEqual({ message, target: { kind: "companyAssessmentInvitation", companyId: company, invitationId } });
      expect(presentNotification(`notifications.${message}`, { invitationId }).target).toBeNull();
    }
  });

  it("gives neither for unknown templates, so raw keys are never shown", () => {
    for (const template of ["notifications.somethingNew", "companyVerified", "errors.notFound", "notifications.", ""]) {
      expect(presentNotification(template, { companyId: company })).toEqual({ message: null, target: null });
    }
  });

  it("knows every template the API writes", () => {
    expect(NOTIFICATION_MESSAGES).toHaveLength(12);
    for (const message of NOTIFICATION_MESSAGES) expect(presentNotification(`notifications.${message}`, {}).message).toBe(message);
  });
});

describe("unreadBadge", () => {
  it("shows nothing at zero, the number up to 99, then 99+", () => {
    expect(unreadBadge(0)).toBeNull();
    expect(unreadBadge(-1)).toBeNull();
    expect(unreadBadge(Number.NaN)).toBeNull();
    expect(unreadBadge(1)).toBe("1");
    expect(unreadBadge(99)).toBe("99");
    expect(unreadBadge(100)).toBe("99+");
  });
});
