import { createTranslator } from "@skillprove/shared/i18n";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AcceptInvitation } from "../../../components/company/accept-invitation";
import { CompanyFrame } from "../../../components/company/company-frame";
import { CompanyInvitations } from "../../../components/company/company-invitations";
import { CompanyMembers } from "../../../components/company/company-members";
import { CompanyProfile } from "../../../components/company/company-profile";
import { CompanyVerification } from "../../../components/company/company-verification";
import { MyInvitations } from "../../../components/company/my-invitations";
import { CreateCompanyForm } from "../../../components/company/create-company";
import { AppShell } from "../../../components/shell/app-shell";
import { PageHeader } from "../../../components/shell/page-header";
import { buttonClasses } from "../../../components/ui";
import { isDesignSystemEnabled } from "../../../lib/design-system";
import { getRequestPreferences } from "../../../lib/preferences-server";
import { PlaceholderTokenProvider } from "../../../lib/token-context";

export const metadata: Metadata = { title: "Company screens · SkillProve", robots: { index: false, follow: false } };

const TABS = { profile: CompanyProfile, members: CompanyMembers, invitations: CompanyInvitations, verification: CompanyVerification } as const;

/**
 * Internal harness, gated like /design-system: the real company screens with a placeholder token.
 * Against the real API every request is rejected; browser tests intercept the API.
 */
export default async function CompanyScreensPage({ searchParams }: { searchParams: Promise<{ screen?: string }> }) {
  if (!isDesignSystemEnabled()) notFound();
  const t = createTranslator((await getRequestPreferences()).locale);
  const { screen = "profile" } = await searchParams;
  const tab = screen in TABS ? (screen as keyof typeof TABS) : null;
  const Tab = tab ? TABS[tab] : null;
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
        {screen === "new" ? (
          <div className="flex flex-col gap-6">
            <PageHeader title={t("companies.create.title")} description={t("companies.create.description")} />
            <MyInvitations />
            <CreateCompanyForm />
          </div>
        ) : screen === "invite" ? (
          <AcceptInvitation token="harness-token-0000000000000000" />
        ) : tab && Tab ? (
          <div className="flex flex-col gap-6">
            <PageHeader title={t("companies.settingsTitle")} description={t("companies.settingsDescription")} />
            <CompanyFrame tab={tab}>
              <Tab />
            </CompanyFrame>
          </div>
        ) : null}
      </AppShell>
    </PlaceholderTokenProvider>
  );
}
