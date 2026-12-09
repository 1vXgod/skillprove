"use client";

import { canDecline, canShortlist } from "@skillprove/shared";
import { formatDate } from "@skillprove/shared/i18n";
import type { ApplicantDetail as Applicant, ApplicantFit, CompanyFit } from "@skillprove/validation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useCompany } from "../../lib/company";
import { useI18n } from "../../lib/i18n";
import { errorMessage, queryKeys, useApiClient } from "../../lib/use-api";
import { LoadError } from "../assessments/assessment-list";
import { BriefcaseIcon, CheckIcon, CloseIcon, UsersIcon } from "../icons";
import { Alert, AlertDialog, Avatar, Button, Card, CardContent, CardHeader, EmptyState, Progress, Separator, Skeleton } from "../ui";
import { ApplicantProfile } from "./applicant-profile";
import { ApplicantStatusBadge, BackToApplicants } from "./shared";

/**
 * One application (Milestone 10, slice 7). Opening it marks it viewed (the API does this, audited,
 * without telling the candidate). Owners, admins and recruiters shortlist once or decline (final,
 * after a confirmation); both notify the candidate. After a withdrawal only status and dates remain.
 */
export function ApplicantDetail({ jobId, applicationId }: { jobId: string; applicationId: string }) {
  const { t } = useI18n();
  const client = useApiClient();
  const company = useCompany();
  const queryClient = useQueryClient();
  const companyId = company.companyId ?? "";
  const enabled = company.companyId !== null && company.canRecruit;
  const detail = useQuery({ queryKey: queryKeys.applicant(companyId, applicationId), queryFn: () => client.getApplicant(companyId, applicationId), enabled, retry: false });

  // Opening it may have marked it viewed: refresh the list and the job counts once it has loaded.
  const loadedId = detail.data?.id;
  useEffect(() => {
    if (!loadedId) return;
    void queryClient.invalidateQueries({ queryKey: queryKeys.applicants(companyId, jobId) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.companyJobs(companyId) });
  }, [loadedId, companyId, jobId, queryClient]);

  if (company.query.isPending || (enabled && detail.isPending)) return <DetailSkeleton label={t("common.loading")} />;
  if (company.query.isError) return <LoadError message={errorMessage(t, company.query.error)} onRetry={() => void company.query.refetch()} />;
  if (!company.current) return <EmptyState icon={<BriefcaseIcon size={20} />} title={t("jobs.noCompany")} />;
  if (!company.canRecruit) return <Alert tone="info">{t("applicants.noPermission")}</Alert>;
  if (detail.isError) {
    return (
      <div className="flex flex-col gap-5">
        <BackToApplicants jobId={jobId} />
        <LoadError message={errorMessage(t, detail.error)} onRetry={() => void detail.refetch()} />
      </div>
    );
  }
  // An application of another job is not shown under this one.
  if (!detail.data || detail.data.jobId !== jobId) {
    return (
      <div className="flex flex-col gap-5">
        <BackToApplicants jobId={jobId} />
        <EmptyState icon={<UsersIcon size={20} />} title={t("applicants.notFound")} />
      </div>
    );
  }
  // Keyed by the application only, so the confirmation after a status change stays on screen.
  return <ApplicantView key={detail.data.id} companyId={companyId} jobId={jobId} applicant={detail.data} />;
}

