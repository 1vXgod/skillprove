import { describe, expect, it } from "vitest";
import { JOB_APPLICATION_STATUSES } from "./job";
import { canWithdraw, candidateApplicationStatus } from "./my-application";

describe("candidateApplicationStatus", () => {
  it("never tells the candidate that a company opened the application", () => {
    expect(JOB_APPLICATION_STATUSES.map(candidateApplicationStatus)).toEqual(["SUBMITTED", "SUBMITTED", "SHORTLISTED", "DECLINED", "WITHDRAWN"]);
  });
});

describe("canWithdraw", () => {
  it("allows withdrawing until the application is declined or withdrawn", () => {
    expect((["SUBMITTED", "SHORTLISTED", "DECLINED", "WITHDRAWN"] as const).filter(canWithdraw)).toEqual(["SUBMITTED", "SHORTLISTED"]);
  });
});
