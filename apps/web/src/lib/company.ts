"use client";

import { COMPANY_ROLE_SETS, hasCompanyRole, type CompanyRole } from "@skillprove/permissions";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useSyncExternalStore } from "react";
import { queryKeys, useApiClient } from "./use-api";

/** Which company the user is working in, remembered in this browser only. Not a permission. */
const STORAGE_KEY = "skillprove.company";
const EVENT = "skillprove:company";

function subscribe(onChange: () => void) {
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}
const read = () => {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
};

export function rememberCompany(companyId: string) {
  try {
    window.localStorage.setItem(STORAGE_KEY, companyId);
  } catch {
    // Private mode: the choice lasts until the page reloads.
  }
  window.dispatchEvent(new Event(EVENT));
}

/**
 * The signed-in user's companies (with names) and the one they are working in. This only decides
 * what is shown: the API checks membership and role again on every request.
 */
export function useCompany({ enabled = true }: { enabled?: boolean } = {}) {
  const client = useApiClient();
  const query = useQuery({ queryKey: queryKeys.myCompanies, queryFn: client.listMyCompanies, retry: false, enabled });
  const chosen = useSyncExternalStore(subscribe, read, () => null);
  const companies = query.data ?? [];
  const current = companies.find((c) => c.companyId === chosen) ?? companies[0] ?? null;
  const role = (current?.role ?? null) as CompanyRole | null;
  const can = (set: readonly CompanyRole[]) => role !== null && hasCompanyRole(role, set);
  return {
    query,
    companies,
    current,
    companyId: current?.companyId ?? null,
    role,
    choose: useCallback((companyId: string) => rememberCompany(companyId), []),
    canAuthor: can(COMPANY_ROLE_SETS.authorAssessments),
    canDelete: can(COMPANY_ROLE_SETS.deleteAssessments),
    canManage: can(COMPANY_ROLE_SETS.manageCompany),
    canAuthorJobs: can(COMPANY_ROLE_SETS.authorJobs),
    canPublishJobs: can(COMPANY_ROLE_SETS.publishJobs),
    /** See applicants and change their status. */
    canRecruit: can(COMPANY_ROLE_SETS.recruit),
    /** Discovery and invitations need a verified company; the API refuses otherwise (COMPANY_UNVERIFIED). */
    isVerified: current?.verificationStatus === "VERIFIED",
    isOwner: role === "OWNER",
  };
}