function ApplicantView({ companyId, jobId, applicant }: { companyId: string; jobId: string; applicant: Applicant }) {
  const { t, locale } = useI18n();
  const client = useApiClient();
  const queryClient = useQueryClient();
  const [confirmDecline, setConfirmDecline] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const change = useMutation({
    mutationFn: (status: "shortlist" | "decline") => client.setApplicantStatus(companyId, applicant.id, status),
    onSuccess: (updated, status) => {
      queryClient.setQueryData(queryKeys.applicant(companyId, applicant.id), updated);
      void queryClient.invalidateQueries({ queryKey: queryKeys.applicants(companyId, jobId) });
      setDone(t(status === "shortlist" ? "applicants.shortlisted" : "applicants.declined"));
    },
  });
  const at = (iso: string) => formatDate(locale, new Date(iso));
  const name = applicant.name ?? t("applicants.withdrawnName");
  const timeline = [
    t("applicants.appliedOn", { date: at(applicant.createdAt) }),
    applicant.viewedAt && t("applicants.viewedOn", { date: at(applicant.viewedAt) }),
    applicant.shortlistedAt && t("applicants.shortlistedOn", { date: at(applicant.shortlistedAt) }),
    applicant.declinedAt && t("applicants.declinedOn", { date: at(applicant.declinedAt) }),
    applicant.withdrawnAt && t("applicants.withdrawnOn", { date: at(applicant.withdrawnAt) }),
  ].filter((line): line is string => Boolean(line));
  const shortlistable = canShortlist(applicant.status);
  const declinable = canDecline(applicant.status);

  return (
    <div className="flex flex-col gap-6">
      <BackToApplicants jobId={jobId} />
      {done && <Alert tone="success">{done}</Alert>}
      {change.isError && <Alert tone="error">{errorMessage(t, change.error)}</Alert>}

      <Card>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex min-w-0 items-center gap-3">
              <Avatar name={name} size="lg" />
              <div className="flex min-w-0 flex-col gap-1">
                <h2 className="type-h3 break-words text-foreground">{name}</h2>
                <div>
                  <ApplicantStatusBadge status={applicant.status} />
                </div>
              </div>
            </div>
            {(shortlistable || declinable) && (
              <div className="flex flex-wrap gap-2">
                {shortlistable && (
                  <Button variant="glow" icon={<CheckIcon size={18} />} loading={change.isPending && change.variables === "shortlist"} disabled={change.isPending} onClick={() => change.mutate("shortlist")}>
                    {t("applicants.shortlist")}
                  </Button>
                )}
                {declinable && (
                  <Button variant="outline" icon={<CloseIcon size={18} />} loading={change.isPending && change.variables === "decline"} disabled={change.isPending} onClick={() => setConfirmDecline(true)}>
                    {t("applicants.decline")}
                  </Button>
                )}
              </div>
            )}
          </div>
          <ul className="flex flex-col gap-1 type-body-small text-muted-foreground">
            {timeline.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          {!shortlistable && !declinable && <p className="type-body-small text-muted-foreground">{t("applicants.final")}</p>}
        </CardContent>
      </Card>

      {applicant.withdrawnAt ? (
        <Alert tone="info">{t("applicants.withdrawn", { date: at(applicant.withdrawnAt) })}</Alert>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          {applicant.fitSnapshot && <FitCard fit={applicant.fitSnapshot} description={t("applicants.fitTaken", { date: at(applicant.fitSnapshot.takenAt), version: applicant.fitSnapshot.version })} />}
          {applicant.shared && (
            <Card>
              <CardHeader title={t("applicants.sharedTitle")} description={t("applicants.sharedOn", { date: at(applicant.shared.consentedAt) })} />
              <CardContent>
                <ApplicantProfile view={applicant.shared.profile} />
              </CardContent>
            </Card>
          )}
        </div>
      )}

      <AlertDialog
        open={confirmDecline}
        onOpenChange={setConfirmDecline}
        title={t("applicants.declineTitle")}
        description={t("applicants.declineBody")}
        confirmLabel={t("applicants.decline")}
        destructive
        onConfirm={() => {
          setConfirmDecline(false);
          change.mutate("decline");
        }}
      />
    </div>
  );
}

const percent = (value: number) => Math.round(Math.min(1, Math.max(0, value)) * 100);

/**
 * A fit breakdown: the dated snapshot taken when the candidate applied (details from sections hidden
 * since are blank), or the live fit a company sees in discovery. `description` says which.
 */
export function FitCard({ fit, title, description }: { fit: ApplicantFit | CompanyFit; title?: string; description: string }) {
  const { t } = useI18n();
  const level = (value: string) => t(`passport.levels.${value as "BEGINNER"}`);
  const match = (value: number) => t(`jobFeed.detail.match.${value >= 1 ? "full" : value > 0 ? "half" : "none"}`);
  const parts = (["required", "optional", "logistics"] as const).map((key) => ({ key, value: fit.parts[key], weight: fit.weights[key] }));
  return (
    <Card className="self-start">
      <CardHeader title={title ?? t("applicants.fitTitle")} description={description} />
      <CardContent className="flex flex-col gap-4">
        <div className="flex items-baseline gap-2">
          <span className="type-display text-primary">{fit.fit}</span>
          <span className="type-body-small text-muted-foreground">{t("jobFeed.fitLabel")}</span>
        </div>
        <p className="type-body-small text-muted-foreground">{t("applicants.advisory")}</p>
        <Separator />
        {parts.map((part) => {
          const label = t(`jobFeed.detail.parts.${part.key}`);
          return (
            <div key={part.key} className="flex flex-col gap-1">
              <div className="flex items-center justify-between gap-3">
                <span className="type-label text-foreground">{label}</span>
                <span className="type-body-small text-muted-foreground">{part.value === null ? t("jobFeed.detail.partNone") : `${percent(part.value)}%`}</span>
              </div>
              {part.value !== null && <Progress value={percent(part.value)} label={t("jobFeed.detail.partValue", { name: label, percent: percent(part.value) })} />}
              {part.weight > 0 && <span className="type-caption text-muted-foreground">{t("jobFeed.detail.weight", { weight: part.weight })}</span>}
            </div>
          );
        })}
        <Separator />
        <ul className="flex flex-col gap-3">
          {fit.skills.map((skill) => (
            <li key={skill.skillId} className="flex flex-col gap-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="type-label text-foreground">{skill.name}</span>
                <span className="type-caption text-muted-foreground">{t(skill.isRequired ? "jobFeed.detail.required" : "jobFeed.detail.optional")}</span>
              </div>
              <span className="type-body-small text-muted-foreground">
                {t("jobFeed.detail.minimum", { level: level(skill.minimumLevel) })} ·{" "}
                {skill.evidence === null
                  ? t("applicants.hiddenSince")
                  : skill.candidateLevel
                    ? t(`jobFeed.detail.evidence.${skill.evidence}`, { level: level(skill.candidateLevel) })
                    : t("jobFeed.detail.evidence.none")}
              </span>
              {skill.credit !== null && <Progress value={percent(skill.credit)} label={t("jobFeed.detail.credit", { name: skill.name, percent: percent(skill.credit) })} />}
            </li>
          ))}
        </ul>
        <Separator />
        <dl className="flex flex-col gap-2">
          {(["workMode", "employmentType", "location"] as const).map((key) => {
            const value = fit.logistics[key];
            return (
              <div key={key} className="flex items-center justify-between gap-3">
                <dt className="type-label text-foreground">{t(`jobFeed.detail.logistics.${key}`)}</dt>
                <dd className="type-body-small text-right text-muted-foreground">{value === null ? t("applicants.hiddenSince") : match(value)}</dd>
              </div>
            );
          })}
        </dl>
      </CardContent>
    </Card>
  );
}

function DetailSkeleton({ label }: { label: string }) {
  return (
    <div aria-busy="true" aria-label={label} className="flex flex-col gap-4">
      <Skeleton className="h-32 w-full" />
      <Skeleton className="h-64 w-full" />
    </div>
  );
}
