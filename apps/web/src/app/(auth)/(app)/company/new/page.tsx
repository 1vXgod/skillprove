import { createTranslator } from "@skillprove/shared/i18n";
import { MyInvitations } from "../../../../../components/company/my-invitations";
import { CreateCompanyForm } from "../../../../../components/company/create-company";
import { PageHeader } from "../../../../../components/shell/page-header";
import { getRequestPreferences } from "../../../../../lib/preferences-server";

export default async function NewCompanyPage() {
  const t = createTranslator((await getRequestPreferences()).locale);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("companies.create.title")} description={t("companies.create.description")} />
      <MyInvitations />
      <CreateCompanyForm />
    </div>
  );
}
