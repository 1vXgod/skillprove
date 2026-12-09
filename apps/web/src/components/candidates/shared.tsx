"use client";

import { ApiClientError } from "@skillprove/api-client";
import { skillMedal, verifiedSkillLevel } from "@skillprove/shared";
import type { CandidateView, CompanyAssessmentInvitation } from "@skillprove/validation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import type { ReactNode } from "react";
import { useCompany } from "../../lib/company";
import { useI18n } from "../../lib/i18n";
import { errorMessage, queryKeys, useApiClient } from "../../lib/use-api";
import { LoadError } from "../assessments/assessment-list";
import { BookmarkIcon, BriefcaseIcon, ChevronLeftIcon, InboxIcon, SearchIcon, UsersIcon } from "../icons";
import { CANDIDATE_TABS, type CandidateTabKey } from "../shell/nav";
import { Alert, Badge, Button, buttonClasses, EmptyState, Progress, Select, Skeleton, SkillMedal, type Tone } from "../ui";
import { TAB_ROW, tabItemClasses } from "../ui/tabs";

/** The error code of a failed request, or null for anything that is not an API error. */
export const errorCode = (error: unknown) => (error instanceof ApiClientError ? error.code : null);

const TAB_ICONS = { discover: SearchIcon, saved: UsersIcon, invitations: InboxIcon } as const;

/** Links that look like tabs, like company settings: each is its own page. */
export function CandidateTabs({ current }: { current: CandidateTabKey }) {
  const { t } = useI18n();
  return (
    <nav aria-label={t("discovery.tabs.label")}>
      <ul className={TAB_ROW}>
        {CANDIDATE_TABS.map(({ key, href, label }) => {
          const Icon = TAB_ICONS[key];
          return (
            <li key={key} className="shrink-0">
              <Link href={href} aria-current={key === current ? "page" : undefined} className={tabItemClasses(key === current)}>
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
 * Who may use the Candidates section: owners, admins and recruiters of a verified company. Returns
 * what to show instead while the company loads, or when this user or company may not use it. This
 * decides what is shown only: the API checks role and verification on every request.
 */
export function useRecruiting(): { companyId: string; blocked: ReactNode | null } {
  const { t } = useI18n();
  const company = useCompany();
  const companyId = company.companyId ?? "";
  if (company.query.isPending) return { companyId, blocked: <ScreenSkeleton label={t("common.loading")} /> };
  if (company.query.isError) return { companyId, blocked: <LoadError message={errorMessage(t, company.query.error)} onRetry={() => void company.query.refetch()} /> };
  if (!company.current) return { companyId, blocked: <EmptyState icon={<BriefcaseIcon size={20} />} title={t("jobs.noCompany")} /> };
  if (!company.canRecruit) return { companyId, blocked: <Alert tone="info">{t("discovery.noPermission")}</Alert> };
  if (!company.isVerified) return { companyId, blocked: <UnverifiedNotice /> };
  return { companyId, blocked: null };
}

/** Discovery and invitations need a verified company. Shown before any request, and for COMPANY_UNVERIFIED. */
export function UnverifiedNotice() {
  const { t } = useI18n();
  return (
    <div data-testid="unverified-notice">
      <Alert tone="info">
        <span className="flex flex-col gap-2">
          <span>{t("discovery.unverified")}</span>
          <Link href="/company/verification" className="type-label text-accent underline-offset-4 hover:underline">
            {t("discovery.unverifiedLink")}
          </Link>
        </span>
      </Alert>
    </div>
  );
}

/** A failed read: rate limits and an unverified company get their own message; anything else can be retried. */
export function ReadError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const { t } = useI18n();
  const code = errorCode(error);
  if (code === "COMPANY_UNVERIFIED") return <UnverifiedNotice />;
  if (code === "RATE_LIMITED") return <Alert tone="warning">{t("discovery.rateLimited")}</Alert>;
  return <LoadError message={errorMessage(t, error)} onRetry={onRetry} />;
}

const STATUS_TONE: Record<CompanyAssessmentInvitation["status"], Tone> = {
  PENDING: "info",
  ACCEPTED: "info",
  COMPLETED: "success",
  DECLINED: "neutral",
  EXPIRED: "neutral",
  CANCELLED: "neutral",
};

export function InvitationStatusBadge({ status }: { status: CompanyAssessmentInvitation["status"] }) {
  const { t } = useI18n();
  return <Badge tone={STATUS_TONE[status]}>{t(`companyInvitations.status.${status}`)}</Badge>;
}

/** A candidate's name, or "Hidden profile" when the API returns none (they have since hidden their profile). */
export function candidateName(t: ReturnType<typeof useI18n>["t"], fullName: string | null) {
  return fullName ?? t("companyInvitations.hiddenProfile");
}

/** Long skill names wrap on phones instead of overflowing. */
const WRAP = "h-auto min-h-6 whitespace-normal py-0.5";

type Verified = NonNullable<CandidateView["verifiedSkills"]>[number];
type SelfReported = CandidateView["selfReportedSkills"][number];

/**
 * The skills a company sees for a candidate: verified ones first (level and medal from confidence
 * 50, otherwise "more evidence needed"), then self-reported ones, which say so. Verified skills the
 * candidate hides are null in the view and never shown.
 */
export function CandidateSkills({ verified, selfReported, limit }: { verified: Verified[] | null; selfReported: SelfReported[]; limit?: number }) {
  const { t } = useI18n();
  const verifiedIds = new Set((verified ?? []).map((v) => v.skill.id));
  const items = [
    ...(verified ?? []).map((v) => {
      const level = verifiedSkillLevel(v.score, v.confidence);
      const medal = skillMedal(v.score, v.confidence);
      return {
        key: v.skill.id,
        node: (
          <Badge tone="success" className={WRAP}>
            {medal && <SkillMedal medal={medal} label={t(`medals.${medal}`)} />}
            {level ? t("discovery.skillVerified", { name: v.skill.name, level: t(`passport.levels.${level}`) }) : t("discovery.skillVerifiedNoLevel", { name: v.skill.name })}
          </Badge>
        ),
      };
    }),
    ...selfReported
      .filter((s) => !verifiedIds.has(s.skill.id))
      .map((s) => ({ key: s.skill.id, node: <Badge className={WRAP}>{t("discovery.skillSelfReported", { name: s.skill.name, level: t(`passport.levels.${s.level}`) })}</Badge> })),
  ];
  if (items.length === 0) return <p className="type-body-small text-muted-foreground">{t("discovery.noSkills")}</p>;
  const shown = limit ? items.slice(0, limit) : items;
  return (
    <ul className="flex flex-wrap gap-2" aria-label={t("discovery.skillsLabel")}>
      {shown.map((item) => (
        <li key={item.key}>{item.node}</li>
      ))}
      {shown.length < items.length && <li className="type-caption self-center text-muted-foreground">{t("discovery.moreSkills", { count: items.length - shown.length })}</li>}
    </ul>
  );
}

/** Live fit for the chosen job, as a number and a bar. A guide only. */
export function FitMeter({ fit }: { fit: number }) {
  const { t } = useI18n();
  return (
    <span className="flex w-full flex-col gap-1 sm:w-40">
      <span className="flex items-baseline gap-1">
        <span className="type-label text-foreground">{fit}</span>
        <span className="type-caption text-muted-foreground">{t("jobFeed.fitLabel")}</span>
      </span>
      <Progress value={fit} label={t("jobFeed.fitAria", { fit })} />
    </span>
  );
}

export function BackLink({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} className="inline-flex items-center gap-1 self-start type-label text-muted-foreground hover:text-foreground hover:underline">
      <ChevronLeftIcon size={16} />
      {label}
    </Link>
  );
}

export function ScreenSkeleton({ label }: { label: string }) {
  return (
    <div aria-busy="true" aria-label={label} className="flex flex-col gap-3">
      <Skeleton className="h-24 w-full" />
      <Skeleton className="h-24 w-full" />
    </div>
  );
}

/** The link to Discover, for empty states. */
export function DiscoverLink() {
  const { t } = useI18n();
  return (
    <Link href="/candidates" className={buttonClasses({ variant: "outline", size: "sm" })}>
      {t("discovery.goDiscover")}
    </Link>
  );
}

/**
 * Save or unsave a candidate for the company. Private: the candidate is never told. Every discovery
 * list and the saved list are refreshed afterwards.
 */
export function useSaveCandidate(companyId: string) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ profileId, save }: { profileId: string; save: boolean }) => (save ? client.saveCandidate(companyId, profileId) : client.unsaveCandidate(companyId, profileId)),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: queryKeys.discoveryAll(companyId) }),
  });
}

