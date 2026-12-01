"use client";

import type { ApplicantSummary } from "@skillprove/validation";
import Link from "next/link";
import { useCompany } from "../../lib/company";
import { useI18n } from "../../lib/i18n";
import { BriefcaseIcon, ChevronLeftIcon, UsersIcon } from "../icons";
import { Badge, type Tone } from "../ui";
import { TAB_ROW, tabItemClasses } from "../ui/tabs";

const STATUS_TONE: Record<ApplicantSummary["status"], Tone> = {
  SUBMITTED: "info",
  VIEWED: "neutral",
  SHORTLISTED: "success",
  DECLINED: "error",
  WITHDRAWN: "neutral",
};

export function ApplicantStatusBadge({ status }: { status: ApplicantSummary["status"] }) {
  const { t } = useI18n();
  return <Badge tone={STATUS_TONE[status]}>{t(`applicants.status.${status}`)}</Badge>;
}

/**
 * Links that look like tabs, like company settings: the job and its applicants are separate pages.
 * Only owners, admins and recruiters see applicants, so others get no tabs at all.
 */
export function JobTabs({ jobId, current }: { jobId: string; current: "job" | "applicants" }) {
  const { t } = useI18n();
  const company = useCompany();
  if (!company.canRecruit) return null;
  const base = `/jobs/${encodeURIComponent(jobId)}`;
  const tabs = [
    { key: "job", href: base, label: t("applicants.tabJob"), Icon: BriefcaseIcon },
    { key: "applicants", href: `${base}/applications`, label: t("applicants.tabApplicants"), Icon: UsersIcon },
  ] as const;
  return (
    <nav aria-label={t("applicants.tabsLabel")}>
      <ul className={TAB_ROW}>
        {tabs.map(({ key, href, label, Icon }) => (
          <li key={key} className="shrink-0">
            <Link href={href} aria-current={key === current ? "page" : undefined} className={tabItemClasses(key === current)}>
              <Icon size={16} />
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function BackToApplicants({ jobId }: { jobId: string }) {
  const { t } = useI18n();
  return (
    <Link href={`/jobs/${encodeURIComponent(jobId)}/applications`} className="inline-flex items-center gap-1 self-start type-label text-muted-foreground hover:text-foreground hover:underline">
      <ChevronLeftIcon size={16} />
      {t("applicants.back")}
    </Link>
  );
}
