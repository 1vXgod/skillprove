"use client";

import { formatDate } from "@skillprove/shared/i18n";
import { verificationRequestSchema, type VerificationStatus } from "@skillprove/validation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { FormEvent } from "react";
import { useCompany } from "../../lib/company";
import { useI18n } from "../../lib/i18n";
import { errorMessage, queryKeys, useApiClient } from "../../lib/use-api";
import { LoadError } from "../assessments/assessment-list";
import { Alert, Button, Card, CardContent, CardHeader, Input, Skeleton } from "../ui";
import { hasFieldErrors, useSchemaForm, VerificationBadge } from "./shared";

/**
 * The verification status for every member, and the request form for owners while the company
 * is not verified or pending. The SkillProve team decides by hand (docs/companies.md).
 */
export function CompanyVerification() {
  const { t } = useI18n();
  const client = useApiClient();
  const { companyId, isOwner } = useCompany();
  const id = companyId ?? "";
  const status = useQuery({ queryKey: queryKeys.verification(id), queryFn: () => client.getVerification(id), enabled: companyId !== null, retry: false });

  if (status.isPending) return <Skeleton className="h-64 w-full" />;
  if (status.isError) return <LoadError message={errorMessage(t, status.error)} onRetry={() => void status.refetch()} />;

  const canRequest = status.data.status === "UNVERIFIED" || status.data.status === "REJECTED";
  return (
    <div className="flex flex-col gap-6">
      <StatusCard status={status.data} />
      {canRequest && (isOwner ? <RequestForm companyId={id} /> : <Alert tone="info">{t("companies.verification.ownersOnly")}</Alert>)}
    </div>
  );
}

function StatusCard({ status }: { status: VerificationStatus }) {
  const { t, locale } = useI18n();
  const date = (iso: string) => formatDate(locale, new Date(iso));
  const body = {
    UNVERIFIED: t("companies.verification.unverifiedBody"),
    PENDING: t("companies.verification.pendingBody"),
    VERIFIED: t("companies.verification.verifiedBody", { date: status.verifiedAt ? date(status.verifiedAt) : "" }),
    REJECTED: t("companies.verification.rejectedBody"),
  }[status.status];
  return (
    <Card>
      <CardHeader title={t("companies.verification.title")} description={t("companies.verification.description")} action={<VerificationBadge status={status.status} />} />
      <CardContent className="flex flex-col gap-3" data-testid="verification-status">
        <p className="type-body text-foreground">{body}</p>
        {status.latest && <p className="type-caption text-muted-foreground">{t("companies.verification.sentOn", { date: date(status.latest.createdAt) })}</p>}
        {status.status === "REJECTED" && status.latest?.reviewNote && (
          <Alert tone="warning" title={t("companies.verification.note")}>
            {status.latest.reviewNote}
          </Alert>
        )}
      </CardContent>
    </Card>
  );
}

function RequestForm({ companyId }: { companyId: string }) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const company = useQuery({ queryKey: queryKeys.company(companyId), queryFn: () => client.getCompany(companyId), retry: false });
  if (company.isPending) return <Skeleton className="h-64 w-full" />;
  // Prefilled from the profile where it already has the details.
  const initial = {
    legalName: company.data?.legalName ?? "",
    registrationNumber: company.data?.registrationNumber ?? "",
    websiteUrl: company.data?.websiteUrl ?? "",
    contactEmail: "",
  };
  return <RequestFields companyId={companyId} initial={initial} onSent={() => Promise.all([queryClient.invalidateQueries({ queryKey: queryKeys.verification(companyId) }), queryClient.invalidateQueries({ queryKey: queryKeys.myCompanies }), queryClient.invalidateQueries({ queryKey: queryKeys.company(companyId) })])} />;
}

function RequestFields({ companyId, initial, onSent }: { companyId: string; initial: Record<"legalName" | "registrationNumber" | "websiteUrl" | "contactEmail", string>; onSent: () => Promise<unknown> }) {
  const { t } = useI18n();
  const client = useApiClient();
  const form = useSchemaForm(initial);
  const send = useMutation({ mutationFn: (input: Parameters<typeof client.requestVerification>[1]) => client.requestVerification(companyId, input), onSuccess: onSent });

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const input = form.parse(verificationRequestSchema, form.values);
    if (input) send.mutate(input);
  }

  return (
    <Card>
      <CardHeader title={t("companies.verification.formTitle")} />
      <CardContent>
        <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4" data-testid="verification-form">
          {send.isError && !hasFieldErrors(send.error) && <Alert tone="error">{errorMessage(t, send.error)}</Alert>}
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label={t("companies.fields.legalName")} required {...form.text("legalName", send.error)} />
            <Input label={t("companies.fields.registrationNumber")} helperText={t("companies.verification.nuiHint")} inputMode="numeric" required {...form.text("registrationNumber", send.error)} />
            <Input label={t("companies.fields.websiteUrl")} type="url" placeholder="https://" required {...form.text("websiteUrl", send.error)} />
            <Input label={t("companies.fields.contactEmail")} helperText={t("companies.verification.emailHint")} type="email" autoComplete="off" required {...form.text("contactEmail", send.error)} />
          </div>
          <div>
            <Button type="submit" variant="glow" loading={send.isPending}>
              {t("companies.verification.submit")}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
