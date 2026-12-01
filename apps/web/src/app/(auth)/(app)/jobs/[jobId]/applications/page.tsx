import { createTranslator } from "@skillprove/shared/i18n";
import { ApplicantList } from "../../../../../../components/applicants/applicant-list";
import { PageHeader } from "../../../../../../components/shell/page-header";
import { getRequestPreferences } from "../../../../../../lib/preferences-server";

export default async function JobApplicantsPage({ params }: { params: Promise<{ jobId: string }> }) {
  const { jobId } = await params;
  const t = createTranslator((await getRequestPreferences()).locale);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("applicants.title")} />
      <ApplicantList jobId={jobId} />
    </div>
  );
}
