"use client";

import { formatDate } from "@skillprove/shared/i18n";
import { ASSESSMENT_INVITATION_STATUSES, type CompanyAssessmentInvitation, type CompanyAssessmentInvitationDetail } from "@skillprove/validation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { cn } from "../../lib/cn";
import { useI18n } from "../../lib/i18n";
import { errorMessage, queryKeys, useApiClient } from "../../lib/use-api";
import { ChevronRightIcon, CloseIcon, InboxIcon } from "../icons";
import { Alert, AlertDialog, Avatar, Badge, Button, Card, CardContent, CardHeader, ChipGroup, EmptyState, Select, Separator, SkillMedal } from "../ui";
import { BackLink, candidateName, CandidateTabs, DiscoverLink, errorCode, InvitationStatusBadge, ReadError, ScreenSkeleton, useRecruiting } from "./shared";

type Status = CompanyAssessmentInvitation["status"];

/** Cancel a pending invitation. INVITATION_FINAL (it was answered meanwhile) refreshes, and says so. */
function useCancelInvitation(companyId: string) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (invitationId: string) => client.cancelAssessmentInvitation(companyId, invitationId),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: queryKeys.assessmentInvitationsAll(companyId) }),
  });
}

function CancelError({ error }: { error: unknown }) {
  const { t } = useI18n();
  return <Alert tone={errorCode(error) === "INVITATION_FINAL" ? "warning" : "error"}>{errorCode(error) === "INVITATION_FINAL" ? t("companyInvitations.cancelFinal") : errorMessage(t, error)}</Alert>;
}

/** The compact result in a list row: only the parts the candidate consented to. */
function CompactResult({ result }: { result: CompanyAssessmentInvitation["result"] }) {
  const { t } = useI18n();
  if (!result) return null;
  const parts = [
    result.overallScore !== undefined && <span key="score" className="type-label text-foreground">{t("companyInvitations.score", { score: Math.round(result.overallScore) })}</span>,
    result.passed !== undefined && <Badge key="passed" tone={result.passed ? "success" : "error"}>{t(result.passed ? "companyInvitations.passed" : "companyInvitations.notPassed")}</Badge>,
  ].filter(Boolean);
  if (parts.length === 0) return null;
  return <span className="flex flex-wrap items-center gap-2" data-testid="compact-result">{parts}</span>;
}

/**
 * The company's assessment invitations (Milestone 12, slice 5), newest first, filtered by status
 * and assessment. A candidate who has since hidden their profile shows as "Hidden profile", with
 * status and dates kept. Completed rows show the consented score and pass or fail.
 */
