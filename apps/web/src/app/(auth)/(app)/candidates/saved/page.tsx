import { createTranslator } from "@skillprove/shared/i18n";
import { Suspense } from "react";
import { SavedCandidates } from "../../../../../components/candidates/saved";
import { PageHeader } from "../../../../../components/shell/page-header";
import { getRequestPreferences } from "../../../../../lib/preferences-server";

export default async function SavedCandidatesPage() {
  const t = createTranslator((await getRequestPreferences()).locale);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("discovery.title")} description={t("discovery.description")} />
      {/* The screen reads the address (filters, the chosen job), so it renders in the browser. */}
      <Suspense>
        <SavedCandidates />
      </Suspense>
    </div>
  );
}
