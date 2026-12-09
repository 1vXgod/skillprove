import type { DiscoveryFilters as ClientFilters } from "@skillprove/api-client";
import { AVAILABILITY_STATUSES, DISCOVERY_MAX_SKILL_FILTERS, EMPLOYMENT_TYPES, WORK_MODES, type AvailabilityStatus, type EmploymentType, type WorkMode } from "@skillprove/shared";

/**
 * Discover's filters, kept in the address so back, reload and a shared link keep them. Skills carry
 * their names (`skill=<id>:<name>`), so the chosen chips show without another request. Anything
 * unknown in the address is dropped; the API validates the request again.
 */
export interface DiscoverFilters {
  jobId: string | null;
  skills: { id: string; name: string }[];
  verifiedOnly: boolean;
  city: string;
  workModes: WorkMode[];
  employmentTypes: EmploymentType[];
  availabilityStatuses: AvailabilityStatus[];
  page: number;
}

export const EMPTY_FILTERS: DiscoverFilters = { jobId: null, skills: [], verifiedOnly: false, city: "", workModes: [], employmentTypes: [], availabilityStatuses: [], page: 1 };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function listOf<T extends string>(value: string | null, allowed: readonly T[]): T[] {
  if (!value) return [];
  const parts = value.split(",").filter((part): part is T => (allowed as readonly string[]).includes(part));
  return [...new Set(parts)];
}

export function parseFilters(params: URLSearchParams): DiscoverFilters {
  const job = params.get("job");
  const skills = params
    .getAll("skill")
    .map((entry) => {
      const at = entry.indexOf(":");
      return at > 0 ? { id: entry.slice(0, at), name: entry.slice(at + 1).trim() } : null;
    })
    .filter((s): s is { id: string; name: string } => s !== null && UUID.test(s.id) && s.name.length > 0)
    .filter((s, i, all) => all.findIndex((o) => o.id === s.id) === i)
    .slice(0, DISCOVERY_MAX_SKILL_FILTERS);
  const page = Number(params.get("page"));
  return {
    jobId: job && UUID.test(job) ? job : null,
    skills,
    verifiedOnly: params.get("verified") === "1",
    city: (params.get("city") ?? "").trim().slice(0, 100),
    workModes: listOf(params.get("mode"), WORK_MODES),
    employmentTypes: listOf(params.get("type"), EMPLOYMENT_TYPES),
    availabilityStatuses: listOf(params.get("availability"), AVAILABILITY_STATUSES),
    page: Number.isInteger(page) && page >= 1 && page <= 1000 ? page : 1,
  };
}

export function filtersToParams(filters: DiscoverFilters): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.jobId) params.set("job", filters.jobId);
  for (const skill of filters.skills) params.append("skill", `${skill.id}:${skill.name}`);
  if (filters.verifiedOnly) params.set("verified", "1");
  if (filters.city.trim()) params.set("city", filters.city.trim());
  if (filters.workModes.length) params.set("mode", filters.workModes.join(","));
  if (filters.employmentTypes.length) params.set("type", filters.employmentTypes.join(","));
  if (filters.availabilityStatuses.length) params.set("availability", filters.availabilityStatuses.join(","));
  if (filters.page > 1) params.set("page", String(filters.page));
  return params;
}

/** The request for the API client. */
export function toClientFilters(filters: DiscoverFilters, pageSize: number): ClientFilters {
  return {
    ...(filters.jobId ? { jobId: filters.jobId } : {}),
    ...(filters.skills.length ? { skillIds: filters.skills.map((s) => s.id) } : {}),
    ...(filters.verifiedOnly ? { verifiedOnly: true } : {}),
    ...(filters.city.trim() ? { city: filters.city.trim() } : {}),
    ...(filters.workModes.length ? { workModes: filters.workModes } : {}),
    ...(filters.employmentTypes.length ? { employmentTypes: filters.employmentTypes } : {}),
    ...(filters.availabilityStatuses.length ? { availabilityStatuses: filters.availabilityStatuses } : {}),
    page: filters.page,
    pageSize,
  };
}

/** How many filters narrow the list (the job only ranks it, so it does not count). */
export function activeFilterCount(filters: DiscoverFilters): number {
  return (
    filters.skills.length +
    (filters.verifiedOnly ? 1 : 0) +
    (filters.city.trim() ? 1 : 0) +
    filters.workModes.length +
    filters.employmentTypes.length +
    filters.availabilityStatuses.length
  );
}
