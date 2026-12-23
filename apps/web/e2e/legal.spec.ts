import { expect, test, type Page } from "@playwright/test";
import { SUPPORT_EMAIL } from "@skillprove/shared";
import { createTranslator, type Locale, type MessageKey } from "@skillprove/shared/i18n";

// Google Play needs both pages at public URLs, so they must open for a visitor who is not signed in.
const PAGES: { path: string; title: MessageKey; heading: MessageKey }[] = [
  { path: "/privacy", title: "legal.privacy.title", heading: "legal.privacy.services.title" },
  { path: "/delete-account", title: "legal.deleteAccount.title", heading: "legal.deleteAccount.how.title" },
];

async function setLocaleCookie(page: Page, locale: Locale) {
  await page.context().addCookies([{ name: "sp-locale", value: locale, url: "http://localhost:3100" }]);
}

for (const { path, title, heading } of PAGES) {
  test.describe(`${path} page`, () => {
    for (const locale of ["sq", "en"] as const) {
      test(`opens signed out in ${locale === "sq" ? "Albanian, the default" : "English"}`, async ({ page }) => {
        const t = createTranslator(locale);
        if (locale === "en") await setLocaleCookie(page, locale);
        const apiCalls: string[] = [];
        page.on("request", (request) => {
          if (request.url().startsWith("http://localhost:4100")) apiCalls.push(request.url());
        });

        const response = await page.goto(path);
        expect(response?.status()).toBe(200);
        // Not sent to sign-in: the page itself is shown.
        expect(new URL(page.url()).pathname).toBe(path);
        await expect(page.locator("html")).toHaveAttribute("lang", locale);
        await expect(page.getByRole("heading", { level: 1, name: t(title) })).toBeVisible();
        await expect(page.getByRole("heading", { level: 2, name: t(heading) })).toBeVisible();
        await expect(page.getByRole("link", { name: SUPPORT_EMAIL }).first()).toHaveAttribute("href", `mailto:${SUPPORT_EMAIL}`);
        await page.waitForLoadState("networkidle");
        expect(apiCalls).toEqual([]);
      });
    }

    test("fits a 360 px phone in Albanian, the longer language", async ({ page }) => {
      await page.setViewportSize({ width: 360, height: 800 });
      await page.goto(path);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    });
  });
}

test("the privacy page lists only the services the beta uses and links to the deletion page", async ({ page }) => {
  const t = createTranslator("en");
  await setLocaleCookie(page, "en");
  await page.goto("/privacy");
  const services = page.locator("#services");
  for (const name of ["Clerk", "Neon", "Vercel", "Google"]) await expect(services.getByText(name).first()).toBeVisible();
  // AI generation is switched off in production, so the AI provider is not named.
  await expect(page.getByText("Gemini")).toHaveCount(0);
  await page.getByRole("link", { name: t("legal.privacy.choices.deleteAccountLink") }).click();
  await expect(page).toHaveURL(/\/delete-account$/);
  await expect(page.getByRole("heading", { level: 1, name: t("legal.deleteAccount.title") })).toBeVisible();
  await page.getByRole("link", { name: t("legal.deleteAccount.privacyLink") }).click();
  await expect(page).toHaveURL(/\/privacy$/);
});

test.describe("privacy policy link", () => {
  for (const locale of ["sq", "en"] as const) {
    test(`leads from the landing page footer to /privacy in ${locale === "sq" ? "Albanian" : "English"}`, async ({ page }) => {
      const t = createTranslator(locale);
      if (locale === "en") await setLocaleCookie(page, locale);
      await page.goto("/");
      await page.locator("footer").getByRole("link", { name: t("legal.privacy.title") }).click();
      await expect(page).toHaveURL(/\/privacy$/);
      await expect(page.getByRole("heading", { level: 1, name: t("legal.privacy.title") })).toBeVisible();
    });
  }

  // With Clerk keys this is Clerk's form; without them (as in CI) the "not configured" notice. Both carry the link.
  for (const path of ["/sign-in", "/sign-up"]) {
    test(`is on ${path} in both languages`, async ({ page }) => {
      for (const locale of ["sq", "en"] as const) {
        await setLocaleCookie(page, locale);
        await page.goto(path);
        await expect(page.getByRole("link", { name: createTranslator(locale)("legal.privacy.title") })).toHaveAttribute("href", "/privacy");
      }
    });
  }

  test("is in Account settings in both languages", async ({ page }) => {
    for (const locale of ["sq", "en"] as const) {
      await setLocaleCookie(page, locale);
      await page.goto("/design-system/candidate?screen=account");
      await expect(page.getByRole("link", { name: createTranslator(locale)("legal.privacy.title") })).toHaveAttribute("href", "/privacy");
    }
  });
});
