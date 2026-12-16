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
  assessment: { title: "React", skills: [{ skillId: "e1111111-1111-4111-8111-111111111111", name: "React" }], conditions: { questionCount: 12, durationMinutes: 20, writtenQuestionCount: 0 } },
};

describe("invitation consent", () => {
  it("states the retake rule in both languages", () => {
    expect(retakeNotice("en")).toMatch(/replace your earlier verified result/);
    expect(retakeNotice("sq")).toMatch(/zëvendësojë/);
  });

  it("stores the retake notice with what the company will see, and fingerprints both", () => {
    const content = invitationConsentContent(record, details, retakeNotice("en"));
    expect(content.retake).toEqual({ notice: retakeNotice("en"), skillIds: ["e1111111-1111-4111-8111-111111111111"] });
    expect(content.shown).toEqual({ overallScore: true, passed: true, skills: details.assessment.skills, answers: false, conditions: { questionCount: 12, durationMinutes: 20 } });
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

  it("changes the fingerprint when how the test is run changes", () => {
    const base = invitationConsentContent(record, details, retakeNotice("en"));
    const longer = invitationConsentContent(record, { ...details, assessment: { ...details.assessment, conditions: { questionCount: 12, durationMinutes: 30, writtenQuestionCount: 0 } } }, retakeNotice("en"));
    expect(fingerprintConsent(longer)).not.toBe(fingerprintConsent(base));
  });

  it("keeps exact fingerprints", () => {
    // A change here refuses every open preview, so it must be deliberate. Last changed on purpose when
    // the preview began stating how the test is run (assessment integrity, item 4).
    expect(fingerprintConsent(invitationConsentContent(record, details, retakeNotice("en")))).toBe("6d51a9002d7760a43e3c966fafb959ac1209c2dc1dd6957dd5eab0b38e49f044");
    expect(fingerprintConsent(invitationConsentContent(record, details, retakeNotice("sq")))).toBe("664c9af76f0210e4b75ed75d62d85710d7239650fe5cc152c815fcb7313e73c2");
    expect(fingerprintConsent(invitationConsentContent({ ...record, passingScore: null }, details, retakeNotice("en")))).toBe("3111b369f1b8ea27697fec891bc690c561e229ca9c237f1d5d409aa856b50a56");
  });

  it("says reviewers read written answers only when there are written questions, so other fingerprints stay", () => {
    const base = invitationConsentContent(record, details, retakeNotice("en"));
    expect("writtenAnswers" in base.shown).toBe(false);
    const written = invitationConsentContent(record, { ...details, assessment: { ...details.assessment, conditions: { ...details.assessment.conditions, writtenQuestionCount: 2 } } }, retakeNotice("en"));
    expect(written.shown.writtenAnswers).toBe(true);
    // The written count itself is not shown to the company as a condition.
    expect(written.shown.conditions).toEqual({ questionCount: 12, durationMinutes: 20 });
    expect(fingerprintConsent(written)).not.toBe(fingerprintConsent(base));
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
