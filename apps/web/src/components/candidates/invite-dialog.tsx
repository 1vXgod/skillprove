"use client";

import { ApiClientError } from "@skillprove/api-client";
import { ASSESSMENT_LIMITS, INVITATION_DEADLINE_DEFAULT_DAYS, INVITATION_DEADLINE_MAX_DAYS, INVITATION_DEADLINE_MIN_DAYS, INVITATIONS_PER_DAY } from "@skillprove/shared";
import { formatDate } from "@skillprove/shared/i18n";
import { createAssessmentInvitationSchema, type CompanyAssessmentInvitation } from "@skillprove/validation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { useI18n } from "../../lib/i18n";
import { errorMessage, fieldErrorsOf, fieldMessage, queryKeys, useApiClient } from "../../lib/use-api";
import { SendIcon } from "../icons";
import { Alert, Button, buttonClasses, Dialog, Input, Select, Skeleton } from "../ui";
import { errorCode } from "./shared";

const DAY = 86_400_000;

/**
 * Invite one candidate to one of the company's published assessments (Milestone 12, slice 5): a
 * deadline of 3 to 30 days and an optional passing score. The candidate sees exactly what the
 * company will get before accepting. Every refusal is explained in the dialog.
 */
export function InviteDialog({
  open,
  onOpenChange,
  companyId,
  candidate,
  onInvited,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companyId: string;
  candidate: { profileId: string; fullName: string };
  onInvited: (invitation: CompanyAssessmentInvitation) => void;
}) {
  const { t } = useI18n();
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t("invite.title", { name: candidate.fullName })} description={t("invite.description")} fullScreenOnPhone>
      {/* Keyed by opening, so each time starts from the defaults. */}
      {open && <InviteForm companyId={companyId} candidate={candidate} onCancel={() => onOpenChange(false)} onInvited={onInvited} />}
    </Dialog>
  );
}

function InviteForm({ companyId, candidate, onCancel, onInvited }: { companyId: string; candidate: { profileId: string; fullName: string }; onCancel: () => void; onInvited: (invitation: CompanyAssessmentInvitation) => void }) {
  const { t, locale } = useI18n();
  const client = useApiClient();
  const queryClient = useQueryClient();
  const assessments = useQuery({
    queryKey: [...queryKeys.assessments(companyId), "published"],
    // The API's largest page. A company with more published assessments sees the 50 most recent.
    queryFn: () => client.listAssessments(companyId, { status: "PUBLISHED", pageSize: ASSESSMENT_LIMITS.pageSizeMax }),
    retry: false,
  });
  const [assessmentId, setAssessmentId] = useState("");
  const [days, setDays] = useState(String(INVITATION_DEADLINE_DEFAULT_DAYS));
  const [passing, setPassing] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  // The deadline shown counts from when the dialog opened; the API counts from when it receives the invitation.
  const [openedAt] = useState(() => Date.now());
  const invite = useMutation({
    mutationFn: (input: { assessmentId: string; deadlineDays: number; passingScore: number | null }) => client.inviteCandidate(companyId, { ...input, profileId: candidate.profileId }),
    onSuccess: (invitation) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.assessmentInvitationsAll(companyId) });
      onInvited(invitation);
    },
    onError: (error) => setFields(fieldErrorsOf(error) ?? {}),
  });

  const daysNumber = Number(days);
  const deadline = Number.isInteger(daysNumber) && daysNumber >= INVITATION_DEADLINE_MIN_DAYS && daysNumber <= INVITATION_DEADLINE_MAX_DAYS ? new Date(openedAt + daysNumber * DAY) : null;

  const submit = () => {
    const input = { assessmentId, profileId: candidate.profileId, deadlineDays: days.trim() === "" ? Number.NaN : daysNumber, passingScore: passing.trim() === "" ? null : Number(passing) };
    // The same schema the API uses, so mistakes show before anything is sent.
    const parsed = createAssessmentInvitationSchema.safeParse(input);
    if (!parsed.success) {
      setFields(Object.fromEntries(parsed.error.issues.map((issue) => [String(issue.path[0]), issue.message])));
      return;
    }
    setFields({});
    invite.mutate({ assessmentId, deadlineDays: parsed.data.deadlineDays ?? INVITATION_DEADLINE_DEFAULT_DAYS, passingScore: parsed.data.passingScore ?? null });
  };

  const items = assessments.data?.items ?? [];
  return (
    <form
      className="flex flex-col gap-4"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      {invite.isError && <InviteError error={invite.error} name={candidate.fullName} />}
      {assessments.isPending ? (
        <Skeleton className="h-16 w-full" />
      ) : assessments.isError ? (
        <Alert tone="error">{errorMessage(t, assessments.error)}</Alert>
      ) : items.length === 0 ? (
        <Alert tone="info">
          <span className="flex flex-col gap-2">
            <span>{t("invite.noAssessments")}</span>
            <Link href="/assessments" className="type-label text-accent underline-offset-4 hover:underline">
              {t("invite.noAssessmentsLink")}
            </Link>
          </span>
        </Alert>
      ) : (
        <Select
          label={t("invite.assessment")}
          value={assessmentId}
          placeholder={t("invite.assessmentPlaceholder")}
          error={fieldMessage(t, fields.assessmentId)}
          onChange={(e) => setAssessmentId(e.target.value)}
          options={items.map((a) => ({ value: a.id, label: a.title }))}
        />
      )}
      <Input
        label={t("invite.deadlineDays")}
        type="number"
        inputMode="numeric"
        min={INVITATION_DEADLINE_MIN_DAYS}
        max={INVITATION_DEADLINE_MAX_DAYS}
        value={days}
        error={fields.deadlineDays ? t("invite.deadlineInvalid", { min: INVITATION_DEADLINE_MIN_DAYS, max: INVITATION_DEADLINE_MAX_DAYS }) : undefined}
        helperText={deadline ? t("invite.deadlineOn", { date: formatDate(locale, deadline) }) : t("invite.deadlineHelp", { min: INVITATION_DEADLINE_MIN_DAYS, max: INVITATION_DEADLINE_MAX_DAYS })}
        onChange={(e) => setDays(e.target.value)}
      />
      <Input
        label={t("invite.passingScore")}
        labelHint={t("common.optional")}
        type="number"
        inputMode="numeric"
        min={0}
        max={100}
        value={passing}
        error={fields.passingScore ? t("invite.passingInvalid") : undefined}
        helperText={t("invite.passingHelp")}
        onChange={(e) => setPassing(e.target.value)}
      />
      <div className="flex flex-col gap-1 rounded-lg bg-muted/60 p-4">
        <p className="type-label text-foreground">{t("invite.sharesTitle", { name: candidate.fullName })}</p>
        <ul className="list-disc pl-5 type-body-small text-muted-foreground">
          <li>{t("invite.sharesScore")}</li>
          <li>{passing.trim() === "" ? t("invite.sharesNoPass") : t("invite.sharesPass")}</li>
          <li>{t("invite.sharesSkills")}</li>
          <li>{t("invite.sharesNoAnswers")}</li>
        </ul>
        <p className="type-caption text-muted-foreground">{t("invite.limit", { max: INVITATIONS_PER_DAY })}</p>
      </div>
      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end max-sm:sticky max-sm:-bottom-6 max-sm:-mx-6 max-sm:border-t max-sm:border-border max-sm:bg-surface-raised max-sm:px-6 max-sm:py-4">
        <Button type="button" variant="outline" onClick={onCancel}>
          {t("common.cancel")}
        </Button>
        <Button type="submit" icon={<SendIcon size={16} />} loading={invite.isPending} disabled={items.length === 0}>
          {t("invite.send")}
        </Button>
      </div>
    </form>
  );
}

