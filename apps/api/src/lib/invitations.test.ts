import type { AssessmentInvitationRecord } from "@skillprove/database";
import { describe, expect, it } from "vitest";
import { compactResult, consentedResult, fingerprintConsent, invitationConsentContent, retakeNotice } from "./invitations";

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

  it("keeps the exact fingerprints it had before the builder moved to the database package", () => {
    // Recorded from the API's own builder before the move; a change here would refuse every open preview.
    expect(fingerprintConsent(invitationConsentContent(record, details, retakeNotice("en")))).toBe("764230d5e2b6d4c077d5a082d2d8bd17e872fe12ab6ad55d2d062ce229ba6bda");
    expect(fingerprintConsent(invitationConsentContent(record, details, retakeNotice("sq")))).toBe("271f6dc0524c85fe8b180f67fc0cf24eeb6456241dfb381a1f3212e1b0239591");
    expect(fingerprintConsent(invitationConsentContent({ ...record, passingScore: null }, details, retakeNotice("en")))).toBe("2efdb1d3e87170ea447706368cba822f4c74b24d8b7e82de09d347f8f0d082fc");
  });

  it("shows pass or fail only with a passing score", () => {
    expect(invitationConsentContent({ ...record, passingScore: null }, details, retakeNotice("en")).shown.passed).toBe(false);
  });
});

describe("the consent guard on results", () => {
  const react = "e1111111-1111-4111-8111-111111111111";
  const node = "f1111111-1111-4111-8111-111111111111";
  const names = new Map([[react, "React"], [node, "Node.js"]]);
  const completed = (shown: unknown) =>
    ({
      ...record,
      status: "COMPLETED",
      completedAt: new Date("2026-12-10T10:00:00.000Z"),
      resultScore: 82,
      resultPassed: true,
      resultSkills: [
        { skillId: react, status: "verified", level: "ADVANCED", medal: "GOLD" },
        { skillId: node, status: "pending", level: null, medal: null },
      ],
      consentShown: { shown, consentedAt: "2026-12-09T10:00:00.000Z" },
    }) as unknown as AssessmentInvitationRecord;
  const both = (r: AssessmentInvitationRecord) => {
    const detail = consentedResult(r, names);
    return { detail, list: compactResult(detail) };
  };

  it("shows everything the consent showed, in the detail and the list", () => {
    expect(both(completed({ overallScore: true, passed: true, skills: [{ skillId: react }, { skillId: node }], answers: false }))).toEqual({
      detail: {
        overallScore: 82,
        passed: true,
        skills: [
          { skillId: react, name: "React", status: "verified", level: "ADVANCED", medal: "GOLD" },
          { skillId: node, name: "Node.js", status: "pending", level: null, medal: null },
        ],
        completedAt: "2026-12-10T10:00:00.000Z",
      },
      list: { overallScore: 82, passed: true },
    });
  });

  it("never shows a part the consent left out, in the detail or the list", () => {
    expect(both(completed({ overallScore: true, passed: false, skills: [{ skillId: react }] }))).toEqual({
      detail: { overallScore: 82, skills: [expect.objectContaining({ skillId: react })], completedAt: "2026-12-10T10:00:00.000Z" },
      list: { overallScore: 82 },
    });
    expect(both(completed({ skills: [] }))).toEqual({ detail: { skills: [], completedAt: "2026-12-10T10:00:00.000Z" }, list: {} });
    // Anything but true counts as not shown, and a missing or malformed consent shows nothing.
    expect(both(completed({ overallScore: "yes", passed: 1, skills: "all" })).list).toEqual({});
    expect(both({ ...completed(null), consentShown: null } as AssessmentInvitationRecord)).toEqual({ detail: { skills: [], completedAt: "2026-12-10T10:00:00.000Z" }, list: {} });
  });

  it("shows nothing before completion, whatever the consent says", () => {
    for (const status of ["PENDING", "ACCEPTED", "DECLINED", "EXPIRED", "CANCELLED"]) {
      expect(both({ ...completed({ overallScore: true, passed: true, skills: [{ skillId: react }] }), status } as AssessmentInvitationRecord)).toEqual({ detail: null, list: null });
    }
  });
});
