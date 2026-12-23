import { SignUp } from "@clerk/nextjs";
import { createTranslator } from "@skillprove/shared/i18n";
import { PrivacyLink } from "../../../../components/legal/privacy-link";
import { getRequestPreferences } from "../../../../lib/preferences-server";

export default async function SignUpPage() {
  const t = createTranslator((await getRequestPreferences()).locale);
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-6 px-4 py-12">
      <SignUp />
      <PrivacyLink label={t("legal.privacy.title")} />
    </main>
  );
}
