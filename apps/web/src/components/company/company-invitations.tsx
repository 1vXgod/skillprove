"use client";

import { COMPANY_ROLES, type CompanyRole } from "@skillprove/permissions";
import { formatDate } from "@skillprove/shared/i18n";
import { invitationCreateSchema, type Invitation, type InvitationCreated } from "@skillprove/validation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { useCompany } from "../../lib/company";
import { useI18n } from "../../lib/i18n";
import { errorMessage, queryKeys, useApiClient } from "../../lib/use-api";
import { LoadError } from "../assessments/assessment-list";
import { CheckIcon, ClockIcon, LinkIcon, MailIcon } from "../icons";
import { Alert, AlertDialog, Button, Card, CardContent, CardHeader, EmptyState, Input, Select, Skeleton } from "../ui";
import { hasFieldErrors, useSchemaForm } from "./shared";

/** The invite link's address. The token comes from the API once and is never stored here. */
export const inviteLink = (origin: string, token: string) => `${origin}/invite/${encodeURIComponent(token)}`;

/**
 * Invitations for owners and admins. No email is sent: the inviter copies the link, shown once,
 * and the page says so.
 */
export function CompanyInvitations() {
  const { t } = useI18n();
  const { companyId, canManage, isOwner } = useCompany();
  if (!canManage || !companyId) return <Alert tone="info">{t("companies.invitations.managersOnly")}</Alert>;
  return (
    <div className="flex flex-col gap-6">
      <InviteForm companyId={companyId} isOwner={isOwner} />
      <PendingInvitations companyId={companyId} />
    </div>
  );
}

function InviteForm({ companyId, isOwner }: { companyId: string; isOwner: boolean }) {
  const { t } = useI18n();
  const client = useApiClient();
  const queryClient = useQueryClient();
  const form = useSchemaForm({ email: "", role: "RECRUITER" });
  const [created, setCreated] = useState<InvitationCreated | null>(null);
  const invite = useMutation({
    mutationFn: (input: { email: string; role: CompanyRole }) => client.createInvitation(companyId, input),
    onSuccess: async (result) => {
      setCreated(result);
      form.reset({ email: "", role: form.values.role });
      await queryClient.invalidateQueries({ queryKey: queryKeys.invitations(companyId) });
    },
  });

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const input = form.parse(invitationCreateSchema, form.values);
    if (input) {
      setCreated(null);
      invite.mutate(input);
    }
  }

  // Only owners invite owners; the API refuses it for anyone else.
  const roles = COMPANY_ROLES.filter((role) => isOwner || role !== "OWNER");
  return (
    <Card>
      <CardHeader title={t("companies.invitations.title")} description={t("companies.invitations.description")} />
      <CardContent className="flex flex-col gap-4">
        <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4 sm:flex-row sm:items-start" data-testid="invite-form">
          <Input className="sm:flex-1" label={t("companies.fields.email")} type="email" autoComplete="off" required {...form.text("email", invite.error)} />
          <Select
            className="sm:w-44"
            label={t("companies.fields.role")}
            value={form.values.role}
            onChange={(e) => form.set("role", e.target.value)}
            options={roles.map((role) => ({ value: role, label: t(`companies.roles.${role}`) }))}
          />
          <Button type="submit" className="sm:mt-7" loading={invite.isPending}>
            {t("companies.invitations.submit")}
          </Button>
        </form>
        {invite.isError && !hasFieldErrors(invite.error) && <Alert tone="error">{errorMessage(t, invite.error)}</Alert>}
        {created && <CreatedLink created={created} />}
      </CardContent>
    </Card>
  );
}

function CreatedLink({ created }: { created: InvitationCreated }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const link = inviteLink(window.location.origin, created.token);
  return (
    <Alert tone="success" title={t("companies.invitations.linkTitle", { email: created.invitation.email })}>
      <div className="flex flex-col gap-3">
        <p>{t("companies.invitations.linkBody")}</p>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <Input className="sm:flex-1" label={t("companies.invitations.linkLabel")} value={link} readOnly onFocus={(e) => e.target.select()} data-testid="invite-link" />
          <Button
            variant="outline"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(link);
                setCopied(true);
              } catch {
                // No clipboard permission: the field is selected on focus for copying by hand.
              }
            }}
          >
            {copied ? <CheckIcon size={16} /> : <LinkIcon size={16} />}
            {copied ? t("companies.invitations.copied") : t("companies.invitations.copy")}
          </Button>
        </div>
      </div>
    </Alert>
  );
}

function PendingInvitations({ companyId }: { companyId: string }) {
  const { t, locale } = useI18n();
  const client = useApiClient();
  const queryClient = useQueryClient();
  const list = useQuery({ queryKey: queryKeys.invitations(companyId), queryFn: () => client.listInvitations(companyId), retry: false });
  const [revoking, setRevoking] = useState<Invitation | null>(null);
  const revoke = useMutation({
    mutationFn: (id: string) => client.revokeInvitation(companyId, id),
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.invitations(companyId) }),
  });

  return (
    <Card>
      <CardHeader title={t("companies.invitations.pendingTitle")} />
      <CardContent className="flex flex-col gap-3">
        {revoke.isError && <Alert tone="error">{errorMessage(t, revoke.error)}</Alert>}
        {list.isPending ? (
          <Skeleton className="h-24 w-full" />
        ) : list.isError ? (
          <LoadError message={errorMessage(t, list.error)} onRetry={() => void list.refetch()} />
        ) : list.data.length === 0 ? (
          <EmptyState icon={<MailIcon size={20} />} title={t("companies.invitations.empty")} />
        ) : (
          <ul className="flex flex-col divide-y divide-border" data-testid="invitation-list">
            {list.data.map((invitation) => (
              <li key={invitation.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 flex-col">
                  <span className="type-label break-all text-foreground">{invitation.email}</span>
                  <span className="flex flex-wrap items-center gap-x-3 type-caption text-muted-foreground">
                    <span>{t(`companies.roles.${invitation.role}`)}</span>
                    <span className="inline-flex items-center gap-1">
                      <ClockIcon size={12} />
                      {t("companies.invitations.expires", { date: formatDate(locale, new Date(invitation.expiresAt)) })}
                    </span>
                  </span>
                </div>
                <Button size="sm" variant="outline" className="self-start sm:self-center" onClick={() => setRevoking(invitation)}>
                  {t("companies.invitations.revoke")}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
      {revoking && (
        <AlertDialog
          open
          onOpenChange={(open) => !open && setRevoking(null)}
          title={t("companies.invitations.revokeTitle", { email: revoking.email })}
          description={t("companies.invitations.revokeBody")}
          confirmLabel={t("companies.invitations.revoke")}
          destructive
          onConfirm={() => {
            revoke.mutate(revoking.id);
            setRevoking(null);
          }}
        />
      )}
    </Card>
  );
}
