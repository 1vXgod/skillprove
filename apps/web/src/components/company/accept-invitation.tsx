"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { rememberCompany } from "../../lib/company";
import { useI18n } from "../../lib/i18n";
import { errorMessage, queryKeys, useApiClient } from "../../lib/use-api";
import { MailIcon } from "../icons";
import { Alert, Button, buttonClasses, Card, CardContent, IconTile } from "../ui";

/**
 * The invite link's page. The token only identifies the invitation: the API accepts it only for the
 * signed-in user with the invited, verified email. Nothing is accepted until the button is pressed.
 */
export function AcceptInvitation({ token }: { token: string }) {
  const { t } = useI18n();
  const client = useApiClient();
  const queryClient = useQueryClient();
  const accept = useMutation({
    mutationFn: () => client.acceptInvitationToken(token),
    onSuccess: async ({ companyId }) => {
      rememberCompany(companyId);
      await Promise.all([queryClient.invalidateQueries({ queryKey: queryKeys.me }), queryClient.invalidateQueries({ queryKey: queryKeys.myCompanies })]);
    },
  });

  return (
    <Card className="mx-auto w-full max-w-lg">
      <CardContent className="flex flex-col items-start gap-4" data-testid="accept-invitation">
        <IconTile icon={<MailIcon size={20} />} />
        <div className="flex flex-col gap-1">
          <h1 className="type-h2 text-foreground">{t("companies.invite.title")}</h1>
          <p className="type-body text-muted-foreground">{t("companies.invite.body")}</p>
        </div>
        {accept.isSuccess ? (
          <>
            <Alert tone="success">{t("companies.invite.accepted", { role: t(`companies.roles.${accept.data.role}`) })}</Alert>
            <Link href="/company" className={buttonClasses({ variant: "glow" })}>
              {t("companies.invite.openSettings")}
            </Link>
          </>
        ) : (
          <>
            {accept.isError && <Alert tone="error">{errorMessage(t, accept.error)}</Alert>}
            <Button variant="glow" loading={accept.isPending} onClick={() => accept.mutate()}>
              {t("companies.invite.accept")}
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}
