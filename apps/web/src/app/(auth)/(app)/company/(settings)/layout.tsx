import { createTranslator } from "@skillprove/shared/i18n";
import type { ReactNode } from "react";
import { CompanyFrame } from "../../../../../components/company/company-frame";
import { PageHeader } from "../../../../../components/shell/page-header";
import { getRequestPreferences } from "../../../../../lib/preferences-server";

/** Profile, Members, Invitations and Verification share the company header and these tabs. */
export default async function CompanySettingsLayout({ children }: { children: ReactNode }) {
  const t = createTranslator((await getRequestPreferences()).locale);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("companies.settingsTitle")} description={t("companies.settingsDescription")} />
      <CompanyFrame>{children}</CompanyFrame>
    </div>
  );
}