/** Each refusal in words: already invited, too soon (with the date), the daily limit, or not invitable. */
function InviteError({ error, name }: { error: unknown; name: string }) {
  const { t, locale } = useI18n();
  const code = errorCode(error);
  if (code === "INVITATION_OPEN") {
    return (
      <Alert tone="warning">
        <span className="flex flex-col gap-2">
          <span>{t("invite.errors.open", { name })}</span>
          <Link href="/candidates/invitations" className="type-label text-accent underline-offset-4 hover:underline">
            {t("invite.errors.openLink")}
          </Link>
        </span>
      </Alert>
    );
  }
  if (code === "INVITATION_WAIT") {
    const until = error instanceof ApiClientError ? error.details?.waitUntil : undefined;
    return <Alert tone="warning">{until ? t("invite.errors.waitUntil", { date: formatDate(locale, new Date(until)) }) : t("errors.invitationWait")}</Alert>;
  }
  if (code === "RATE_LIMITED") return <Alert tone="warning">{t("invite.errors.limit", { max: INVITATIONS_PER_DAY })}</Alert>;
  if (code === "NOT_FOUND") return <Alert tone="error">{t("invite.errors.notFound", { name })}</Alert>;
  if (code === "COMPANY_UNVERIFIED") return <Alert tone="error">{t("discovery.unverified")}</Alert>;
  // Field errors are shown on their fields.
  if (code === "BAD_REQUEST" && Object.keys(fieldErrorsOf(error) ?? {}).length > 0) return null;
  return <Alert tone="error">{errorMessage(t, error)}</Alert>;
}

/** After inviting: a confirmation with a link to the new invitation. */
export function InvitedNotice({ invitation, name }: { invitation: CompanyAssessmentInvitation; name: string }) {
  const { t } = useI18n();
  return (
    <Alert tone="success">
      <span className="flex flex-col gap-2">
        <span>{t("invite.sent", { name, title: invitation.assessment.title })}</span>
        <Link href={`/candidates/invitations/${encodeURIComponent(invitation.id)}`} className={buttonClasses({ variant: "link", size: "sm", className: "self-start p-0" })}>
          {t("invite.view")}
        </Link>
      </span>
    </Alert>
  );
}
