import { createTranslator } from "@skillprove/shared/i18n";
import { JobTabs } from "../../../../../components/applicants/shared";
import { JobEditor } from "../../../../../components/jobs/job-editor";
import { PageHeader } from "../../../../../components/shell/page-header";
import { getRequestPreferences } from "../../../../../lib/preferences-server";

export default async function JobPage({ params }: { params: Promise<{ jobId: string }> }) {
  const { jobId } = await params;
  const t = createTranslator((await getRequestPreferences()).locale);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("jobs.title")} />
      <JobTabs jobId={jobId} current="job" />
      <JobEditor jobId={jobId} />
    </div>
  );
}
