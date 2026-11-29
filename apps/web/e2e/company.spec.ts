import { expect, test, type Page, type Route } from "@playwright/test";
import { createTranslator } from "@skillprove/shared/i18n";

const HARNESS = "/design-system/company";
const NOW = "2026-11-29T10:00:00.000Z";
const COMPANY = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OTHER = "ffffffff-ffff-4fff-8fff-ffffffffffff";
const ME = "11111111-2222-4333-8444-555555555555";

const okJson = (data: unknown, status = 200) => ({ status, json: { success: true, data } });
const failJson = (code: string, status: number, fields?: Record<string, string>) => ({ status, json: { success: false, error: { code, message: "x", ...(fields ? { fields } : {}) } } });

const myCompanies = (role: string, verificationStatus = "PENDING") =>
  okJson({
    items: [
      { companyId: COMPANY, name: "Teknika Prishtina", slug: "teknika-prishtina", role, verificationStatus },
      { companyId: OTHER, name: "Dardania Data", slug: "dardania-data", role: "VIEWER", verificationStatus: "UNVERIFIED" },
    ],
  });
const company = {
  id: COMPANY, name: "Teknika Prishtina", slug: "teknika-prishtina", description: "Software for logistics.", websiteUrl: "https://teknika.example",
  countryCode: "XK", legalName: "Teknika SH.P.K.", registrationNumber: "811234567", verificationStatus: "UNVERIFIED", verifiedAt: null, createdAt: NOW, updatedAt: NOW,
};
const member = (id: string, email: string, role: string, extra: object = {}) => ({ id, userId: id, email, role, status: "ACTIVE", isYou: false, createdAt: NOW, ...extra });
const members = okJson({
  items: [
    member("10000000-0000-4000-8000-000000000001", "arta@teknika.example", "OWNER", { userId: ME, isYou: true }),
    member("10000000-0000-4000-8000-000000000002", "besnik@teknika.example", "ADMIN"),
    member("10000000-0000-4000-8000-000000000003", "drita@teknika.example", "RECRUITER", { status: "SUSPENDED" }),
  ],
});
const invitation = { id: "20000000-0000-4000-8000-000000000001", email: "erion@teknika.example", role: "REVIEWER", status: "PENDING", expiresAt: "2026-12-06T10:00:00.000Z", createdAt: NOW };

type Handler = (route: Route, body: unknown) => unknown;

