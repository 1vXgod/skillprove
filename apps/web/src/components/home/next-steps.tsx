"use client";

import { formatDate, type Locale, type Translate } from "@skillprove/shared/i18n";
import type { NextStepItem } from "@skillprove/validation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "../../lib/cn";
import { useI18n } from "../../lib/i18n";
import { isNewCandidate, nextStepHref } from "../../lib/next-steps";
import { errorMessage, queryKeys, useApiClient } from "../../lib/use-api";
import { ArrowUpIcon, BriefcaseIcon, ChevronRightIcon, ClockIcon, InboxIcon, MailIcon, SparkleIcon, SuccessIcon, UserIcon } from "../icons";
import { Alert, Button, buttonClasses, Card, CardContent, CardHeader, EmptyState, IconTile, Skeleton } from "../ui";

type Tone = "primary" | "success" | "warning" | "error" | "neutral";

/** Each item's icon, colour and text on the website. Jobs and applications point to the app. */
function describe(t: Translate, locale: Locale, step: NextStepItem): { icon: ReactNode; tone: Tone; title: string; body: string } {
  switch (step.kind) {
    case "continueAttempt":
      return { icon: <ClockIcon size={18} />, tone: "warning", title: t("nextSteps.continueTitle"), body: t("nextSteps.continueBody", { title: step.title }) };
    case "assessmentInvitation":
      return {
        icon: <MailIcon size={18} />,
        tone: "primary",
        title: t("nextSteps.assessmentInvitationTitle", { company: step.companyName }),
        body: t("nextSteps.assessmentInvitationBodyWeb", { title: step.assessmentTitle, date: formatDate(locale, new Date(step.deadline)) }),
      };
    case "applicationUpdate":
      return {
        icon: step.status === "SHORTLISTED" ? <SparkleIcon size={18} /> : <InboxIcon size={18} />,
        tone: step.status === "SHORTLISTED" ? "success" : "neutral",
        title: t(step.status === "SHORTLISTED" ? "nextSteps.shortlistedTitle" : "nextSteps.declinedTitle"),
        body: t("nextSteps.applicationBodyWeb"),
      };
    case "companyInvitations":
      return { icon: <MailIcon size={18} />, tone: "primary", title: t("nextSteps.invitationsTitle", { count: step.count }), body: t("nextSteps.invitationsBody") };
    case "finishProfile":
      return { icon: <UserIcon size={18} />, tone: "primary", title: t("nextSteps.profileTitle", { percent: step.percent }), body: t("nextSteps.profileBody", { item: t(`completeness.items.${step.item}`) }) };
    case "jobFit":
      return { icon: <BriefcaseIcon size={18} />, tone: "success", title: step.title, body: t("nextSteps.jobFitBodyWeb", { company: step.companyName, fit: step.fit }) };
    case "raiseFit":
      return {
        icon: <ArrowUpIcon size={18} />,
        tone: "primary",
        title: t("nextSteps.raiseTitle", { gain: step.gain }),
        body: t("nextSteps.raiseBody", { assessment: step.assessmentTitle, skill: step.skillName, job: step.jobTitle }),
      };
  }
}

/**
 * "What to do next" at the top of the web Home (Milestone 11a, slice 2), from the same
 * `GET /me/next-steps` as the app. Items with a page on the website link there; jobs and
 * applications say to use the app, and an application update can be marked read here.
 */
export function NextSteps() {
  const { t, locale } = useI18n();
  const client = useApiClient();
  const queryClient = useQueryClient();
  const steps = useQuery({ queryKey: queryKeys.nextSteps(locale), queryFn: client.getNextSteps, retry: false });
  const markRead = useMutation({
    mutationFn: (notificationId: string) => client.markNotificationRead(notificationId),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.nextStepsAll });
      void queryClient.invalidateQueries({ queryKey: queryKeys.notifications });
    },
  });

  if (steps.isPending) {
    return (
      <Card aria-busy="true" aria-label={t("common.loading")}>
        <CardHeader title={t("nextSteps.title")} description={t("nextSteps.description")} />
        <CardContent className="flex flex-col gap-3">
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
        </CardContent>
      </Card>
    );
  }
  if (steps.isError) {
    return (
      <Card>
        <CardHeader title={t("nextSteps.title")} />
        <CardContent>
          <Alert tone="error" title={t("errors.loadFailed")}>
            <div className="flex flex-col items-start gap-2">
              {errorMessage(t, steps.error)}
              <Button size="sm" variant="outline" onClick={() => void steps.refetch()}>
                {t("common.tryAgain")}
              </Button>
            </div>
          </Alert>
        </CardContent>
      </Card>
    );
  }

  if (isNewCandidate(steps.data)) {
    return (
      <Card>
        <CardContent>
          <EmptyState
            icon={<UserIcon size={20} />}
            title={t("nextSteps.welcomeTitle")}
            description={t("nextSteps.welcomeBody")}
            action={
              <Link href="/profile" className={buttonClasses({ variant: "glow" })}>
                {t("profile.createAction")}
              </Link>
            }
          />
        </CardContent>
      </Card>
    );
  }

  if (steps.data.length === 0) {
    return (
      <Card>
        <CardHeader title={t("nextSteps.title")} />
        <CardContent>
          <EmptyState
            icon={<SuccessIcon size={20} />}
            title={t("nextSteps.emptyTitle")}
            description={t("nextSteps.emptyBodyWeb")}
            action={
              <Link href="/take" className={buttonClasses({ size: "sm", variant: "outline" })}>
                {t("home.takeAction")}
              </Link>
            }
          />
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader title={t("nextSteps.title")} description={t("nextSteps.description")} />
      <ul className="mt-3 flex flex-col">
        {steps.data.map((step, index) => (
          <li key={`${step.kind}-${index}`} className={cn(index > 0 && "border-t border-border")}>
            <NextStepRow step={step} marking={markRead.isPending && markRead.variables === (step.kind === "applicationUpdate" ? step.notificationId : null)} onMarkRead={(id) => markRead.mutate(id)} />
          </li>
        ))}
      </ul>
    </Card>
  );
}

function NextStepRow({ step, marking, onMarkRead }: { step: NextStepItem; marking: boolean; onMarkRead: (notificationId: string) => void }) {
  const { t, locale } = useI18n();
  const { icon, tone, title, body } = describe(t, locale, step);
  const href = nextStepHref(step);
  const content = (
    <>
      <IconTile icon={icon} tone={tone} size="sm" />
      {/* basis-48: on a phone a button beside the text wraps below it instead of squeezing it. */}
      <span className="flex min-w-0 flex-1 basis-48 flex-col gap-0.5">
        <span className="type-label break-words text-foreground">{title}</span>
        <span className="type-body-small break-words text-muted-foreground">{body}</span>
      </span>
    </>
  );
  if (href) {
    return (
      <Link href={href} className="flex items-center gap-3 px-5 py-4 transition-colors duration-150 hover:bg-muted/60 sm:px-6">
        {content}
        <ChevronRightIcon size={18} className="shrink-0 text-muted-foreground" />
      </Link>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-3 px-5 py-4 sm:flex-nowrap sm:px-6">
      {content}
      {step.kind === "applicationUpdate" && (
        <Button variant="ghost" size="sm" loading={marking} onClick={() => onMarkRead(step.notificationId)} className="ml-11 sm:ml-0">
          {t("notificationCenter.markRead")}
        </Button>
      )}
    </div>
  );
}
