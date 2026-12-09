"use client";

import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useCompany } from "../../lib/company";
import { queryKeys, useApiClient } from "../../lib/use-api";
import { NotificationBell } from "../notifications/notification-bell";
import { AppShell } from "./app-shell";
import { UserMenu } from "./user-menu";

/**
 * The shell for signed-in pages, with the Company section only for company members, and
 * Candidates only for those who recruit in the company they are working in. Until the
 * user is loaded, or if loading fails, the section stays hidden: it only decides what is shown,
 * and the API checks membership on every request.
 */
export function SignedInAppShell({ showDesignSystem, children }: { showDesignSystem: boolean; children: ReactNode }) {
  const client = useApiClient();
  const me = useQuery({ queryKey: queryKeys.me, queryFn: client.getCurrentUser, retry: false });
  const isCompanyMember = (me.data?.companies.length ?? 0) > 0;
  // Only asked for once the user is known to be in a company, so candidates make no extra request.
  const company = useCompany({ enabled: isCompanyMember });
  return (
    <AppShell account={<UserMenu />} notifications={<NotificationBell />} showDesignSystem={showDesignSystem} isCompanyMember={isCompanyMember} canRecruit={company.canRecruit}>
      {children}
    </AppShell>
  );
}
