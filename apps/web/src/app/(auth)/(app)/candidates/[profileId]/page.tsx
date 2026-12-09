import { createTranslator } from "@skillprove/shared/i18n";
import { Suspense } from "react";
import { CandidateDetail } from "../../../../../components/candidates/candidate-detail";
import { PageHeader } from "../../../../../components/shell/page-header";
import { getRequestPreferences } from "../../../../../lib/preferences-server";

export default async function CandidatePage({ params }: { params: Promise<{ profileId: string }> }) {
  const { profileId } = await params;
  const t = createTranslator((await getRequestPreferences()).locale);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("discovery.title")} description={t("discovery.description")} />
      {/* The screen reads the address (filters, the chosen job), so it renders in the browser. */}
      <Suspense>
        <CandidateDetail profileId={profileId} />
      </Suspense>
    </div>
  );
}
