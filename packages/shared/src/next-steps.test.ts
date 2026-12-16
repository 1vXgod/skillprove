import { describe, expect, it } from "vitest";
import { nextSteps, NEXT_STEPS_MAX_ITEMS, type NextStepsInput, type NextStepsJob } from "./next-steps";
import { profileCompleteness } from "./profile-completeness";

const complete = profileCompleteness(
  { headline: "Dev", biography: "Bio", city: "Prishtinë", experiences: [1], education: [1], languages: [1], availability: { employmentTypes: ["FULL_TIME"], workModes: [] } },
  3,
);
const job = (id: string, fit: number, raise: NextStepsJob["raise"] = []): NextStepsJob => ({ jobId: id, title: `Job ${id}`, companyName: "Teknika", fit, raise });
const assessment = (id: string) => ({ assessmentId: id, title: `Test ${id}` });
const empty: NextStepsInput = { openAttempt: null, assessmentInvitations: [], applicationUpdates: [], pendingInvitations: 0, completeness: complete, jobs: [] };

describe("nextSteps", () => {
  it("has nothing to suggest for a complete profile with nothing going on", () => {
    expect(nextSteps(empty)).toEqual([]);
  });

  it("asks a new candidate to create a profile first", () => {
    expect(nextSteps({ ...empty, completeness: profileCompleteness(null, 0) })).toEqual([{ kind: "finishProfile", item: "profile", percent: 0 }]);
  });

  it("puts an attempt in progress first, then application updates, invitations and the next profile item", () => {
    const steps = nextSteps({
      ...empty,
      openAttempt: { attemptId: "at1", assessmentId: "as1", title: "SQL" },
      applicationUpdates: [
        { notificationId: "n1", applicationId: "a1", status: "SHORTLISTED" },
        { notificationId: "n2", applicationId: "a2", status: "DECLINED" },
        { notificationId: "n3", applicationId: "a3", status: "DECLINED" },
      ],
      pendingInvitations: 2,
      completeness: profileCompleteness({ headline: null, biography: null, city: null, experiences: [], education: [], languages: [], availability: { employmentTypes: [], workModes: [] } }, 0),
    });
    expect(steps.map((s) => s.kind)).toEqual(["continueAttempt", "applicationUpdate", "applicationUpdate", "companyInvitations", "finishProfile"]);
    // At most two application updates; the newest come first.
    expect(steps.filter((s) => s.kind === "applicationUpdate").map((s) => (s.kind === "applicationUpdate" ? s.applicationId : ""))).toEqual(["a1", "a2"]);
    expect(steps[3]).toEqual({ kind: "companyInvitations", count: 2 });
    expect(steps[4]).toMatchObject({ kind: "finishProfile", item: "headline" });
  });

  it("suggests jobs at fit 70 or more, at most three, best first", () => {
    const steps = nextSteps({ ...empty, jobs: [job("a", 91), job("b", 70), job("c", 69), job("d", 95)] });
    expect(steps).toEqual([
      { kind: "jobFit", jobId: "a", title: "Job a", companyName: "Teknika", fit: 91 },
      { kind: "jobFit", jobId: "b", title: "Job b", companyName: "Teknika", fit: 70 },
    ]);
  });

  it("suggests the takeable assessment with the largest gain across the top jobs, also below 70", () => {
    const steps = nextSteps({
      ...empty,
      jobs: [
        job("a", 64, [
          { skillName: "SQL", gain: 12, assessment: assessment("sql") },
          { skillName: "Excel", gain: 20, assessment: null },
        ]),
        job("b", 50, [{ skillName: "React", gain: 18, assessment: assessment("react") }]),
      ],
    });
    expect(steps).toEqual([{ kind: "raiseFit", assessmentId: "react", assessmentTitle: "Test react", skillName: "React", gain: 18, jobId: "b", jobTitle: "Job b" }]);
  });

  it("puts up to two assessment invitations right after an attempt in progress, in the order given", () => {
    const invite = (id: string) => ({ invitationId: id, companyName: "Teknika", assessmentTitle: `Test ${id}`, deadline: "2026-12-20T10:00:00.000Z" });
    const steps = nextSteps({
      ...empty,
      openAttempt: { attemptId: "at1", assessmentId: "as1", title: "SQL" },
      assessmentInvitations: [invite("i1"), invite("i2"), invite("i3")],
      applicationUpdates: [{ notificationId: "n1", applicationId: "a1", status: "SHORTLISTED" }],
    });
    expect(steps.map((s) => s.kind)).toEqual(["continueAttempt", "assessmentInvitation", "assessmentInvitation", "applicationUpdate"]);
    expect(steps[1]).toEqual({ kind: "assessmentInvitation", ...invite("i1") });
    expect(steps[2]).toMatchObject({ invitationId: "i2" });
  });

  it("does not suggest raising with the assessment already in progress", () => {
    const steps = nextSteps({ ...empty, openAttempt: { attemptId: "at1", assessmentId: "sql", title: "Test sql" }, jobs: [job("a", 60, [{ skillName: "SQL", gain: 12, assessment: assessment("sql") }])] });
    expect(steps.map((s) => s.kind)).toEqual(["continueAttempt"]);
  });

  it("never lists more than six items", () => {
    const steps = nextSteps({
      openAttempt: { attemptId: "at1", assessmentId: "x", title: "X" },
      assessmentInvitations: [],
      applicationUpdates: [
        { notificationId: "n1", applicationId: "a1", status: "SHORTLISTED" },
        { notificationId: "n2", applicationId: "a2", status: "SHORTLISTED" },
      ],
      pendingInvitations: 1,
      completeness: profileCompleteness(null, 0),
      jobs: [job("a", 90, [{ skillName: "SQL", gain: 5, assessment: assessment("sql") }]), job("b", 85), job("c", 80)],
    });
    expect(steps).toHaveLength(NEXT_STEPS_MAX_ITEMS);
    expect(steps.at(-1)?.kind).toBe("jobFit");
  });
});
