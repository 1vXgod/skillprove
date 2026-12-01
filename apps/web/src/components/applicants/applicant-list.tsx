"use client";

import { isNewApplication, JOB_APPLICATION_STATUSES, type JobApplicationStatus } from "@skillprove/shared";
import { formatDate } from "@skillprove/shared/i18n";
import type { ApplicantSummary } from "@skillprove/validation";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { cn } from "../../lib/cn";
import { useCompany } from "../../lib/company";
import { useI18n } from "../../lib/i18n";
import { errorMessage, queryKeys, useApiClient } from "../../lib/use-api";
import { LoadError } from "../assessments/assessment-list";
import { BriefcaseIcon, ChevronRightIcon, UsersIcon } from "../icons";
import { Alert, Card, CardContent, ChipGroup, EmptyState, Progress, Skeleton } from "../ui";
import { ApplicantStatusBadge, JobTabs } from "./shared";

/**
 * A job's applicants (Milestone 10, slice 7), newest first, for owners, admins and recruiters.
 * Fit is the dated snapshot taken when each candidate applied, and only a guide: nothing is hidden
 * or ordered away because of it. Withdrawn applicants show only their status and dates.
 */
export function ApplicantList({ jobId }: { jobId: string }) {
  const { t, locale } = useI18n();
  const client = useApiClient();
  const company = useCompany();
  const companyId = company.companyId ?? "";
  const enabled = company.companyId !== null && company.canRecruit;
  const job = useQuery({ queryKey: queryKeys.companyJob(companyId, jobId, locale), queryFn: () => client.getCompanyJob(companyId, jobId), enabled, retry: false });
  const list = useQuery({ queryKey: queryKeys.applicants(companyId, jobId), queryFn: () => client.listApplicants(companyId, jobId), enabled, retry: false });
  const [status, setStatus] = useState<JobApplicationStatus | "">("");

  if (company.query.isPending) return <ListSkeleton label={t("common.loading")} />;
  if (company.query.isError) return <LoadError message={errorMessage(t, company.query.error)} onRetry={() => void company.query.refetch()} />;
  if (!company.current) return <EmptyState icon={<BriefcaseIcon size={20} />} title={t("jobs.noCompany")} />;
  if (!company.canRecruit) return <Alert tone="info">{t("applicants.noPermission")}</Alert>;

  const items = list.data ?? [];
  const shown = items.filter((a) => status === "" || a.status === status);
  const newCount = items.filter((a) => isNewApplication(a.status)).length;

  return (
    <div className="flex flex-col gap-5">
      <JobTabs jobId={jobId} current="applicants" />
      {job.data && (
        <div className="flex flex-col gap-1">
          <h2 className="type-h3 break-words text-foreground">{job.data.title}</h2>
          {list.isSuccess && (
            <p className="type-body-small text-muted-foreground">{items.length === 0 ? t("applicants.countNone") : t("applicants.count", { total: items.length, new: newCount })}</p>
          )}
        </div>
      )}
      <Alert tone="info">{t("applicants.advisory")}</Alert>

      {list.isPending ? (
        <ListSkeleton label={t("applicants.loading")} />
      ) : list.isError ? (
        <LoadError message={errorMessage(t, list.error)} onRetry={() => void list.refetch()} />
      ) : items.length === 0 ? (
        <Card>
          <CardContent>
            <EmptyState icon={<UsersIcon size={20} />} title={t("applicants.empty")} description={t("applicants.emptyBody")} />
          </CardContent>
        </Card>
      ) : (
        <>
          <ChipGroup
            legend={t("applicants.filter")}
            name="applicant-status"
            value={status}
            onChange={setStatus}
            options={[{ value: "" as const, label: t("applicants.filterAll") }, ...JOB_APPLICATION_STATUSES.map((s) => ({ value: s, label: t(`applicants.status.${s}`) }))]}
          />
          {shown.length === 0 ? (
            <p className="type-body text-muted-foreground">{t("applicants.emptyFiltered")}</p>
          ) : (
            <Card>
              {/* Column labels from sm up; on phones each row stacks and labels itself. */}
              <div aria-hidden="true" className="hidden items-center gap-4 border-b border-border px-6 py-3 type-caption uppercase tracking-wide text-muted-foreground sm:flex">
                <span className="min-w-0 flex-1">{t("applicants.columns.name")}</span>
                <span className="w-40">{t("applicants.columns.fit")}</span>
                <span className="w-36">{t("applicants.columns.status")}</span>
                <span className="w-32">{t("applicants.columns.applied")}</span>
                <span className="w-5" />
              </div>
              <ul>
                {shown.map((applicant, index) => (
                  <li key={applicant.id} className={cn(index > 0 && "border-t border-border")}>
                    <ApplicantRow jobId={jobId} applicant={applicant} locale={locale} />
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </>
      )}
    </div>
  );
}

function ApplicantRow({ jobId, applicant, locale }: { jobId: string; applicant: ApplicantSummary; locale: "sq" | "en" }) {
  const { t } = useI18n();
  const name = applicant.name ?? t("applicants.withdrawnName");
  const applied = formatDate(locale, new Date(applicant.createdAt));
  const unopened = isNewApplication(applicant.status);
  return (
    <Link
      href={`/jobs/${encodeURIComponent(jobId)}/applications/${encodeURIComponent(applicant.id)}`}
      aria-label={t("applicants.open", { name })}
      className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-4 transition-colors duration-150 hover:bg-muted/60 sm:flex-nowrap sm:px-6"
    >
      {/* Phones: name and chevron, then fit, then status and date. From sm up: one row of columns. */}
      <span className="order-1 flex min-w-0 flex-1 items-center gap-2">
        {/* A dot marks applications nobody has opened yet, besides the "New" status. */}
        <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full", unopened ? "bg-primary" : "bg-transparent")} />
        {unopened && <span className="sr-only">{t("applicants.notOpened")}</span>}
        <span className={cn("type-body break-words", applicant.name ? "text-foreground" : "text-muted-foreground", unopened && "font-semibold")}>{name}</span>
      </span>
      <ChevronRightIcon size={18} className="order-2 w-5 shrink-0 text-muted-foreground sm:order-5" />
      <span className="order-3 flex w-full flex-col gap-1 sm:order-2 sm:w-40">
        {applicant.fit === null ? (
          <span className="type-body-small text-muted-foreground">—</span>
        ) : (
          <>
            <span className="type-label text-foreground">{applicant.fit}</span>
            <Progress value={applicant.fit} label={t("jobFeed.fitAria", { fit: applicant.fit })} />
            <span className="type-caption text-muted-foreground">{t("applicants.snapshot", { date: applied })}</span>
          </>
        )}
      </span>
      <span className="order-4 sm:order-3 sm:w-36">
        <ApplicantStatusBadge status={applicant.status} />
      </span>
      <span className="order-5 type-body-small text-muted-foreground sm:order-4 sm:w-32">{applied}</span>
    </Link>
  );
}

function ListSkeleton({ label }: { label: string }) {
  return (
    <div aria-busy="true" aria-label={label} className="flex flex-col gap-3">
      <Skeleton className="h-20 w-full" />
      <Skeleton className="h-20 w-full" />
    </div>
  );
}
