import { describe, expect, it } from "vitest";
import { activeFilterCount, EMPTY_FILTERS, filtersToParams, parseFilters, toClientFilters } from "./discovery-filters";

const JOB = "30000000-0000-4000-8000-000000000001";
const SQL = "40000000-0000-4000-8000-000000000001";
const REACT = "40000000-0000-4000-8000-000000000002";

describe("discovery filters in the address", () => {
  it("round-trips every filter, with skill names", () => {
    const filters = {
      jobId: JOB,
      skills: [{ id: SQL, name: "SQL" }, { id: REACT, name: "React: hooks" }],
      verifiedOnly: true,
      city: "Prishtinë",
      workModes: ["REMOTE", "HYBRID"] as const,
      employmentTypes: ["FULL_TIME"] as const,
      availabilityStatuses: ["ACTIVELY_LOOKING"] as const,
      page: 3,
    };
    const params = filtersToParams({ ...filters, workModes: [...filters.workModes], employmentTypes: [...filters.employmentTypes], availabilityStatuses: [...filters.availabilityStatuses] });
    expect(parseFilters(new URLSearchParams(params.toString()))).toEqual(filters);
  });

  it("leaves the address empty for no filters, and drops anything unknown or malformed", () => {
    expect(filtersToParams(EMPTY_FILTERS).toString()).toBe("");
    const parsed = parseFilters(new URLSearchParams("job=x&skill=nope&skill=" + SQL + ":&skill=" + SQL + ":SQL&skill=" + SQL + ":Again&mode=REMOTE,MOON,REMOTE&page=-2&verified=yes"));
    expect(parsed).toEqual({ ...EMPTY_FILTERS, skills: [{ id: SQL, name: "SQL" }], workModes: ["REMOTE"] });
  });

  it("sends only set filters, and counts those that narrow the list (not the job)", () => {
    const filters = { ...EMPTY_FILTERS, jobId: JOB, city: "  ", workModes: ["ONSITE" as const], page: 2 };
    expect(toClientFilters(filters, 20)).toEqual({ jobId: JOB, workModes: ["ONSITE"], page: 2, pageSize: 20 });
    expect(activeFilterCount(filters)).toBe(1);
  });
});
