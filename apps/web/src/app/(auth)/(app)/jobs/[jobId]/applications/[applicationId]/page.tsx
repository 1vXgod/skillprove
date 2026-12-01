import { createTranslator } from "@skillprove/shared/i18n";
import { ApplicantDetail } from "../../../../../../../components/applicants/applicant-detail";
import { PageHeader } from "../../../../../../../components/shell/page-header";
import { getRequestPreferences } from "../../../../../../../lib/preferences-server";

export default async function JobApplicationPage({ params }: { params: Promise<{ jobId: string; applicationId: string }> }) {
  const { jobId, applicationId } = await params;
  const t = createTranslator((await getRequestPreferences()).locale);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("applicants.title")} />
      <ApplicantDetail jobId={jobId} applicationId={applicationId} />
    </div>
  );
}
