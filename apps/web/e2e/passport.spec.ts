import { expect, test, type Page, type Route } from "@playwright/test";
import { createTranslator, formatDate } from "@skillprove/shared/i18n";

const t = createTranslator("sq");
const TOKEN = "Ab3dEfGh1jKlMnOpQrStUvWxYz0123456789_-abcde";
const okJson = (data: unknown, status = 200) => ({ status, json: { success: true, data } });
const failJson = (code: string, status: number) => ({ status, json: { success: false, error: { code, message: "x" } } });

const shared = {
  skills: [
    { name: "React", level: "EXPERT", medal: "gold", outdated: false, lastVerifiedMonth: "2026-11" },
    { name: "SQL", level: "ADVANCED", medal: "silver", outdated: true, lastVerifiedMonth: "2026-09" },
    { name: "TypeScript", level: "INTERMEDIATE", medal: "bronze", outdated: false, lastVerifiedMonth: "2026-10" },
  ],
  link: { createdAt: "2026-12-01T10:00:00.000Z", expiresAt: "2026-12-31T10:00:00.000Z" },
};

/** Answers the passport API in the browser, recording each request's URL and token header. */
async function mockPassport(page: Page, answer: () => { status: number; json: unknown }) {
  const requests: { url: string; token: string | undefined }[] = [];
  await page.route("http://localhost:4100/api/v1/**", async (route: Route) => {
    const request = route.request();
    const cors = { "access-control-allow-origin": "http://localhost:3100", "access-control-allow-headers": "Authorization, Content-Type, Accept, X-Passport-Token", "access-control-allow-methods": "GET" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    requests.push({ url: request.url(), token: request.headers()["x-passport-token"] });
    const result = answer();
    return route.fulfill({ status: result.status, headers: cors, json: result.json });
  });
  return requests;
}

test.beforeEach(async ({ page }) => {
  await page.context().addCookies([{ name: "sp-locale", value: "sq", url: "http://localhost:3100" }]);
});

test("shows verified skills with level, medal and month, sends the token only in its header, and never indexes", async ({ page }) => {
  const requests = await mockPassport(page, () => okJson(shared));
  const response = await page.goto(`/passport#${TOKEN}`);
  expect(response?.headers()["x-robots-tag"]).toBe("noindex, nofollow");
  expect(response?.headers()["referrer-policy"]).toBe("no-referrer");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  await expect(page.locator('meta[name="referrer"]')).toHaveAttribute("content", "no-referrer");

  await expect(page.getByRole("heading", { level: 1, name: t("sharedPassport.title") })).toBeVisible();
  for (const name of ["React", "SQL", "TypeScript"]) await expect(page.getByRole("heading", { name })).toBeVisible();
  await expect(page.getByText(t("sharedPassport.level", { level: t("passport.levels.EXPERT") }))).toBeVisible();
  await expect(page.getByText(t("sharedPassport.lastVerified", { month: formatDate("sq", new Date("2026-11-15T12:00:00Z"), "monthYear") }))).toBeVisible();
  await expect(page.getByText(t("sharedPassport.outdated"), { exact: true })).toBeVisible();
  await expect(page.getByText(t("sharedPassport.validUntil", { date: "31 dhjetor 2026" }))).toBeVisible();
  await expect(page.getByText(t("sharedPassport.sharedNote"))).toBeVisible();

  // The token travels in the header only: never in a URL the server or a log could see.
  expect(requests.length).toBeGreaterThan(0);
  for (const request of requests) {
    expect(request.token).toBe(TOKEN);
    expect(request.url).not.toContain(TOKEN);
  }
});

test("gives one clear message for a bad link", async ({ page }) => {
  await mockPassport(page, () => failJson("NOT_FOUND", 404));
  await page.goto(`/passport#${TOKEN}`);
  await expect(page.getByText(t("sharedPassport.badLinkTitle"))).toBeVisible();
  await expect(page.getByText(t("sharedPassport.badLinkBody"))).toBeVisible();
});

test("shows the same message without a token, and asks the API nothing", async ({ page }) => {
  const requests = await mockPassport(page, () => okJson(shared));
  await page.goto("/passport");
  await expect(page.getByText(t("sharedPassport.badLinkTitle"))).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(requests).toEqual([]);
});

test("says when there are too many attempts", async ({ page }) => {
  await mockPassport(page, () => failJson("RATE_LIMITED", 429));
  await page.goto(`/passport#${TOKEN}`);
  await expect(page.getByText(t("sharedPassport.rateLimitedTitle"))).toBeVisible();
});

test("says when there are no verified skills yet, and when a link never expires", async ({ page }) => {
  await mockPassport(page, () => okJson({ skills: [], link: { createdAt: shared.link.createdAt, expiresAt: null } }));
  await page.goto(`/passport#${TOKEN}`);
  await expect(page.getByText(t("sharedPassport.empty"))).toBeVisible();
  await expect(page.getByText(t("sharedPassport.noExpiry"))).toBeVisible();
});

test("fits a 360 px phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await mockPassport(page, () => okJson(shared));
  await page.goto(`/passport#${TOKEN}`);
  await expect(page.getByRole("heading", { name: "React" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

// Screenshots for review, only when asked: SCREENSHOT_DIR=<folder> pnpm exec playwright test passport.spec.ts -g "passport screenshots"
const SCREENSHOT_DIR = process.env.SCREENSHOT_DIR;
test.describe("passport screenshots", () => {
  test.skip(!SCREENSHOT_DIR, "Set SCREENSHOT_DIR to take screenshots.");
  const screens = {
    skills: () => okJson(shared),
    "bad-link": () => failJson("NOT_FOUND", 404),
    empty: () => okJson({ skills: [], link: { createdAt: shared.link.createdAt, expiresAt: null } }),
  } as const;
  for (const [name, answer] of Object.entries(screens)) {
    const sizes = name === "skills" ? ([["light", 1280], ["dark", 1280], ["light", 360]] as const) : ([["light", 1280]] as const);
    for (const [theme, width] of sizes) {
      test(`${name} ${theme} ${width}`, async ({ page }) => {
        await page.context().addCookies([{ name: "sp-theme", value: theme, url: "http://localhost:3100" }]);
        await page.setViewportSize({ width, height: 900 });
        await mockPassport(page, answer);
        await page.goto(`/passport#${TOKEN}`);
        await page.waitForLoadState("networkidle");
        await page.screenshot({ path: `${SCREENSHOT_DIR}/passport-${name}-${theme}-${width}.png`, fullPage: true });
      });
    }
  }
});
