"use client";

import { companyErrorMessageKey } from "@skillprove/api-client";
import { PROFILE_COUNTRY_CODES } from "@skillprove/shared";
import { companyCreateSchema } from "@skillprove/validation";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import type { FormEvent } from "react";
import { rememberCompany } from "../../lib/company";
import { useI18n } from "../../lib/i18n";
import { queryKeys, useApiClient } from "../../lib/use-api";
import { Alert, Button, Card, CardContent, Input, Select, Textarea } from "../ui";
import { hasFieldErrors, orNull, useSchemaForm } from "./shared";

/**
 * Creating a company; the creator becomes its OWNER. The API requires a verified email and allows
 * a few companies a day, and says which with its own message.
 */
export function CreateCompanyForm() {
  const { t } = useI18n();
  const client = useApiClient();
  const queryClient = useQueryClient();
  const router = useRouter();
  const form = useSchemaForm({ name: "", description: "", websiteUrl: "", countryCode: "XK" });

  const create = useMutation({
    mutationFn: client.createCompany,
    onSuccess: async (company) => {
      rememberCompany(company.id);
      await Promise.all([queryClient.invalidateQueries({ queryKey: queryKeys.me }), queryClient.invalidateQueries({ queryKey: queryKeys.myCompanies })]);
      router.push("/company");
    },
  });

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const { values } = form;
    const input = form.parse(companyCreateSchema, { ...values, description: orNull(values.description), websiteUrl: orNull(values.websiteUrl) });
    if (input) create.mutate(input);
  }

  return (
    <Card className="max-w-2xl">
      <CardContent>
        <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4" data-testid="create-company-form">
          {create.isError && !hasFieldErrors(create.error) && <Alert tone="error">{t(companyErrorMessageKey(create.error))}</Alert>}
          <Input label={t("companies.fields.name")} autoComplete="organization" required {...form.text("name", create.error)} />
          <Textarea label={t("companies.fields.description")} labelHint={t("common.optional")} {...form.text("description", create.error)} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label={t("companies.fields.websiteUrl")} type="url" placeholder="https://" labelHint={t("common.optional")} {...form.text("websiteUrl", create.error)} />
            <Select
              label={t("companies.fields.countryCode")}
              value={form.values.countryCode}
              onChange={(e) => form.set("countryCode", e.target.value)}
              options={PROFILE_COUNTRY_CODES.map((code) => ({ value: code, label: t(`profile.countries.${code}`) }))}
            />
          </div>
          <p className="type-body-small text-muted-foreground">{t("companies.create.emailNote")}</p>
          <div>
            <Button type="submit" variant="glow" loading={create.isPending}>
              {t("companies.create.submit")}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
