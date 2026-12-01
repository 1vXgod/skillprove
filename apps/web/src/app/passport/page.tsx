import { createTranslator } from "@skillprove/shared/i18n";
import type { Metadata } from "next";
import { SharedPassport } from "../../components/passport/shared-passport";
import { getRequestPreferences } from "../../lib/preferences-server";

/**
 * A shared Skill Passport: public on purpose (not in the proxy's protected list). Never indexed,
 * and no referrer is sent from it, so the token in the URL fragment cannot leak to other sites.
 * The same headers are also set in next.config.ts.
 */
export async function generateMetadata(): Promise<Metadata> {
  const t = createTranslator((await getRequestPreferences()).locale);
  return { title: t("sharedPassport.pageTitle"), robots: { index: false, follow: false }, referrer: "no-referrer" };
}

export default function SharedPassportPage() {
  return <SharedPassport />;
}