export function SaveButton({ saved, name, pending, onToggle }: { saved: boolean; name: string; pending: boolean; onToggle: () => void }) {
  const { t } = useI18n();
  return (
    <Button
      size="sm"
      variant={saved ? "secondary" : "outline"}
      icon={<BookmarkIcon size={16} />}
      aria-pressed={saved}
      aria-label={t(saved ? "discovery.unsaveFor" : "discovery.saveFor", { name })}
      loading={pending}
      onClick={onToggle}
    >
      {t(saved ? "discovery.saved" : "discovery.save")}
    </Button>
  );
}

/**
 * "Rank by fit for a job": the company's jobs that are not closed. `noneLabel` names what happens
 * with no job, which differs by screen (most recently updated, most recently saved, or no fit shown).
 */
export function JobSelect({ companyId, value, onChange, noneLabel }: { companyId: string; value: string | null; onChange: (jobId: string | null) => void; noneLabel: string }) {
  const { t } = useI18n();
  const client = useApiClient();
  const jobs = useQuery({ queryKey: queryKeys.companyJobs(companyId), queryFn: () => client.listCompanyJobs(companyId), retry: false });
  const options = (jobs.data ?? []).filter((j) => j.status !== "CLOSED").map((j) => ({ value: j.id, label: j.title }));
  return (
    <Select
      className="sm:max-w-sm"
      label={t("discovery.job")}
      helperText={t("discovery.jobHelp")}
      value={value ?? ""}
      disabled={jobs.isPending}
      onChange={(e) => onChange(e.target.value || null)}
      options={[{ value: "", label: noneLabel }, ...options]}
    />
  );
}
