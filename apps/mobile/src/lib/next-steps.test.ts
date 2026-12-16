import { describe, expect, it } from "vitest";
import { COMPLETENESS_ROUTES, isNewCandidate, nextStepRoute } from "./next-steps";

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;

describe("nextStepRoute", () => {
  it("opens each item on its own screen", () => {
    expect(nextStepRoute({ kind: "continueAttempt", attemptId: id(1), title: "SQL" })).toEqual({ pathname: "/take/attempt", params: { attemptId: id(1) } });
    expect(nextStepRoute({ kind: "applicationUpdate", notificationId: id(2), applicationId: id(3), status: "SHORTLISTED" })).toEqual({ pathname: "/jobs/application", params: { applicationId: id(3) } });
    expect(nextStepRoute({ kind: "companyInvitations", count: 2 })).toBe("/settings");
    expect(nextStepRoute({ kind: "assessmentInvitation", invitationId: id(4), companyName: "Teknika", assessmentTitle: "SQL", deadline: "2026-12-20T10:00:00.000Z" })).toEqual({ pathname: "/invitations/detail", params: { invitationId: id(4) } });
    expect(nextStepRoute({ kind: "finishProfile", item: "experience", percent: 40 })).toEqual(COMPLETENESS_ROUTES.experience);
    expect(nextStepRoute({ kind: "jobFit", jobId: id(4), title: "Dev", companyName: "Teknika", fit: 81 })).toEqual({ pathname: "/jobs/detail", params: { jobId: id(4) } });
    expect(nextStepRoute({ kind: "raiseFit", assessmentId: id(5), assessmentTitle: "SQL", skillName: "SQL", gain: 12, jobId: id(4), jobTitle: "Dev" })).toEqual({ pathname: "/skills", params: { view: "take", assessmentId: id(5) } });
  });
});

describe("isNewCandidate", () => {
  it("is true only while the profile does not exist yet", () => {
    expect(isNewCandidate([{ kind: "finishProfile", item: "profile", percent: 0 }])).toBe(true);
    expect(isNewCandidate([{ kind: "finishProfile", item: "headline", percent: 11 }])).toBe(false);
    expect(isNewCandidate([])).toBe(false);
  });
});
