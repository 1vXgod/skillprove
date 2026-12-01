"use client";

import { JOB_POST_STATUSES, type JobPostStatus } from "@skillprove/shared";
import { formatDate } from "@skillprove/shared/i18n";
import type { JobPostList } from "@skillprove/validation";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { useCompany } from "../../lib/company";
import { useI18n } from "../../lib/i18n";
import { errorMessage, queryKeys, useApiClient } from "../../lib/use-api";
import { LoadError } from "../assessments/assessment-list";
import { BriefcaseIcon, ChevronRightIcon, ClockIcon, MapPinIcon, PlusIcon, UsersIcon } from "../icons";
import { Alert, buttonClasses, Card, CardContent, Chip, ChipGroup, EmptyState, IconTile, Select, Skeleton } from "../ui";
import { JOB_STATUS_TILE, JobStatusBadge, useJobLocation, VerificationNotice } from "./shared";

/** The company's jobs with a status filter, the way into writing one, and the verification notice. */
export function JobList() {
  const { t } = useI18n();
  const client = useApiClient();
  const company = useCompany();
  const [status, setStatus] = useState<JobPostStatus | "">("");
  const companyId = company.companyId ?? "";

  // One request for every status: the list is short, and the filter then needs no round trip.
  const jobs = useQuery({ queryKey: queryKeys.companyJobs(companyId), queryFn: () => client.listCompanyJobs(companyId), enabled: company.companyId !== null, retry: false });

  if (company.query.isPending) return <ListSkeleton label={t("common.loading")} />;
  if (company.query.isError) return <LoadError message={errorMessage(t, company.query.error)} onRetry={() => void company.query.refetch()} />;
  if (!company.current) return <EmptyState icon={<BriefcaseIcon size={20} />} title={t("jobs.noCompany")} />;

  const createLink = (
    <Link href="/jobs/new" className={buttonClasses({ variant: "glow" })}>
      <PlusIcon size={18} />
      {t("jobs.create")}
    </Link>
  );
  const shown = (jobs.data ?? []).filter((job) => status === "" || job.status === status);

  return (
    <div className="flex flex-col gap-5" data-testid="job-list">
      <VerificationNotice status={company.current.verificationStatus} />
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <ChipGroup
          legend={t("jobs.list.filterStatus")}
          name="job-status"
          value={status}
          onChange={setStatus}
          options={[{ value: "" as const, label: t("jobs.list.filterAll") }, ...JOB_POST_STATUSES.map((s) => ({ value: s, label: t(`jobs.status.${s}`) }))]}
        />
        {company.canAuthorJobs ? createLink : <p className="type-body-small text-muted-foreground">{t("jobs.noPermission")}</p>}
      </div>

      {company.companies.length > 1 && (
        <div className="flex max-w-md flex-col gap-1">
          <Select
            label={t("jobs.company")}
            value={companyId}
            onChange={(e) => company.choose(e.target.value)}
            options={company.companies.map((c) => ({ value: c.companyId, label: `${c.name} · ${t(`companies.roles.${c.role}`)}` }))}
          />
        </div>
      )}

      {jobs.isPending ? (
        <ListSkeleton label={t("jobs.list.loading")} />
      ) : jobs.isError ? (
        <LoadError message={errorMessage(t, jobs.error)} onRetry={() => void jobs.refetch()} />
      ) : jobs.data.length === 0 ? (
        <Card>
          <CardContent>
            <EmptyState
              icon={<BriefcaseIcon size={20} />}
              title={t("jobs.list.empty")}
              description={company.canAuthorJobs ? t("jobs.list.emptyDescription") : undefined}
              action={company.canAuthorJobs ? createLink : undefined}
            />
          </CardContent>
        </Card>
      ) : shown.length === 0 ? (
        <p className="type-body text-muted-foreground">{t("jobs.list.emptyFiltered")}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {shown.map((job) => (
            <li key={job.id}>
              <JobCard job={job} canAuthor={company.canAuthorJobs} canRecruit={company.canRecruit} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function JobCard({ job, canAuthor, canRecruit }: { job: JobPostList["items"][number]; canAuthor: boolean; canRecruit: boolean }) {
  const { t, locale } = useI18n();
  const location = useJobLocation();
  const tile = JOB_STATUS_TILE[job.status];
  const date = (iso: string) => formatDate(locale, new Date(iso));
  const when =
    job.status === "CLOSED" && job.closedAt
      ? t("jobs.list.closed", { date: date(job.closedAt) })
      : job.publishedAt
        ? t("jobs.list.published", { date: date(job.publishedAt) })
        : t("jobs.list.updated", { date: date(job.updatedAt) });
  const editable = canAuthor && job.status !== "CLOSED";
  return (
    <Card className="transition-colors duration-150 hover:border-primary/40">
      <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
        <div className="flex min-w-0 flex-1 items-start gap-4">
          <IconTile icon={tile.icon} tone={tile.tone} />
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Link href={`/jobs/${job.id}`} className="type-h4 min-w-0 break-words text-foreground hover:underline">
                {job.title}
              </Link>
              <JobStatusBadge status={job.status} />
            </div>
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 type-body-small text-muted-foreground">
              <span className="inline-flex items-center gap-1">
                <MapPinIcon size={14} />
                {location(job)}
              </span>
              <span className="inline-flex items-center gap-1">
                <ClockIcon size={14} />
                {when}
              </span>
            </p>
            <ul className="flex flex-wrap gap-2">
              <Chip>{t(`employmentType.${job.employmentType}`)}</Chip>
              <Chip>{t("jobs.list.requiredSkills", { count: job.skills.filter((s) => s.isRequired).length })}</Chip>
            </ul>
            {/* Owners, admins and recruiters see applicants; drafts never have any. */}
            {canRecruit && job.status !== "DRAFT" && (
              <Link href={`/jobs/${job.id}/applications`} className="inline-flex items-center gap-1 self-start type-label text-accent underline-offset-4 hover:underline">
                <UsersIcon size={16} />
                {job.applicants.total === 0 ? t("applicants.countNone") : t("applicants.count", { total: job.applicants.total, new: job.applicants.new })}
              </Link>
            )}
            {job.status === "PAUSED" && <Alert tone="info">{t("jobs.notice.paused")}</Alert>}
          </div>
        </div>
        <Link href={`/jobs/${job.id}`} className={buttonClasses({ variant: "outline", size: "sm", className: "self-start sm:self-center" })}>
          {editable ? t("jobs.list.edit") : t("jobs.list.view")}
          <ChevronRightIcon size={16} />
        </Link>
      </CardContent>
    </Card>
  );
}

function ListSkeleton({ label }: { label: string }) {
  return (
    <div aria-busy="true" aria-label={label} className="flex flex-col gap-3">
      <Skeleton className="h-28 w-full" />
      <Skeleton className="h-28 w-full" />
    </div>
  );
}
