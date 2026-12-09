"use client";

import { formatDate } from "@skillprove/shared/i18n";
import type { CompanyAssessmentInvitation } from "@skillprove/validation";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { useI18n } from "../../lib/i18n";
import { errorMessage, queryKeys, useApiClient } from "../../lib/use-api";
import { FitCard } from "../applicants/applicant-detail";
import { ApplicantProfile } from "../applicants/applicant-profile";
import { MapPinIcon, SendIcon, UsersIcon } from "../icons";
import { Alert, Avatar, Badge, Button, Card, CardContent, CardHeader, EmptyState, Skeleton } from "../ui";
import { InvitedNotice, InviteDialog } from "./invite-dialog";
import { BackLink, CandidateSkills, CandidateTabs, errorCode, InvitationStatusBadge, JobSelect, ReadError, SaveButton, ScreenSkeleton, useRecruiting, useSaveCandidate } from "./shared";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * One discoverable candidate as this company may see them (Milestone 12, slice 5), with the live
 * fit for a chosen job, save, invite, and the company's earlier invitations for them. A candidate
 * the company may not see gives one neutral message, whatever the reason.
 */
export function CandidateDetail({ profileId }: { profileId: string }) {
  const { t, locale } = useI18n();
  const client = useApiClient();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const job = params.get("job");
  const jobId = job && UUID.test(job) ? job : null;
  const { companyId, blocked } = useRecruiting();
  const detail = useQuery({
    queryKey: queryKeys.discovered(companyId, profileId, jobId, locale),
    queryFn: () => client.getDiscoveredCandidate(companyId, profileId, jobId ?? undefined),
    enabled: blocked === null,
    retry: false,
  });
  const save = useSaveCandidate(companyId);
  const [inviting, setInviting] = useState(false);
  const [invited, setInvited] = useState<CompanyAssessmentInvitation | null>(null);
  const back = <BackLink href={`/candidates${jobId ? `?job=${encodeURIComponent(jobId)}` : ""}`} label={t("discovery.back")} />;

  if (blocked) {
    return (
      <div className="flex flex-col gap-5">
        <CandidateTabs current="discover" />
        {blocked}
      </div>
    );
  }
  if (detail.isPending) return <ScreenSkeleton label={t("common.loading")} />;
  if (detail.isError) {
    return (
      <div className="flex flex-col gap-5">
        <CandidateTabs current="discover" />
        {back}
        {errorCode(detail.error) === "NOT_FOUND" ? (
          <EmptyState icon={<UsersIcon size={20} />} title={t("discovery.notAvailable")} description={t("discovery.notAvailableBody")} />
        ) : (
          <ReadError error={detail.error} onRetry={() => void detail.refetch()} />
        )}
      </div>
    );
  }

  const { candidate, saved, fit } = detail.data;
  const place = candidate.location ? [candidate.location.city, t(`profile.countries.${candidate.location.countryCode as "XK"}`)].filter(Boolean).join(", ") : null;
  return (
    <div className="flex flex-col gap-6">
      <CandidateTabs current="discover" />
      {back}
      {invited && <InvitedNotice invitation={invited} name={candidate.fullName} />}
      {save.isError && <Alert tone="error">{errorMessage(t, save.error)}</Alert>}

      <Card>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex min-w-0 items-start gap-3">
              <Avatar name={candidate.fullName} size="lg" />
              <div className="flex min-w-0 flex-col gap-1">
                <h2 className="type-h3 break-words text-foreground">{candidate.fullName}</h2>
                {candidate.headline && <p className="type-body break-words text-muted-foreground">{candidate.headline}</p>}
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={candidate.availability.status === "ACTIVELY_LOOKING" ? "success" : "neutral"}>{t(`availability.statuses.${candidate.availability.status}`)}</Badge>
                  {place && (
                    <span className="inline-flex items-center gap-1 type-caption text-muted-foreground">
                      <MapPinIcon size={14} />
                      {place}
                    </span>
                  )}
                </div>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <SaveButton saved={saved} name={candidate.fullName} pending={save.isPending} onToggle={() => save.mutate({ profileId: candidate.id, save: !saved })} />
              <Button size="sm" variant="glow" icon={<SendIcon size={16} />} onClick={() => setInviting(true)}>
                {t("invite.open")}
              </Button>
            </div>
          </div>
          <CandidateSkills verified={candidate.verifiedSkills} selfReported={candidate.selfReportedSkills} />
          <p className="type-caption text-muted-foreground">{t("discovery.savePrivate")}</p>
        </CardContent>
      </Card>

      <JobSelect
        companyId={companyId}
        value={jobId}
        onChange={(next) => router.replace(next ? `${pathname}?job=${encodeURIComponent(next)}` : pathname, { scroll: false })}
        noneLabel={t("discovery.noJobDetail")}
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="flex flex-col gap-6">
          {fit ? <FitCard fit={fit} title={t("discovery.fitTitle")} description={t("discovery.fitLive")} /> : <Alert tone="info">{t("discovery.fitChooseJob")}</Alert>}
          <EarlierInvitations companyId={companyId} profileId={candidate.id} />
        </div>
        <Card>
          <CardHeader title={t("discovery.profileTitle")} description={t("discovery.profileBody")} />
          <CardContent>
            <ApplicantProfile view={candidate} />
          </CardContent>
        </Card>
      </div>

      <InviteDialog
        open={inviting}
        onOpenChange={setInviting}
        companyId={companyId}
        candidate={{ profileId: candidate.id, fullName: candidate.fullName }}
        onInvited={(invitation) => {
          setInviting(false);
          setInvited(invitation);
        }}
      />
    </div>
  );
}

/** This company's invitations for this candidate, newest first (the API filters by profile). */
function EarlierInvitations({ companyId, profileId }: { companyId: string; profileId: string }) {
  const { t, locale } = useI18n();
  const client = useApiClient();
  const query = `profile=${profileId}`;
  const list = useQuery({
    queryKey: queryKeys.assessmentInvitations(companyId, query),
    queryFn: () => client.listCompanyAssessmentInvitations(companyId, { profileId }),
    retry: false,
  });
  return (
    <Card>
      <CardHeader title={t("discovery.earlierTitle")} />
      <CardContent>
        {list.isPending ? (
          <Skeleton className="h-12 w-full" />
        ) : list.isError ? (
          <ReadError error={list.error} onRetry={() => void list.refetch()} />
        ) : list.data.length === 0 ? (
          <p className="type-body-small text-muted-foreground">{t("discovery.earlierEmpty")}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-border">
            {list.data.map((invitation) => (
              <li key={invitation.id} className="flex flex-wrap items-center justify-between gap-2 py-3 first:pt-0 last:pb-0">
                <span className="flex min-w-0 flex-col">
                  <Link href={`/candidates/invitations/${encodeURIComponent(invitation.id)}`} className="type-label break-words text-foreground underline-offset-4 hover:underline">
                    {invitation.assessment.title}
                  </Link>
                  <span className="type-caption text-muted-foreground">{t("companyInvitations.sentOn", { date: formatDate(locale, new Date(invitation.createdAt)) })}</span>
                </span>
                <InvitationStatusBadge status={invitation.status} />
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