async function mockApi(page: Page, handlers: Record<string, Handler>) {
  const requests: { method: string; path: string; body: unknown }[] = [];
  await page.route("http://localhost:4100/api/v1/**", async (route) => {
    const request = route.request();
    const cors = { "access-control-allow-origin": "http://localhost:3100", "access-control-allow-headers": "Authorization, Content-Type, Accept, Idempotency-Key", "access-control-allow-methods": "GET, POST, PUT, DELETE" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const path = new URL(request.url()).pathname.replace("/api/v1", "");
    const body: unknown = request.postData() ? JSON.parse(request.postData() ?? "null") : undefined;
    requests.push({ method: request.method(), path, body });
    const handler = handlers[`${request.method()} ${path}`];
    if (!handler) return route.fulfill({ status: 404, headers: cors, json: { success: false, error: { code: "NOT_FOUND", message: "Not found." } } });
    const result = (await handler(route, body)) as { status?: number; json: unknown };
    await route.fulfill({ status: result.status ?? 200, headers: cors, json: result.json });
  });
  return requests;
}

const settingsApi = (role: string, extra: Record<string, Handler> = {}) => ({
  "GET /me": () => okJson({ id: ME, email: "arta@teknika.example", status: "ACTIVE", locale: "sq", hasCandidateProfile: false, isPlatformAdmin: false, companies: [{ companyId: COMPANY, role }] }),
  "GET /me/companies": () => myCompanies(role),
  [`GET /companies/${COMPANY}`]: () => okJson(company),
  [`GET /companies/${COMPANY}/members`]: () => members,
  [`GET /companies/${COMPANY}/invitations`]: () => okJson({ items: [invitation] }),
  [`GET /companies/${COMPANY}/verification`]: () => okJson({ status: "UNVERIFIED", verifiedAt: null, latest: null }),
  ...extra,
});

const t = createTranslator("sq");

test.describe("company screens", () => {
  test.beforeEach(async ({ page }) => {
    await page.context().addCookies([{ name: "sp-locale", value: "sq", url: "http://localhost:3100" }]);
  });

  test("names the company, role and status, and lets owners edit the profile", async ({ page }) => {
    const requests = await mockApi(page, settingsApi("OWNER", { [`PUT /companies/${COMPANY}`]: (_r, body) => okJson({ ...company, ...(body as object), updatedAt: "2026-11-29T11:00:00.000Z" }) }));
    await page.goto(`${HARNESS}?screen=profile`);
    await expect(page.getByText("Teknika Prishtina").first()).toBeVisible();
    await expect(page.getByText(t("companies.verificationStatus.PENDING"))).toBeVisible();
    await page.getByLabel(t("companies.fields.name")).fill("Teknika");
    await page.getByRole("button", { name: t("companies.profile.save") }).click();
    await expect(page.getByText(t("companies.profile.saved"))).toBeVisible();
    expect(requests.find((r) => r.method === "PUT")?.body).toMatchObject({ name: "Teknika", expectedUpdatedAt: NOW });
  });

  test("shows the profile read-only to members who cannot manage it", async ({ page }) => {
    await mockApi(page, settingsApi("RECRUITER"));
    await page.goto(`${HARNESS}?screen=profile`);
    await expect(page.getByText(t("companies.profile.readOnly"))).toBeVisible();
    await expect(page.getByLabel(t("companies.fields.name"))).toBeDisabled();
    await expect(page.getByRole("button", { name: t("companies.profile.save") })).toHaveCount(0);
  });

  test("lets owners change others' roles but never their own row", async ({ page }) => {
    const requests = await mockApi(page, settingsApi("OWNER", { [`PUT /companies/${COMPANY}/members/10000000-0000-4000-8000-000000000002`]: () => okJson(member("10000000-0000-4000-8000-000000000002", "besnik@teknika.example", "RECRUITER")) }));
    await page.goto(`${HARNESS}?screen=members`);
    await expect(page.getByLabel(t("companies.members.roleFor", { name: "arta@teknika.example" }))).toHaveCount(0);
    await expect(page.getByText(t("companies.members.suspended"))).toBeVisible();
    await page.getByLabel(t("companies.members.roleFor", { name: "besnik@teknika.example" })).selectOption("RECRUITER");
    await expect.poll(() => requests.find((r) => r.method === "PUT")?.body).toEqual({ role: "RECRUITER" });
  });

  test("shows the API's last-owner message", async ({ page }) => {
    await mockApi(page, settingsApi("OWNER", { [`PUT /companies/${COMPANY}/members/10000000-0000-4000-8000-000000000002`]: () => failJson("LAST_OWNER", 409) }));
    await page.goto(`${HARNESS}?screen=members`);
    await page.getByLabel(t("companies.members.roleFor", { name: "besnik@teknika.example" })).selectOption("VIEWER");
    await expect(page.getByText(t("errors.lastOwner"))).toBeVisible();
  });

  test("hides the owner role from admins", async ({ page }) => {
    await mockApi(page, settingsApi("ADMIN"));
    await page.goto(`${HARNESS}?screen=invitations`);
    await expect(page.getByLabel(t("companies.fields.role")).locator("option")).toHaveText(["ADMIN", "RECRUITER", "REVIEWER", "VIEWER"].map((r) => t(`companies.roles.${r as "ADMIN"}`)));
  });

  test("creates an invitation and shows its link once, saying no email is sent", async ({ page }) => {
    await mockApi(page, settingsApi("OWNER", { [`POST /companies/${COMPANY}/invitations`]: (_r, body) => okJson({ invitation: { ...invitation, ...(body as object) }, token: "tok_abcdefghijklmnopqrstuvwxyz" }, 201) }));
    await page.goto(`${HARNESS}?screen=invitations`);
    await expect(page.getByText(t("companies.invitations.description"))).toBeVisible();
    await page.getByLabel(t("companies.fields.email")).fill("Fatos@Teknika.example");
    await page.getByRole("button", { name: t("companies.invitations.submit") }).click();
    await expect(page.getByTestId("invite-link")).toHaveValue("http://localhost:3100/invite/tok_abcdefghijklmnopqrstuvwxyz");
    await expect(page.getByText(t("companies.invitations.linkTitle", { email: "fatos@teknika.example" }))).toBeVisible();
  });

  test("writes Albanian month names in the browser, not Chrome's M12", async ({ page }) => {
    await mockApi(page, settingsApi("OWNER"));
    await page.goto(`${HARNESS}?screen=invitations`);
    await expect(page.getByText(t("companies.invitations.expires", { date: "6 dhjetor 2026" }))).toBeVisible();
    await expect(page.getByText(/\bM12\b/)).toHaveCount(0);
  });

  test("tells viewers that invitations are for owners and admins", async ({ page }) => {
    await mockApi(page, settingsApi("VIEWER"));
    await page.goto(`${HARNESS}?screen=invitations`);
    await expect(page.getByText(t("companies.invitations.managersOnly"))).toBeVisible();
  });

  test("checks the company-domain email before sending a verification request", async ({ page }) => {
    const requests = await mockApi(page, settingsApi("OWNER", { [`POST /companies/${COMPANY}/verification`]: () => okJson({ id: invitation.id, status: "PENDING", createdAt: NOW }, 201) }));
    await page.goto(`${HARNESS}?screen=verification`);
    await expect(page.getByLabel(t("companies.fields.registrationNumber"))).toHaveValue("811234567");
    await page.getByLabel(t("companies.fields.contactEmail")).fill("boss@gmail.com");
    await page.getByRole("button", { name: t("companies.verification.submit") }).click();
    await expect(page.getByText(t("validation.emailNotCompanyDomain"))).toBeVisible();
    expect(requests.some((r) => r.method === "POST")).toBe(false);
    await page.getByLabel(t("companies.fields.contactEmail")).fill("hr@teknika.example");
    await page.getByRole("button", { name: t("companies.verification.submit") }).click();
    await expect.poll(() => requests.find((r) => r.method === "POST")?.body).toMatchObject({ contactEmail: "hr@teknika.example", registrationNumber: "811234567" });
  });

  test("shows a rejection note, and the form only to owners", async ({ page }) => {
    await mockApi(page, settingsApi("ADMIN", { [`GET /companies/${COMPANY}/verification`]: () => okJson({ status: "REJECTED", verifiedAt: null, latest: { status: "REJECTED", reviewNote: "NUI nuk përputhet me regjistrin.", createdAt: NOW, reviewedAt: NOW } }) }));
    await page.goto(`${HARNESS}?screen=verification`);
    await expect(page.getByText("NUI nuk përputhet me regjistrin.")).toBeVisible();
    await expect(page.getByText(t("companies.verification.ownersOnly"))).toBeVisible();
    await expect(page.getByTestId("verification-form")).toHaveCount(0);
  });

  test("says the company limit, not the generation limit, on 429", async ({ page }) => {
    await mockApi(page, { "GET /me/companies": () => okJson({ items: [] }), "POST /companies": () => failJson("RATE_LIMITED", 429) });
    await page.goto(`${HARNESS}?screen=new`);
    await page.getByLabel(t("companies.fields.name")).fill("Kompania ime");
    await page.getByRole("button", { name: t("companies.create.submit") }).click();
    await expect(page.getByText(t("errors.companyRateLimited"))).toBeVisible();
    await expect(page.getByText(t("errors.rateLimited"))).toHaveCount(0);
  });

  test("lists invitations for the signed-in user and accepts one from the list", async ({ page }) => {
    let joined = false;
    const requests = await mockApi(page, {
      "GET /me/companies": () => (joined ? myCompanies("REVIEWER") : okJson({ items: [] })),
      "GET /me/invitations": () => okJson({ items: joined ? [] : [{ ...invitation, companyId: COMPANY, companyName: "Teknika Prishtina" }] }),
      [`POST /me/invitations/${invitation.id}/accept`]: () => {
        joined = true;
        return okJson({ companyId: COMPANY, role: "REVIEWER" });
      },
      [`GET /companies/${COMPANY}`]: () => okJson(company),
    });
    await page.goto(`${HARNESS}?screen=profile`);
    const list = page.getByTestId("my-invitations");
    await expect(list.getByText("Teknika Prishtina")).toBeVisible();
    await expect(page.getByText(t("companies.noCompany"))).toBeVisible();
    await list.getByRole("button", { name: t("companies.myInvitations.accept") }).click();
    await expect(page.getByTestId("my-invitations")).toHaveCount(0);
    await expect(page.getByText(t("companies.roles.REVIEWER")).first()).toBeVisible();
    expect(requests.some((r) => r.method === "POST" && r.path.endsWith("/accept"))).toBe(true);
  });

  test("leaves a company after confirming, and the next company is shown", async ({ page }) => {
    let left = false;
    const requests = await mockApi(page, settingsApi("ADMIN", {
      "GET /me/companies": () => (left ? okJson({ items: [{ companyId: OTHER, name: "Dardania Data", slug: "dardania-data", role: "VIEWER", verificationStatus: "UNVERIFIED" }] }) : myCompanies("ADMIN")),
      [`DELETE /companies/${COMPANY}/members/me`]: () => {
        left = true;
        return okJson({ left: true });
      },
      [`GET /companies/${OTHER}`]: () => okJson({ ...company, id: OTHER, name: "Dardania Data" }),
    }));
    await page.goto(`${HARNESS}?screen=profile`);
    await page.getByRole("button", { name: t("companies.leave.action") }).click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog.getByText(t("companies.leave.title", { name: "Teknika Prishtina" }))).toBeVisible();
    expect(requests.some((r) => r.method === "DELETE")).toBe(false);
    await dialog.getByRole("button", { name: t("companies.leave.action") }).click();
    await expect(page.getByText("Dardania Data").first()).toBeVisible();
    await expect(page.getByRole("combobox", { name: t("companies.switchCompany") })).toHaveCount(0);
    expect(requests.filter((r) => r.method === "DELETE").map((r) => r.path)).toEqual([`/companies/${COMPANY}/members/me`]);
  });

  test("tells the last owner to make someone else owner first", async ({ page }) => {
    await mockApi(page, settingsApi("OWNER", { [`DELETE /companies/${COMPANY}/members/me`]: () => failJson("LAST_OWNER", 409) }));
    await page.goto(`${HARNESS}?screen=profile`);
    await page.getByRole("button", { name: t("companies.leave.action") }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: t("companies.leave.action") }).click();
    await expect(page.getByText(t("errors.lastOwner"))).toBeVisible();
    await expect(page.getByText("Teknika Prishtina").first()).toBeVisible();
  });

  test("accepts an invitation only when asked, and explains a wrong account", async ({ page }) => {
    let calls = 0;
    await mockApi(page, { "POST /invitations/accept": () => (++calls === 1 ? failJson("INVITATION_EMAIL_MISMATCH", 403) : okJson({ companyId: COMPANY, role: "REVIEWER" })) });
    await page.goto(`${HARNESS}?screen=invite`);
    await expect(page.getByRole("heading", { name: t("companies.invite.title") })).toBeVisible();
    expect(calls).toBe(0);
    await page.getByRole("button", { name: t("companies.invite.accept") }).click();
    await expect(page.getByText(t("errors.invitationEmailMismatch"))).toBeVisible();
    await page.getByRole("button", { name: t("companies.invite.accept") }).click();
    await expect(page.getByText(t("companies.invite.accepted", { role: t("companies.roles.REVIEWER") }))).toBeVisible();
  });
});

