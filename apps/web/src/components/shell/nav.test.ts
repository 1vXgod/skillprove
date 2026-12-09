import { describe, expect, it } from "vitest";
import { candidateTabFor, companyTabFor, isNavActive, navSections, profileTabFor } from "./nav";

const summary = (options: { isCompanyMember: boolean; canRecruit?: boolean; showDesignSystem: boolean }) =>
  navSections(options).map((s) => ({ heading: s.heading ?? null, items: s.items.map((i) => [i.label, i.href ?? null]) }));

describe("navSections", () => {
  it("has one Profile entry and no separate Account entry", () => {
    const items = summary({ isCompanyMember: false, showDesignSystem: false }).flatMap((s) => s.items);
    expect(items).toContainEqual(["nav.profile", "/profile"]);
    expect(items.some(([label, href]) => label === "nav.account" || href === "/account")).toBe(false);
  });

  it("shows candidates no company authoring, only a way to create a company", () => {
    const sections = summary({ isCompanyMember: false, showDesignSystem: false });
    expect(sections).toHaveLength(2);
    expect(sections[1]).toEqual({ heading: "nav.company", items: [["nav.createCompany", "/company/new"]] });
    expect(sections.flatMap((s) => s.items).some(([, href]) => href === "/assessments")).toBe(false);
    // Home comes first; "Assessments" for candidates means browse and take.
    expect(sections[0]!.items[0]).toEqual(["nav.home", "/home"]);
    expect(sections[0]!.items).toContainEqual(["nav.assessments", "/take"]);
  });

  it("adds a Company section with authoring for company members, and Candidates only for those who recruit", () => {
    expect(summary({ isCompanyMember: true, canRecruit: true, showDesignSystem: false })[1]).toEqual({
      heading: "nav.company",
      items: [
        ["nav.assessments", "/assessments"],
        ["nav.companySettings", "/company"],
        ["nav.candidates", "/candidates"],
        ["nav.jobs", "/jobs"],
      ],
    });
    // Reviewers and viewers: no Candidates entry at all.
    expect(summary({ isCompanyMember: true, showDesignSystem: false })[1]!.items.map(([label]) => label)).not.toContain("nav.candidates");
  });

  it("puts the design system last when enabled", () => {
    expect(summary({ isCompanyMember: false, showDesignSystem: true }).at(-1)).toEqual({ heading: null, items: [["nav.designSystem", "/design-system"]] });
  });
});

describe("Profile tabs", () => {
  it("keeps the Profile sidebar entry active on every tab", () => {
    for (const path of ["/profile", "/profile/privacy", "/profile/account"]) expect(isNavActive(path, "/profile")).toBe(true);
    expect(isNavActive("/profiles", "/profile")).toBe(false);
  });

  it("picks the tab for each path", () => {
    expect(profileTabFor("/profile")).toBe("profile");
    expect(profileTabFor("/profile/privacy")).toBe("privacy");
    expect(profileTabFor("/profile/account")).toBe("account");
    expect(profileTabFor("/profile/unknown")).toBe("profile");
  });
});

describe("Candidate tabs", () => {
  it("keeps one candidate's page under Discover and the rest under their own tabs", () => {
    expect(candidateTabFor("/candidates")).toBe("discover");
    expect(candidateTabFor("/candidates/0f5a3a8e-0000-4000-8000-000000000001")).toBe("discover");
    expect(candidateTabFor("/candidates/saved")).toBe("saved");
    expect(candidateTabFor("/candidates/invitations")).toBe("invitations");
    expect(candidateTabFor("/candidates/invitations/0f5a3a8e-0000-4000-8000-000000000002")).toBe("invitations");
  });
});

describe("Company tabs", () => {
  it("picks the longest matching tab", () => {
    expect(companyTabFor("/company")).toBe("profile");
    expect(companyTabFor("/company/members")).toBe("members");
    expect(companyTabFor("/company/verification")).toBe("verification");
  });
});
