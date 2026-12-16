import { createTranslator } from "@skillprove/shared/i18n";
import type { InvitationConsent, MyAssessmentInvitation } from "@skillprove/validation";
import { describe, expect, it } from "vitest";
import { invitationAction, invitationRoute, openInvitationCount, previewLines, sortInvitations } from "./invitations";

const en = createTranslator("en");
const sq = createTranslator("sq");
const ATTEMPT = "44444444-5555-4666-8777-888888888888";

const invitation = (id: string, status: MyAssessmentInvitation["status"], attempt: MyAssessmentInvitation["attempt"] = null): MyAssessmentInvitation => ({
  id,
  status,
  company: { id: "11111111-2222-4333-8444-555555555555", name: "Teknika", slug: "teknika" },
  assessment: { id: "22222222-3333-4444-8555-666666666666", title: "JavaScript", skills: [] },
  deadline: "2026-12-20T10:00:00.000Z",
  passingScore: null,
  createdAt: "2026-12-06T10:00:00.000Z",
  acceptedAt: null,
  declinedAt: null,
  expiredAt: null,
  completedAt: null,
  cancelledAt: null,
  attempt,
});

const consent = (overrides: Partial<InvitationConsent> = {}): InvitationConsent => ({
  invitationId: "33333333-4444-4555-8666-777777777777",
  companyId: "11111111-2222-4333-8444-555555555555",
  assessmentId: "22222222-3333-4444-8555-666666666666",
  assessmentVersionId: "55555555-6666-4777-8888-999999999999",
  deadline: "2026-12-20T10:00:00.000Z",
  passingScore: 60,
  shown: {
    overallScore: true,
    passed: true,
    skills: [
      { skillId: "66666666-7777-4888-8999-aaaaaaaaaaaa", name: "JavaScript" },
      { skillId: "77777777-8888-4999-8aaa-bbbbbbbbbbbb", name: "React" },
    ],
    answers: false,
    conditions: { questionCount: 12, durationMinutes: 20 },
  },
  retake: { notice: "Taking this assessment can replace your earlier verified result.", skillIds: [] },
  ...overrides,
});

describe("invitationAction", () => {
  it("asks for an answer while pending, then offers start, continue, or waits for scoring", () => {
    expect(invitationAction(invitation("a", "PENDING"))).toBe("answer");
    expect(invitationAction(invitation("a", "ACCEPTED"))).toBe("start");
    expect(invitationAction(invitation("a", "ACCEPTED", { id: ATTEMPT, status: "IN_PROGRESS" }))).toBe("continue");
    expect(invitationAction(invitation("a", "ACCEPTED", { id: ATTEMPT, status: "SUBMITTED" }))).toBe("scoring");
  });

  it("offers nothing once the invitation is closed or its attempt ran out", () => {
    for (const status of ["COMPLETED", "DECLINED", "EXPIRED", "CANCELLED"] as const) expect(invitationAction(invitation("a", status))).toBe("none");
    expect(invitationAction(invitation("a", "ACCEPTED", { id: ATTEMPT, status: "EXPIRED" }))).toBe("none");
  });
});

describe("sortInvitations and openInvitationCount", () => {
  it("puts pending, then accepted, then the rest first, keeping the order within each", () => {
    const list = [invitation("done", "COMPLETED"), invitation("acc", "ACCEPTED"), invitation("p1", "PENDING"), invitation("dec", "DECLINED"), invitation("p2", "PENDING")];
    expect(sortInvitations(list).map((i) => i.id)).toEqual(["p1", "p2", "acc", "done", "dec"]);
    expect(openInvitationCount(list)).toBe(3);
  });
});

describe("previewLines", () => {
  it("lists the score, pass or fail with the passing score, each skill, how the test is run, and answers never shared", () => {
    const lines = previewLines(en, consent(), "Acme");
    expect(lines.map((l) => [l.text, l.shared])).toEqual([
      [en("myInvitations.preview.score"), true],
      [en("myInvitations.preview.passed", { score: 60 }), true],
      [en("myInvitations.preview.skill", { name: "JavaScript" }), true],
      [en("myInvitations.preview.skill", { name: "React" }), true],
      [en("myInvitations.preview.conditions", { count: 12, minutes: 20 }), true],
      [en("myInvitations.preview.answers"), false],
    ]);
    expect(lines.find((l) => l.key === "conditions")?.text).toContain("12 questions in 20 minutes");
  });

  it("states how the test is run without a time limit for older versions, in both languages", () => {
    for (const t of [en, sq]) {
      const lines = previewLines(t, consent({ shown: { ...consent().shown, conditions: { questionCount: 8, durationMinutes: null } } }), "Acme");
      expect(lines.find((l) => l.key === "conditions")).toEqual({ key: "conditions", text: t("myInvitations.preview.conditionsNoLimit", { count: 8 }), shared: true });
    }
  });

  it("says there is no pass or fail without a passing score, in both languages", () => {
    for (const t of [en, sq]) {
      const lines = previewLines(t, consent({ passingScore: null, shown: { ...consent().shown, passed: false } }), "Acme");
      expect(lines[1]).toEqual({ key: "passed", text: t("myInvitations.preview.noPassingScore"), shared: false });
    }
  });

  it("says reviewers at the company read written answers, and how they are evaluated, in both languages", () => {
    for (const t of [en, sq]) {
      const lines = previewLines(t, consent({ shown: { ...consent().shown, writtenAnswers: true } }), "Acme");
      expect(lines.find((l) => l.key === "answers")).toEqual({ key: "answers", text: t("myInvitations.preview.writtenAnswers", { company: "Acme" }), shared: true });
      expect(lines.find((l) => l.key === "conditions")?.text).toBe(t("myInvitations.preview.conditionsReviewed", { count: 12, minutes: 20 }));
      expect(lines.find((l) => l.key === "answers")?.text).toContain("Acme");
    }
  });
});

describe("invitationRoute", () => {
  it("opens the invitation screen", () => {
    expect(invitationRoute("abc")).toEqual({ pathname: "/invitations/detail", params: { invitationId: "abc" } });
  });
});
