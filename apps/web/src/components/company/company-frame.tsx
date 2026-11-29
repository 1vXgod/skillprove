"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { useCompany } from "../../lib/company";
import { useI18n } from "../../lib/i18n";
import { errorMessage } from "../../lib/use-api";
import { LoadError } from "../assessments/assessment-list";
import { BuildingIcon, MailIcon, ShieldIcon, UsersIcon } from "../icons";
import { COMPANY_TABS, companyTabFor, type CompanyTabKey } from "../shell/nav";
import { Avatar, buttonClasses, Card, CardContent, EmptyState, Select, Skeleton } from "../ui";
import { TAB_ROW, tabItemClasses } from "../ui/tabs";
import { MyInvitations } from "./my-invitations";
import { VerificationBadge } from "./shared";

const ICONS = { profile: BuildingIcon, members: UsersIcon, invitations: MailIcon, verification: ShieldIcon } as const;

/** Links that look like tabs, like the Profile tabs: each section is its own page. */
export function CompanyTabs({ current }: { current?: CompanyTabKey }) {
  const { t } = useI18n();
  const pathname = usePathname();
  const active = current ?? companyTabFor(pathname);
  return (
    <nav aria-label={t("companies.sections")}>
      <ul className={TAB_ROW}>
        {COMPANY_TABS.map(({ key, href, label }) => {
          const Icon = ICONS[key];
          return (
            <li key={key} className="shrink-0">
              <Link href={href} aria-current={key === active ? "page" : undefined} className={tabItemClasses(key === active)}>
                <Icon size={16} />
                {t(label)}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/**
 * Company settings around each tab: which company (with a switcher when there are several), its
 * initials (no logos yet), role and verification status. Without a company, the way to create one.
 * `tab` is for the design-system harness, whose URL is not a company URL.
 */
export function CompanyFrame({ tab, children }: { tab?: CompanyTabKey; children: ReactNode }) {
  const { t } = useI18n();
  const company = useCompany();

  if (company.query.isPending) return <Skeleton className="h-40 w-full" />;
  if (company.query.isError) return <LoadError message={errorMessage(t, company.query.error)} onRetry={() => void company.query.refetch()} />;
  if (!company.current) {
    return (
      <div className="flex flex-col gap-6">
      <MyInvitations />
      <Card>
        <CardContent>
          <EmptyState
            icon={<BuildingIcon size={20} />}
            title={t("companies.noCompany")}
            description={t("companies.noCompanyBody")}
            action={
              <Link href="/company/new" className={buttonClasses({ variant: "glow" })}>
                {t("nav.createCompany")}
              </Link>
            }
          />
        </CardContent>
      </Card>
      </div>
    );
  }

  const { current } = company;
  return (
    <div className="flex flex-col gap-6">
      <MyInvitations />
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <Avatar name={current.name} size="lg" />
          <div className="flex min-w-0 flex-col gap-1">
            <p className="type-h3 break-words text-foreground">{current.name}</p>
            <div className="flex flex-wrap items-center gap-2">
              <span className="type-body-small text-muted-foreground">{t(`companies.roles.${current.role}`)}</span>
              <VerificationBadge status={current.verificationStatus} />
            </div>
          </div>
        </div>
        {company.companies.length > 1 && (
          <div className="sm:w-64">
            <Select
              label={t("companies.switchCompany")}
              value={current.companyId}
              onChange={(e) => company.choose(e.target.value)}
              options={company.companies.map((c) => ({ value: c.companyId, label: c.name }))}
            />
          </div>
        )}
      </div>
      <CompanyTabs current={tab} />
      {/* Keyed by company, so switching starts each tab from that company's data. */}
      <div key={current.companyId}>{children}</div>
    </div>
  );
}
