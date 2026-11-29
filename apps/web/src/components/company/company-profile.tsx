"use client";

import { PROFILE_COUNTRY_CODES } from "@skillprove/shared";
import { companyUpdateSchema, type Company } from "@skillprove/validation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { useCompany } from "../../lib/company";
import { useI18n } from "../../lib/i18n";
import { errorMessage, queryKeys, useApiClient } from "../../lib/use-api";
import { LoadError } from "../assessments/assessment-list";
import { Alert, Button, Card, CardContent, CardHeader, Input, Select, Skeleton, Textarea } from "../ui";
import { hasFieldErrors, orNull, useSchemaForm } from "./shared";

/** The company profile. Owners and admins edit it; everyone else reads it. */
export function CompanyProfile() {
  const { t } = useI18n();
  const client = useApiClient();
  const { companyId, canManage } = useCompany();
  const company = useQuery({ queryKey: queryKeys.company(companyId ?? ""), queryFn: () => client.getCompany(companyId as string), enabled: companyId !== null, retry: false });
  const [savedVersion, setSavedVersion] = useState<string | null>(null);

  if (company.isPending) return <Skeleton className="h-96 w-full" />;
  if (company.isError) return <LoadError message={errorMessage(t, company.error)} onRetry={() => void company.refetch()} />;
  // Keyed by version, so a save elsewhere resets the form to the stored values.
  return <ProfileForm key={company.data.updatedAt} company={company.data} editable={canManage} justSaved={savedVersion === company.data.updatedAt} onSaved={setSavedVersion} />;
}

const valuesOf = (c: Company) => ({
  name: c.name,
  slug: c.slug,
  description: c.description ?? "",
  websiteUrl: c.websiteUrl ?? "",
  countryCode: c.countryCode,
  legalName: c.legalName ?? "",
  registrationNumber: c.registrationNumber ?? "",
});

function ProfileForm({ company, editable, justSaved, onSaved }: { company: Company; editable: boolean; justSaved: boolean; onSaved: (version: string) => void }) {
  const { t } = useI18n();
  const client = useApiClient();
  const queryClient = useQueryClient();
  const form = useSchemaForm(valuesOf(company));
  const save = useMutation({
    mutationFn: (input: Parameters<typeof client.updateCompany>[1]) => client.updateCompany(company.id, input),
    onSuccess: async (updated) => {
      onSaved(updated.updatedAt);
      queryClient.setQueryData(queryKeys.company(company.id), updated);
      await queryClient.invalidateQueries({ queryKey: queryKeys.myCompanies });
    },
  });

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const v = form.values;
    const input = form.parse(companyUpdateSchema, {
      ...v,
      description: orNull(v.description),
      websiteUrl: orNull(v.websiteUrl),
      legalName: orNull(v.legalName),
      registrationNumber: orNull(v.registrationNumber),
      expectedUpdatedAt: company.updatedAt,
    });
    if (input) save.mutate(input);
  }

  const field = (key: keyof ReturnType<typeof valuesOf>) => ({ ...form.text(key, save.error), disabled: !editable });
  return (
    <Card>
      <CardHeader title={t("companies.profile.title")} />
      <CardContent>
        <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4" data-testid="company-profile-form">
          {!editable && <Alert tone="info">{t("companies.profile.readOnly")}</Alert>}
          {save.isError && !hasFieldErrors(save.error) && <Alert tone="error">{errorMessage(t, save.error)}</Alert>}
          {justSaved && !save.isPending && <Alert tone="success">{t("companies.profile.saved")}</Alert>}
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label={t("companies.fields.name")} required {...field("name")} />
            <Input label={t("companies.fields.slug")} helperText={t("companies.profile.slugHint")} required {...field("slug")} />
            <Textarea className="sm:col-span-2" label={t("companies.fields.description")} labelHint={t("common.optional")} {...field("description")} />
            <Input label={t("companies.fields.websiteUrl")} type="url" placeholder="https://" labelHint={t("common.optional")} {...field("websiteUrl")} />
            <Select
              label={t("companies.fields.countryCode")}
              value={form.values.countryCode}
              disabled={!editable}
              onChange={(e) => form.set("countryCode", e.target.value)}
              options={PROFILE_COUNTRY_CODES.map((code) => ({ value: code, label: t(`profile.countries.${code}`) }))}
            />
            <Input label={t("companies.fields.legalName")} labelHint={t("common.optional")} {...field("legalName")} />
            <Input label={t("companies.fields.registrationNumber")} inputMode="numeric" labelHint={t("common.optional")} {...field("registrationNumber")} />
          </div>
          {editable && (
            <div>
              <Button type="submit" loading={save.isPending}>
                {t("companies.profile.save")}
              </Button>
            </div>
          )}
        </form>
      </CardContent>
    </Card>
  );
}
