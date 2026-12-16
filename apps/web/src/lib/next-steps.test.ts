import { describe, expect, it } from "vitest";
import { isNewCandidate, nextStepHref } from "./next-steps";

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;

describe("nextStepHref", () => {
  it("links items that have a page on the website", () => {
    expect(nextStepHref({ kind: "continueAttempt", attemptId: id(1), title: "SQL" })).toBe(`/take/${id(1)}`);
    expect(nextStepHref({ kind: "companyInvitations", count: 1 })).toBe("/company");
    expect(nextStepHref({ kind: "finishProfile", item: "skills", percent: 40 })).toBe("/skill-passport");
    expect(nextStepHref({ kind: "finishProfile", item: "headline", percent: 40 })).toBe("/profile");
    expect(nextStepHref({ kind: "raiseFit", assessmentId: id(2), assessmentTitle: "SQL", skillName: "SQL", gain: 9, jobId: id(3), jobTitle: "Dev" })).toBe("/take");
  });

  it("has no page for jobs and applications, which candidates use in the app", () => {
    expect(nextStepHref({ kind: "jobFit", jobId: id(3), title: "Dev", companyName: "Teknika", fit: 80 })).toBeNull();
    expect(nextStepHref({ kind: "applicationUpdate", notificationId: id(4), applicationId: id(5), status: "DECLINED" })).toBeNull();
    expect(nextStepHref({ kind: "assessmentInvitation", invitationId: id(6), companyName: "Teknika", assessmentTitle: "SQL", deadline: "2026-12-20T10:00:00.000Z" })).toBeNull();
  });
});

describe("isNewCandidate", () => {
  it("is true only while the profile does not exist yet", () => {
    expect(isNewCandidate([{ kind: "finishProfile", item: "profile", percent: 0 }])).toBe(true);
    expect(isNewCandidate([{ kind: "companyInvitations", count: 1 }])).toBe(false);
  });
});
