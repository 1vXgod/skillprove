import { createTranslator } from "@skillprove/shared/i18n";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { CandidateDetail } from "../../../components/candidates/candidate-detail";
import { DiscoverCandidates } from "../../../components/candidates/discover";
import { CompanyInvitationDetail, CompanyInvitations } from "../../../components/candidates/invitations";
import { SavedCandidates } from "../../../components/candidates/saved";
import { AppShell } from "../../../components/shell/app-shell";
import { PageHeader } from "../../../components/shell/page-header";
import { buttonClasses } from "../../../components/ui";
import { isDesignSystemEnabled } from "../../../lib/design-system";
import { getRequestPreferences } from "../../../lib/preferences-server";
import { PlaceholderTokenProvider } from "../../../lib/token-context";

export const metadata: Metadata = { title: "Candidate screens · SkillProve", robots: { index: false, follow: false } };

/** The candidate the browser tests serve at ?screen=candidate, and the invitation at ?screen=invitation. */
const HARNESS_PROFILE = "60000000-0000-4000-8000-000000000001";
const HARNESS_INVITATION = "70000000-0000-4000-8000-000000000001";

/**
 * Internal harness, gated like /design-system: the real Candidates screens (Milestone 12) with a
 * placeholder token. Against the real API every request is rejected; browser tests intercept it.
 */
export default async function CandidateScreensPage({ searchParams }: { searchParams: Promise<{ screen?: string }> }) {
  if (!isDesignSystemEnabled()) notFound();
  const t = createTranslator((await getRequestPreferences()).locale);
  const { screen = "discover" } = await searchParams;
  return (
    <PlaceholderTokenProvider>
      <AppShell
        isCompanyMember
        canRecruit
        showDesignSystem
        account={
          <Link href="/sign-in" className={buttonClasses({ variant: "outline", size: "sm" })}>
            {t("auth.signIn")}
          </Link>
        }
      >
        <div className="flex flex-col gap-6">
          <PageHeader title={t("discovery.title")} description={t("discovery.description")} />
          <Suspense>
            {screen === "candidate" ? (
              <CandidateDetail profileId={HARNESS_PROFILE} />
            ) : screen === "saved" ? (
              <SavedCandidates />
            ) : screen === "invitations" ? (
              <CompanyInvitations />
            ) : screen === "invitation" ? (
              <CompanyInvitationDetail invitationId={HARNESS_INVITATION} />
            ) : (
              <DiscoverCandidates />
            )}
          </Suspense>
        </div>
      </AppShell>
    </PlaceholderTokenProvider>
  );
}