// Screenshots for review, only when asked: SCREENSHOT_DIR=<folder> pnpm test:e2e company
const SCREENSHOT_DIR = process.env.SCREENSHOT_DIR;
test.describe("company screenshots", () => {
  test.skip(!SCREENSHOT_DIR, "Set SCREENSHOT_DIR to take screenshots.");
  for (const screen of ["new", "profile", "members", "invitations", "verification", "invite", "for-you", "leave"]) {
    for (const [theme, width] of [["light", 1280], ["dark", 1280], ["light", 360]] as const) {
      test(`${screen} ${theme} ${width}`, async ({ page }) => {
        await page.context().addCookies([
          { name: "sp-locale", value: "sq", url: "http://localhost:3100" },
          { name: "sp-theme", value: theme, url: "http://localhost:3100" },
        ]);
        await page.setViewportSize({ width, height: 900 });
        await mockApi(page, {
          ...settingsApi("OWNER", { [`GET /companies/${COMPANY}/verification`]: () => okJson({ status: "REJECTED", verifiedAt: null, latest: { status: "REJECTED", reviewNote: "NUI nuk përputhet me regjistrin e ARBK-së.", createdAt: NOW, reviewedAt: NOW } }) }),
          "GET /me/companies": () => myCompanies("OWNER", "REJECTED"),
          [`POST /companies/${COMPANY}/invitations`]: (_r, body) => okJson({ invitation: { ...invitation, ...(body as object) }, token: "tok_abcdefghijklmnopqrstuvwxyz" }, 201),
        });
        if (screen === "for-you") {
          await page.route("http://localhost:4100/api/v1/me/invitations*", (route) =>
            route.fulfill({ headers: { "access-control-allow-origin": "http://localhost:3100" }, json: { success: true, data: { items: [{ ...invitation, companyId: OTHER, companyName: "Dardania Data" }] } } }),
          );
        }
        await page.goto(`${HARNESS}?screen=${screen === "for-you" ? "new" : screen === "leave" ? "members" : screen}`);
        await page.waitForLoadState("networkidle");
        if (screen === "leave") {
          await page.getByRole("button", { name: t("companies.leave.action") }).click();
          await expect(page.getByRole("alertdialog")).toBeVisible();
        }
        if (screen === "invitations") {
          await page.getByLabel(t("companies.fields.email")).fill("fatos@teknika.example");
          await page.getByRole("button", { name: t("companies.invitations.submit") }).click();
          await expect(page.getByTestId("invite-link")).toBeVisible();
        }
        await page.screenshot({ path: `${SCREENSHOT_DIR}/${screen}-${theme}-${width}.png`, fullPage: true });
      });
    }
  }
});
