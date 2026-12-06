import type { AssessmentInvitationRecord } from "@skillprove/database";
import { describe, expect, it } from "vitest";
import { fingerprintConsent, invitationConsentContent, retakeNotice } from "./invitations";

const record = {
  id: "a1111111-1111-4111-8111-111111111111",
  companyId: "b1111111-1111-4111-8111-111111111111",
  assessmentId: "c1111111-1111-4111-8111-111111111111",
  assessmentVersionId: "d1111111-1111-4111-8111-111111111111",
  deadline: new Date("2026-12-20T10:00:00.000Z"),
  passingScore: 70,
} as AssessmentInvitationRecord;
const details = {
  company: { id: record.companyId, name: "Teknika", slug: "teknika" },
  assessment: { title: "React", skills: [{ skillId: "e1111111-1111-4111-8111-111111111111", name: "React" }] },
};

describe("invitation consent", () => {
  it("states the retake rule in both languages", () => {
    expect(retakeNotice("en")).toMatch(/replace your earlier verified result/);
    expect(retakeNotice("sq")).toMatch(/zëvendësojë/);
  });

  it("stores the retake notice with what the company will see, and fingerprints both", () => {
    const content = invitationConsentContent(record, details, retakeNotice("en"));
    expect(content.retake).toEqual({ notice: retakeNotice("en"), skillIds: ["e1111111-1111-4111-8111-111111111111"] });
    expect(content.shown).toEqual({ overallScore: true, passed: true, skills: details.assessment.skills, answers: false });
    expect(fingerprintConsent(invitationConsentContent(record, details, retakeNotice("en")))).toBe(fingerprintConsent(content));
  });

  it("changes the fingerprint when the retake part changes", () => {
    const base = invitationConsentContent(record, details, retakeNotice("en"));
    const otherNotice = invitationConsentContent(record, details, "A different notice.");
    const otherSkills = { ...base, retake: { ...base.retake, skillIds: [] } };
    expect(fingerprintConsent(otherNotice)).not.toBe(fingerprintConsent(base));
    expect(fingerprintConsent(otherSkills)).not.toBe(fingerprintConsent(base));
    expect(fingerprintConsent(invitationConsentContent(record, details, retakeNotice("sq")))).not.toBe(fingerprintConsent(base));
  });

  it("shows pass or fail only with a passing score", () => {
    expect(invitationConsentContent({ ...record, passingScore: null }, details, retakeNotice("en")).shown.passed).toBe(false);
  });
});
