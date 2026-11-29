import { describe, expect, it } from "vitest";
import { jobHasLocation, jobPublishIssues } from "./job";

const draft = { workMode: "ONSITE", city: null as string | null, countryCode: null as string | null, skills: [] as { isRequired: boolean }[] };

describe("jobHasLocation", () => {
  it("accepts remote, or a city with its country, and nothing else", () => {
    expect(jobHasLocation({ ...draft, workMode: "REMOTE" })).toBe(true);
    expect(jobHasLocation({ ...draft, city: "Prizren", countryCode: "XK" })).toBe(true);
    expect(jobHasLocation({ ...draft, city: "Prizren" })).toBe(false);
    expect(jobHasLocation({ ...draft, city: "   ", countryCode: "XK" })).toBe(false);
    expect(jobHasLocation({ ...draft, workMode: "HYBRID" })).toBe(false);
  });
});

describe("jobPublishIssues", () => {
  it("lists every missing step, in the order the API checks", () => {
    expect(jobPublishIssues(draft, false)).toEqual(["unverified", "required_skill", "location"]);
    expect(jobPublishIssues({ ...draft, skills: [{ isRequired: false }] }, true)).toEqual(["required_skill", "location"]);
  });

  it("is empty once the company is verified, a skill is required and the location is stated", () => {
    expect(jobPublishIssues({ ...draft, workMode: "REMOTE", skills: [{ isRequired: false }, { isRequired: true }] }, true)).toEqual([]);
  });
});
