"use client";

import { type JobPostStatus } from "@skillprove/shared";
import type { JobPost } from "@skillprove/validation";
import Link from "next/link";
import type { ReactNode } from "react";
import { useI18n } from "../../lib/i18n";
import { ArchiveIcon, EditIcon, InfoIcon, SuccessIcon } from "../icons";
import { Alert, Badge, buttonClasses, type Tone } from "../ui";

export const JOB_STATUS_TONE: Record<JobPostStatus, Tone> = { DRAFT: "warning", OPEN: "success", PAUSED: "info", CLOSED: "neutral" };

export const JOB_STATUS_TILE: Record<JobPostStatus, { icon: ReactNode; tone: "warning" | "success" | "neutral" | "primary" }> = {
  DRAFT: { icon: <EditIcon size={18} />, tone: "warning" },
  OPEN: { icon: <SuccessIcon size={18} />, tone: "success" },
  PAUSED: { icon: <InfoIcon size={18} />, tone: "primary" },
  CLOSED: { icon: <ArchiveIcon size={18} />, tone: "neutral" },
};

export function JobStatusBadge({ status }: { status: JobPostStatus }) {
  const { t } = useI18n();
  return <Badge tone={JOB_STATUS_TONE[status]}>{t(`jobs.status.${status}`)}</Badge>;
}

/** "Remote", "On-site · Prizren, Kosovo", or that the location is not set yet (drafts only). */
export function useJobLocation() {
  const { t } = useI18n();
  return (job: Pick<JobPost, "workMode" | "city" | "countryCode">) => {
    const place = [job.city, job.countryCode ? t(`profile.countries.${job.countryCode as "XK"}`) : null].filter(Boolean).join(", ");
    if (job.workMode === "REMOTE") return place ? `${t("workMode.REMOTE")} · ${place}` : t("workMode.REMOTE");
    return place ? `${t(`workMode.${job.workMode}`)} · ${place}` : `${t(`workMode.${job.workMode}`)} · ${t("jobs.list.noLocation")}`;
  };
}

type VerificationStatusValue = "UNVERIFIED" | "PENDING" | "VERIFIED" | "REJECTED";

/**
 * Until the company is verified: drafts are fine, publishing waits. Shown on the list and on each
 * job. The API refuses to publish regardless (COMPANY_UNVERIFIED); this only says so up front.
 */
export function VerificationNotice({ status }: { status: VerificationStatusValue }) {
  const { t } = useI18n();
  if (status === "VERIFIED") return null;
  return (
    <Alert tone="warning" title={t("jobs.notice.title")}>
      <div className="flex flex-col items-start gap-2" data-testid="verification-notice">
        <span>{t(`jobs.notice.${status}`)}</span>
        <Link href="/company/verification" className={buttonClasses({ variant: "outline", size: "sm" })}>
          {t("jobs.notice.link")}
        </Link>
      </div>
    </Alert>
  );
}
