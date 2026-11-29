"use client";

import { formatDate } from "@skillprove/shared/i18n";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { rememberCompany } from "../../lib/company";
import { useI18n } from "../../lib/i18n";
import { errorMessage, queryKeys, useApiClient } from "../../lib/use-api";
import { MailIcon } from "../icons";
import { Alert, Button, Card, CardContent, CardHeader, IconTile } from "../ui";

/**
 * Pending invitations addressed to the signed-in user's verified email, accepted from here without
 * the link. Hidden when there are none or they cannot be loaded (the invite link still works).
 */
export function MyInvitations() {
  const { t, locale } = useI18n();
  const client = useApiClient();
  const queryClient = useQueryClient();
  const list = useQuery({ queryKey: queryKeys.myInvitations, queryFn: client.listMyInvitations, retry: false });
  const accept = useMutation({
    mutationFn: (invitationId: string) => client.acceptMyInvitation(invitationId),
    onSuccess: async ({ companyId }) => {
      rememberCompany(companyId);
      await Promise.all([queryKeys.me, queryKeys.myCompanies, queryKeys.myInvitations].map((queryKey) => queryClient.invalidateQueries({ queryKey })));
    },
  });

  if (!list.data || list.data.length === 0) return null;
  return (
    <Card data-testid="my-invitations">
      <CardHeader title={t("companies.myInvitations.title")} description={t("companies.myInvitations.description")} />
      <CardContent className="flex flex-col gap-3">
        {accept.isError && <Alert tone="error">{errorMessage(t, accept.error)}</Alert>}
        <ul className="flex flex-col divide-y divide-border">
          {list.data.map((invitation) => (
            <li key={invitation.id} className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 items-center gap-3">
                <IconTile icon={<MailIcon size={18} />} size="sm" />
                <div className="flex min-w-0 flex-col">
                  <span className="type-label break-words text-foreground">{invitation.companyName}</span>
                  <span className="type-caption text-muted-foreground">
                    {t(`companies.roles.${invitation.role}`)} · {t("companies.invitations.expires", { date: formatDate(locale, new Date(invitation.expiresAt)) })}
                  </span>
                </div>
              </div>
              <Button size="sm" className="self-start sm:self-center" loading={accept.isPending && accept.variables === invitation.id} disabled={accept.isPending} onClick={() => accept.mutate(invitation.id)}>
                {t("companies.myInvitations.accept")}
              </Button>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