export function CompanyInvitations() {
  const { t, locale } = useI18n();
  const client = useApiClient();
  const { companyId, blocked } = useRecruiting();
  const [status, setStatus] = useState<Status | "">("");
  const [assessmentId, setAssessmentId] = useState("");
  const query = new URLSearchParams({ status, assessmentId }).toString();
  const list = useQuery({
    queryKey: queryKeys.assessmentInvitations(companyId, query),
    queryFn: () => client.listCompanyAssessmentInvitations(companyId, { ...(status ? { status } : {}), ...(assessmentId ? { assessmentId } : {}) }),
    enabled: blocked === null,
    retry: false,
  });
  const assessments = useQuery({
    queryKey: [...queryKeys.assessments(companyId), "published"],
    queryFn: () => client.listAssessments(companyId, { status: "PUBLISHED", pageSize: 100 }),
    enabled: blocked === null,
    retry: false,
  });
  const cancel = useCancelInvitation(companyId);
  const [confirming, setConfirming] = useState<CompanyAssessmentInvitation | null>(null);

  if (blocked) {
    return (
      <div className="flex flex-col gap-5">
        <CandidateTabs current="invitations" />
        {blocked}
      </div>
    );
  }

  const filtered = status !== "" || assessmentId !== "";
  return (
    <div className="flex flex-col gap-5">
      <CandidateTabs current="invitations" />
      <div className="flex flex-col gap-3">
        <ChipGroup
          legend={t("companyInvitations.filterStatus")}
          name="invitation-status"
          value={status}
          onChange={setStatus}
          options={[{ value: "" as const, label: t("companyInvitations.filterAll") }, ...ASSESSMENT_INVITATION_STATUSES.map((s) => ({ value: s, label: t(`companyInvitations.status.${s}`) }))]}
        />
        {(assessments.data?.items.length ?? 0) > 1 && (
          <Select
            className="sm:max-w-sm"
            label={t("companyInvitations.filterAssessment")}
            value={assessmentId}
            onChange={(e) => setAssessmentId(e.target.value)}
            options={[{ value: "", label: t("companyInvitations.allAssessments") }, ...(assessments.data?.items ?? []).map((a) => ({ value: a.id, label: a.title }))]}
          />
        )}
      </div>
      {cancel.isSuccess && <Alert tone="success">{t("companyInvitations.cancelled")}</Alert>}
      {cancel.isError && <CancelError error={cancel.error} />}
      {list.isPending ? (
        <ScreenSkeleton label={t("companyInvitations.loading")} />
      ) : list.isError ? (
        <ReadError error={list.error} onRetry={() => void list.refetch()} />
      ) : list.data.length === 0 ? (
        <Card>
          <CardContent>
            <EmptyState
              icon={<InboxIcon size={20} />}
              title={t(filtered ? "companyInvitations.emptyFiltered" : "companyInvitations.empty")}
              description={filtered ? undefined : t("companyInvitations.emptyBody")}
              action={filtered ? undefined : <DiscoverLink />}
            />
          </CardContent>
        </Card>
      ) : (
        <Card>
          {/* A table from xl up, where the columns fit beside the sidebar; stacked rows below that. */}
          <div aria-hidden="true" className="hidden items-center gap-4 border-b border-border px-6 py-3 type-caption uppercase tracking-wide text-muted-foreground xl:flex">
            <span className="min-w-0 flex-1">{t("companyInvitations.columns.candidate")}</span>
            <span className="w-32">{t("companyInvitations.columns.status")}</span>
            <span className="w-40">{t("companyInvitations.columns.result")}</span>
            <span className="w-44">{t("companyInvitations.columns.dates")}</span>
            <span className="w-52" />
          </div>
          <ul>
            {list.data.map((invitation, index) => {
              const name = candidateName(t, invitation.candidate.fullName);
              return (
                <li key={invitation.id} className={cn("flex flex-col gap-3 px-5 py-4 xl:flex-row xl:items-center xl:gap-4 xl:px-6", index > 0 && "border-t border-border")}>
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <Link
                      href={`/candidates/invitations/${encodeURIComponent(invitation.id)}`}
                      aria-label={t("companyInvitations.open", { name, title: invitation.assessment.title })}
                      className={cn("type-label break-words underline-offset-4 hover:underline", invitation.candidate.fullName ? "text-foreground" : "text-muted-foreground")}
                    >
                      {name}
                    </Link>
                    <span className="type-body-small break-words text-muted-foreground">{invitation.assessment.title}</span>
                  </span>
                  <span className="flex flex-wrap items-center gap-3 xl:contents">
                    <span className="xl:w-32">
                      <InvitationStatusBadge status={invitation.status} />
                    </span>
                    <span className="xl:w-40">
                      <CompactResult result={invitation.result} />
                    </span>
                  </span>
                  <span className="flex flex-col type-caption text-muted-foreground xl:w-44">
                    <span>{t("companyInvitations.sentOn", { date: formatDate(locale, new Date(invitation.createdAt)) })}</span>
                    <span>{latestDate(t, locale, invitation)}</span>
                  </span>
                  <span className="flex shrink-0 items-center justify-between gap-2 xl:w-52 xl:justify-end">
                    {invitation.status === "PENDING" ? (
                      <Button size="sm" variant="outline" icon={<CloseIcon size={14} />} onClick={() => setConfirming(invitation)} loading={cancel.isPending && cancel.variables === invitation.id}>
                        {t("companyInvitations.cancel")}
                      </Button>
                    ) : (
                      <span />
                    )}
                    <ChevronRightIcon size={18} className="hidden shrink-0 text-muted-foreground xl:block" />
                  </span>
                </li>
              );
            })}
          </ul>
        </Card>
      )}
      <AlertDialog
        open={confirming !== null}
        onOpenChange={(open) => !open && setConfirming(null)}
        title={t("companyInvitations.cancelTitle")}
        description={confirming ? t("companyInvitations.cancelBody", { name: candidateName(t, confirming.candidate.fullName) }) : ""}
        confirmLabel={t("companyInvitations.cancel")}
        cancelLabel={t("companyInvitations.keep")}
        destructive
        onConfirm={() => {
          if (confirming) cancel.mutate(confirming.id);
          setConfirming(null);
        }}
      />
    </div>
  );
}

/**
 * One invitation (Milestone 12, slice 5): its timeline, and once completed the result exactly as the
 * candidate consented to show it. The result was fixed at completion; reading it is logged.
 */
