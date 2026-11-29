import { createTranslator } from "@skillprove/shared/i18n";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { JobEditor, NewJob } from "../../../components/jobs/job-editor";
import { JobList } from "../../../components/jobs/job-list";
import { AppShell } from "../../../components/shell/app-shell";
import { PageHeader } from "../../../components/shell/page-header";
import { buttonClasses } from "../../../components/ui";
import { isDesignSystemEnabled } from "../../../lib/design-system";
import { getRequestPreferences } from "../../../lib/preferences-server";
import { PlaceholderTokenProvider } from "../../../lib/token-context";

export const metadata: Metadata = { title: "Job screens · SkillProve", robots: { index: false, follow: false } };

/** The job the browser tests serve at ?screen=edit. */
const HARNESS_JOB = "30000000-0000-4000-8000-000000000001";

/**
 * Internal harness, gated like /design-system: the real job screens with a placeholder token.
 * Against the real API every request is rejected; browser tests intercept the API.
 */
export default async function JobScreensPage({ searchParams }: { searchParams: Promise<{ screen?: string }> }) {
  if (!isDesignSystemEnabled()) notFound();
  const t = createTranslator((await getRequestPreferences()).locale);
  const { screen = "list" } = await searchParams;
  return (
    <PlaceholderTokenProvider>
      <AppShell
        isCompanyMember
        showDesignSystem
        account={
          <Link href="/sign-in" className={buttonClasses({ variant: "outline", size: "sm" })}>
            {t("auth.signIn")}
          </Link>
        }
      >
        <div className="flex flex-col gap-6">
          <PageHeader title={t("jobs.title")} description={screen === "list" ? t("jobs.description") : undefined} />
          {screen === "new" ? <NewJob /> : screen === "edit" ? <JobEditor jobId={HARNESS_JOB} /> : <JobList />}
        </div>
      </AppShell>
    </PlaceholderTokenProvider>
  );
}
