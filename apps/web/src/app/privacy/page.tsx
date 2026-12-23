import { LEGAL_PAGES_UPDATED, SUPPORT_EMAIL } from "@skillprove/shared";
import { createTranslator, formatDate } from "@skillprove/shared/i18n";
import type { Metadata } from "next";
import { LegalPage, type LegalSection } from "../../components/legal/legal-page";
import { getRequestPreferences } from "../../lib/preferences-server";

/*
 * The public privacy policy (Google Play needs its URL). Public on purpose: not in the proxy's
 * protected list. It lists only what the beta really uses (Clerk, Neon, Vercel, and Google for
 * people who choose Google sign-in); Gemini is off in production and is not listed. Account
 * deletion is by email until Clerk's self-service deletion is switched on and checked.
 */
export async function generateMetadata(): Promise<Metadata> {
  const t = createTranslator((await getRequestPreferences()).locale);
  return { title: `${t("legal.privacy.title")} · SkillProve` };
}

export default async function PrivacyPage() {
  const { locale } = await getRequestPreferences();
  const t = createTranslator(locale);
  const p = "legal.privacy" as const;
  const sections: LegalSection[] = [
    {
      id: "who",
      title: t(`${p}.who.title`),
      blocks: [
        { kind: "text", text: t(`${p}.who.body`) },
        { kind: "text", text: t(`${p}.who.contact`) },
        { kind: "email", address: SUPPORT_EMAIL },
      ],
    },
    {
      id: "collect",
      title: t(`${p}.collect.title`),
      blocks: [
        { kind: "list", items: [t(`${p}.collect.account`), t(`${p}.collect.profile`), t(`${p}.collect.assessments`), t(`${p}.collect.activity`), t(`${p}.collect.settings`), t(`${p}.collect.company`), t(`${p}.collect.technical`)] },
        { kind: "text", text: t(`${p}.collect.none`) },
      ],
    },
    {
      id: "why",
      title: t(`${p}.why.title`),
      blocks: [
        { kind: "list", items: [t(`${p}.why.account`), t(`${p}.why.assessments`), t(`${p}.why.companies`), t(`${p}.why.security`)] },
        { kind: "text", text: t(`${p}.why.only`) },
      ],
    },
    {
      id: "sharing",
      title: t(`${p}.sharing.title`),
      blocks: [
        { kind: "list", items: [t(`${p}.sharing.companies`), t(`${p}.sharing.links`)] },
        { kind: "text", text: t(`${p}.sharing.services`) },
      ],
    },
    {
      id: "services",
      title: t(`${p}.services.title`),
      blocks: [
        { kind: "list", items: [t(`${p}.services.clerk`), t(`${p}.services.neon`), t(`${p}.services.vercel`), t(`${p}.services.google`)] },
        { kind: "text", text: t(`${p}.services.abroad`) },
        { kind: "text", text: t(`${p}.services.googlePlay`) },
      ],
    },
    {
      id: "retention",
      title: t(`${p}.retention.title`),
      blocks: [
        { kind: "text", text: t(`${p}.retention.account`) },
        { kind: "text", text: t(`${p}.retention.deletion`) },
        { kind: "list", items: [t("legal.kept.scores"), t("legal.kept.teamInvitation"), t("legal.kept.companyContent"), t("legal.kept.backups")] },
      ],
    },
    {
      id: "choices",
      title: t(`${p}.choices.title`),
      blocks: [
        { kind: "list", items: [t(`${p}.choices.profile`), t(`${p}.choices.links`), t(`${p}.choices.deleteProfile`), t(`${p}.choices.deleteAccount`)] },
        { kind: "email", address: SUPPORT_EMAIL },
        { kind: "link", href: "/delete-account", label: t(`${p}.choices.deleteAccountLink`) },
      ],
    },
    {
      id: "cookies",
      title: t(`${p}.cookies.title`),
      blocks: [
        { kind: "text", text: t(`${p}.cookies.body`) },
        { kind: "list", items: [t(`${p}.cookies.web`), t(`${p}.cookies.app`)] },
      ],
    },
    { id: "age", title: t(`${p}.age.title`), blocks: [{ kind: "text", text: t(`${p}.age.body`) }] },
    { id: "changes", title: t(`${p}.changes.title`), blocks: [{ kind: "text", text: t(`${p}.changes.body`) }] },
  ];
  return (
    <LegalPage
      title={t(`${p}.title`)}
      intro={t(`${p}.intro`)}
      updated={t("legal.lastUpdated", { date: formatDate(locale, new Date(`${LEGAL_PAGES_UPDATED}T12:00:00Z`)) })}
      sections={sections}
      footer={t("landing.footer", { year: new Date().getFullYear() })}
    />
  );
}
