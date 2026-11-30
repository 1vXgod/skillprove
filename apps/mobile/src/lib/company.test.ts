import { COMPANY_ROLES } from "@skillprove/permissions";
import { describe, expect, it } from "vitest";
import { companySections } from "./company";

describe("companySections", () => {
  it("shows jobs, assessments and the team to every role, and invitations only to owners and admins", () => {
    for (const role of COMPANY_ROLES) {
      const sections = companySections(role);
      expect(sections.slice(0, 3)).toEqual(["jobs", "assessments", "team"]);
      expect(sections.includes("invitations")).toBe(role === "OWNER" || role === "ADMIN");
    }
  });
});