export function CompanyInvitationDetail({ invitationId }: { invitationId: string }) {
  const { t } = useI18n();
  const client = useApiClient();
  const { companyId, blocked } = useRecruiting();
  const detail = useQuery({
    queryKey: queryKeys.assessmentInvitation(companyId, invitationId),
    queryFn: () => client.getCompanyAssessmentInvitation(companyId, invitationId),
    enabled: blocked === null,
    retry: false,
  });
  const cancel = useCancelInvitation(companyId);
  const [confirming, setConfirming] = useState(false);
  const back = <BackLink href="/candidates/invitations" label={t("companyInvitations.back")} />;

  if (blocked) {
    return (
      <div className="flex flex-col gap-5">
        <CandidateTabs current="invitations" />
        {blocked}
      </div>
    );
  }
  if (detail.isPending) return <ScreenSkeleton label={t("common.loading")} />;
  if (detail.isError) {
    return (
      <div className="flex flex-col gap-5">
        <CandidateTabs current="invitations" />
        {back}
        {errorCode(detail.error) === "NOT_FOUND" ? (
          <EmptyState icon={<InboxIcon size={20} />} title={t("companyInvitations.notFound")} />
        ) : (
          <ReadError error={detail.error} onRetry={() => void detail.refetch()} />
        )}
      </div>
    );
  }

  const invitation = detail.data;
  const name = candidateName(t, invitation.candidate.fullName);
  return (
    <div className="flex flex-col gap-6">
      <CandidateTabs current="invitations" />
      {back}
      {cancel.isSuccess && <Alert tone="success">{t("companyInvitations.cancelled")}</Alert>}
      {cancel.isError && <CancelError error={cancel.error} />}
      <Card>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex min-w-0 items-start gap-3">
              <Avatar name={name} size="lg" />
              <div className="flex min-w-0 flex-col gap-1">
                {invitation.candidate.profileId ? (
                  <Link href={`/candidates/${encodeURIComponent(invitation.candidate.profileId)}`} className="type-h3 break-words text-foreground underline-offset-4 hover:underline">
                    {name}
                  </Link>
                ) : (
                  <h2 className="type-h3 text-muted-foreground">{name}</h2>
                )}
                <p className="type-body break-words text-muted-foreground">{invitation.assessment.title}</p>
                <div>
                  <InvitationStatusBadge status={invitation.status} />
                </div>
              </div>
            </div>
            {invitation.status === "PENDING" && (
              <Button variant="outline" icon={<CloseIcon size={16} />} loading={cancel.isPending} onClick={() => setConfirming(true)}>
                {t("companyInvitations.cancel")}
              </Button>
            )}
          </div>
          {!invitation.candidate.fullName && <p className="type-body-small text-muted-foreground">{t("companyInvitations.hiddenProfileBody")}</p>}
          <Timeline invitation={invitation} />
        </CardContent>
      </Card>

      {invitation.status === "COMPLETED" && invitation.result ? (
        <ResultCard invitation={invitation} />
      ) : (
        <Alert tone="info">{t(`companyInvitations.next.${invitation.status}`, { name })}</Alert>
      )}

      <AlertDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t("companyInvitations.cancelTitle")}
        description={t("companyInvitations.cancelBody", { name })}
        confirmLabel={t("companyInvitations.cancel")}
        cancelLabel={t("companyInvitations.keep")}
        destructive
        onConfirm={() => {
          setConfirming(false);
          cancel.mutate(invitation.id);
        }}
      />
    </div>
  );
}

/** The second date in a list row: what happened last, or the deadline while it is still open. */
function latestDate(t: ReturnType<typeof useI18n>["t"], locale: ReturnType<typeof useI18n>["locale"], invitation: CompanyAssessmentInvitation): string {
  const at = (iso: string) => formatDate(locale, new Date(iso));
  if (invitation.completedAt) return t("companyInvitations.completedOn", { date: at(invitation.completedAt) });
  if (invitation.declinedAt) return t("companyInvitations.declinedOn", { date: at(invitation.declinedAt) });
  if (invitation.expiredAt) return t("companyInvitations.expiredOn", { date: at(invitation.expiredAt) });
  if (invitation.cancelledAt) return t("companyInvitations.cancelledOn", { date: at(invitation.cancelledAt) });
  return t("companyInvitations.dueOn", { date: at(invitation.deadline) });
}

