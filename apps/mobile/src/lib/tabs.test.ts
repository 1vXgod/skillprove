import { describe, expect, it } from "vitest";
import { MAX_TABS, skillsView, tabsFor } from "./tabs";

const visible = (isCompanyMember: boolean) => tabsFor({ isCompanyMember }).filter((t) => t.visible).map((t) => t.name);

describe("tabsFor", () => {
  it("shows Home, Jobs, Skills and Profile, in that order", () => {
    expect(visible(false)).toEqual(["index", "jobs", "skills", "profile"]);
  });

  it("adds the Company tab last, only for company members", () => {
    expect(tabsFor({ isCompanyMember: false }).find((t) => t.name === "company")?.visible).toBe(false);
    expect(visible(true)).toEqual(["index", "jobs", "skills", "profile", "company"]);
  });

  it("never has more than five tabs, so iOS never adds its automatic More tab", () => {
    expect(MAX_TABS).toBe(5);
    expect(tabsFor({ isCompanyMember: true })).toHaveLength(MAX_TABS);
    expect(visible(true).length).toBeLessThanOrEqual(MAX_TABS);
  });

  it("registers every tab route, with Company hidden for others, so no route turns into an extra tab", () => {
    expect(tabsFor({ isCompanyMember: false }).map((t) => t.name)).toEqual(tabsFor({ isCompanyMember: true }).map((t) => t.name));
  });

  it("gives every tab a Feather icon and an SF Symbol, none shared between tabs", () => {
    const tabs = tabsFor({ isCompanyMember: true });
    expect(new Set(tabs.map((t) => t.icon)).size).toBe(tabs.length);
    expect(new Set(tabs.map((t) => t.sf.default)).size).toBe(tabs.length);
    for (const tab of tabs) expect(tab.sf.selected.startsWith(tab.sf.default)).toBe(true);
  });
});

describe("skillsView", () => {
  it("opens the tests only when asked, and the Passport otherwise", () => {
    expect(skillsView("take")).toBe("take");
    expect(skillsView("passport")).toBe("passport");
    expect(skillsView(undefined)).toBe("passport");
    expect(skillsView("anything")).toBe("passport");
  });
});
