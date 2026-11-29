import { createTranslator } from "@skillprove/shared/i18n";
import { NewJob } from "../../../../../components/jobs/job-editor";
import { PageHeader } from "../../../../../components/shell/page-header";
import { getRequestPreferences } from "../../../../../lib/preferences-server";

export default async function NewJobPage() {
  const t = createTranslator((await getRequestPreferences()).locale);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("jobs.title")} />
      <NewJob />
    </div>
  );
}