function Timeline({ invitation }: { invitation: CompanyAssessmentInvitationDetail }) {
  const { t, locale } = useI18n();
  const at = (iso: string) => formatDate(locale, new Date(iso));
  const lines = [
    t("companyInvitations.sentOn", { date: at(invitation.createdAt) }),
    invitation.consentedAt && t("companyInvitations.acceptedOn", { date: at(invitation.consentedAt) }),
    invitation.completedAt && t("companyInvitations.completedOn", { date: at(invitation.completedAt) }),
    invitation.declinedAt && t("companyInvitations.declinedOn", { date: at(invitation.declinedAt) }),
    invitation.expiredAt && t("companyInvitations.expiredOn", { date: at(invitation.expiredAt) }),
    invitation.cancelledAt && t("companyInvitations.cancelledOn", { date: at(invitation.cancelledAt) }),
    (invitation.status === "PENDING" || invitation.status === "ACCEPTED") && t("companyInvitations.dueOn", { date: at(invitation.deadline) }),
    invitation.passingScore !== null && t("companyInvitations.passingScore", { score: invitation.passingScore }),
  ].filter((line): line is string => Boolean(line));
  return (
    <ul className="flex flex-col gap-1 type-body-small text-muted-foreground">
      {lines.map((line) => (
        <li key={line}>{line}</li>
      ))}
    </ul>
  );
}

/** The frozen result: only the parts the stored consent showed. Answers are never shared. */
function ResultCard({ invitation }: { invitation: CompanyAssessmentInvitationDetail }) {
  const { t } = useI18n();
  const result = invitation.result!;
  return (
    <Card data-testid="invitation-result">
      <CardHeader title={t("companyInvitations.resultTitle")} description={t("companyInvitations.resultFixed")} />
      <CardContent className="flex flex-col gap-4">
        {(result.overallScore !== undefined || result.passed !== undefined) && (
          <div className="flex flex-wrap items-center gap-4">
            {result.overallScore !== undefined && (
              <span className="flex items-baseline gap-2">
                <span className="type-display text-primary">{Math.round(result.overallScore)}</span>
                <span className="type-body-small text-muted-foreground">{t("companyInvitations.overallScore")}</span>
              </span>
            )}
            {result.passed !== undefined && <Badge tone={result.passed ? "success" : "error"}>{t(result.passed ? "companyInvitations.passed" : "companyInvitations.notPassed")}</Badge>}
          </div>
        )}
        {result.skills.length > 0 && (
          <>
            <Separator />
            <ul className="flex flex-col gap-3" aria-label={t("companyInvitations.skillsTitle")}>
              {result.skills.map((skill) => (
                <li key={skill.skillId} className="flex flex-wrap items-center justify-between gap-2">
                  <span className="type-label break-words text-foreground">{skill.name}</span>
                  {skill.status === "verified" && skill.level ? (
                    <span className="flex items-center gap-2">
                      {skill.medal && <SkillMedal medal={skill.medal} label={t(`medals.${skill.medal}`)} />}
                      <Badge tone="success">{t(`passport.levels.${skill.level}`)}</Badge>
                    </span>
                  ) : (
                    <span className="flex flex-col items-end gap-0.5 text-right">
                      <Badge>{t("companyInvitations.skillPending")}</Badge>
                      <span className="type-caption text-muted-foreground">{t("companyInvitations.skillPendingBody")}</span>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
        <Separator />
        <ProducedNote conditions={invitation.conditions} />
        <Separator />
        <ul className="flex flex-col gap-1 type-caption text-muted-foreground">
          <li>{t("companyInvitations.noAnswers")}</li>
          <li>{t("companyInvitations.viewsLogged")}</li>
        </ul>
      </CardContent>
    </Card>
  );
}

/**
 * "How this score was produced" (assessment integrity, item 3): fixed facts about the test, so the
 * company reads the score as a strong screening signal to confirm in an interview, not as proof.
 */
function ProducedNote({ conditions }: { conditions: CompanyAssessmentInvitationDetail["conditions"] }) {
  const { t } = useI18n();
  return (
    <section className="flex flex-col gap-1" aria-labelledby="score-produced-title" data-testid="score-produced">
      <h3 id="score-produced-title" className="type-label text-foreground">
        {t("companyInvitations.produced.title")}
      </h3>
      <p className="type-body-small text-muted-foreground">
        {conditions.durationMinutes === null
          ? t("companyInvitations.produced.conditionsNoLimit", { count: conditions.questionCount })
          : t("companyInvitations.produced.conditions", { count: conditions.questionCount, minutes: conditions.durationMinutes })}
      </p>
      <p className="type-body-small text-muted-foreground">{t("companyInvitations.produced.confirm")}</p>
    </section>
  );
}
