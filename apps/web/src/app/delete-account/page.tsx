import { LEGAL_PAGES_UPDATED, SUPPORT_EMAIL } from "@skillprove/shared";
import { createTranslator, formatDate } from "@skillprove/shared/i18n";
import type { Metadata } from "next";
import { LegalPage, type LegalSection } from "../../components/legal/legal-page";
import { getRequestPreferences } from "../../lib/preferences-server";

/*
 * How to delete a SkillProve account (Google Play needs a public URL for this). Public on
 * purpose, and not under /account, which the proxy protects. During the beta deletion is by
 * email; describe Clerk's account portal only once its self-service deletion is switched on and
 * checked (docs/hosting.md, "Account-deletion check"). What is deleted and kept follows
 * docs/database.md, "Account deletion".
 */
export async function generateMetadata(): Promise<Metadata> {
  const t = createTranslator((await getRequestPreferences()).locale);
  return { title: `${t("legal.deleteAccount.title")} · SkillProve` };
}

export default async function DeleteAccountPage() {
  const { locale } = await getRequestPreferences();
  const t = createTranslator(locale);
  const d = "legal.deleteAccount" as const;
  const sections: LegalSection[] = [
    {
      id: "how",
      title: t(`${d}.how.title`),
      blocks: [
        { kind: "text", text: t(`${d}.how.body`) },
        { kind: "email", address: SUPPORT_EMAIL },
        { kind: "text", text: t(`${d}.how.confirm`) },
      ],
    },
    {
      id: "deleted",
      title: t(`${d}.deleted.title`),
      blocks: [{ kind: "list", items: [t(`${d}.deleted.profile`), t(`${d}.deleted.activity`), t(`${d}.deleted.answers`), t(`${d}.deleted.account`), t(`${d}.deleted.company`)] }],
    },
    { id: "kept", title: t(`${d}.kept.title`), blocks: [{ kind: "list", items: [t("legal.kept.scores"), t("legal.kept.teamInvitation"), t("legal.kept.companyContent"), t("legal.kept.backups")] }] },
    { id: "profile-only", title: t(`${d}.profileOnly.title`), blocks: [{ kind: "text", text: t(`${d}.profileOnly.body`, { action: t("profile.deleteProfile") }) }] },
  ];
  return (
    <LegalPage
      title={t(`${d}.title`)}
      intro={t(`${d}.intro`)}
      updated={t("legal.lastUpdated", { date: formatDate(locale, new Date(`${LEGAL_PAGES_UPDATED}T12:00:00Z`)) })}
      sections={sections}
      related={{ href: "/privacy", label: t(`${d}.privacyLink`) }}
      footer={t("landing.footer", { year: new Date().getFullYear() })}
    />
  );
}
