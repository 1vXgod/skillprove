import { createTranslator } from "@skillprove/shared/i18n";
import { JobList } from "../../../../components/jobs/job-list";
import { PageHeader } from "../../../../components/shell/page-header";
import { getRequestPreferences } from "../../../../lib/preferences-server";

export default async function JobsPage() {
  const t = createTranslator((await getRequestPreferences()).locale);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("jobs.title")} description={t("jobs.description")} />
      <JobList />
    </div>
  );
}
