import { expect, test, type Page, type Route } from "@playwright/test";
import { createTranslator, formatDate } from "@skillprove/shared/i18n";
import { assessmentListQuerySchema } from "@skillprove/validation";

/**
 * The Candidates screens (Milestone 12, slice 5) against an intercepted API: Discover, one
 * candidate, Saved, the invite dialog, the company's invitations and one invitation's result.
 */
const HARNESS = "/design-system/candidates";
const NOW = "2026-12-06T10:00:00.000Z";
const COMPANY = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ME = "11111111-2222-4333-8444-555555555555";
const JOB = "30000000-0000-4000-8000-000000000001";
const PROFILE = "60000000-0000-4000-8000-000000000001";
const PROFILE_2 = "60000000-0000-4000-8000-000000000002";
const INVITATION = "70000000-0000-4000-8000-000000000001";
const ASSESSMENT = "80000000-0000-4000-8000-000000000001";
const JS = "40000000-0000-4000-8000-000000000001";
const REACT = "40000000-0000-4000-8000-000000000002";

const okJson = (data: unknown, status = 200) => ({ status, json: { success: true, data } });
const failJson = (code: string, status: number, details?: object) => ({ status, json: { success: false, error: { code, message: "x", ...(details ? { details } : {}) } } });

const job = {
  id: JOB,
  companyId: COMPANY,
  title: "Zhvillues/e frontend",
  description: "Ndërto ndërfaqet e platformës.",
  workMode: "HYBRID",
  city: "Prishtinë",
  countryCode: "XK",
  employmentType: "FULL_TIME",
  language: "sq",
  salaryMin: null,
  salaryMax: null,
  salaryCurrency: null,
  salaryPeriod: null,
  status: "OPEN",
  skills: [{ skillId: REACT, name: "React", isRequired: true, minimumLevel: "ADVANCED" }],
  publishedAt: NOW,
  pausedAt: null,
  closedAt: null,
  createdAt: NOW,
  updatedAt: NOW,
  applicants: { total: 0, new: 0 },
};

const summary = (extra: object = {}) => ({
  id: PROFILE,
  fullName: "Arta Krasniqi",
  headline: "Zhvilluese frontend",
  location: { city: "Prishtinë", countryCode: "XK" },
  availability: { status: "ACTIVELY_LOOKING", employmentTypes: ["FULL_TIME"], workModes: ["HYBRID", "REMOTE"], availableFrom: null },
  selfReportedSkills: [{ skill: { id: REACT, slug: "react", name: "React" }, level: "ADVANCED", yearsOfExperience: 3 }],
  verifiedSkills: [{ skill: { id: JS, slug: "javascript", name: "JavaScript" }, score: 92, confidence: 60, assessmentCount: 2, highestDifficulty: "INTERMEDIATE", lastVerifiedAt: NOW, evidenceStatus: "CURRENT" }],
  saved: false,
  fit: null,
  ...extra,
});

const fit = {
  version: "fit-v1",
  fit: 78,
  parts: { required: 0.8, optional: null, logistics: 1 },
  weights: { required: 70, optional: 0, logistics: 30 },
  logistics: { workMode: 1, employmentType: 1, location: 1 },
  skills: [{ skillId: REACT, name: "React", isRequired: true, minimumLevel: "ADVANCED", evidence: "self_reported", candidateLevel: "ADVANCED", credit: 0.8 }],
};

const view = {
  id: PROFILE,
  fullName: "Arta Krasniqi",
  headline: "Zhvilluese frontend",
  biography: "Ndërtoj ndërfaqe të shpejta dhe të qasshme.",
  interests: [],
  location: { city: "Prishtinë", countryCode: "XK" },
  contact: null,
  availability: summary().availability,
  languages: [],
  experiences: [],
  education: null,
  certificates: null,
  portfolio: [],
  selfReportedSkills: summary().selfReportedSkills,
  verifiedSkills: summary().verifiedSkills,
};

const invitation = (extra: object = {}) => ({
  id: INVITATION,
  status: "PENDING",
  assessment: { id: ASSESSMENT, title: "JavaScript dhe React" },
  candidate: { profileId: PROFILE, fullName: "Arta Krasniqi" },
  deadline: "2026-12-20T10:00:00.000Z",
  passingScore: 60,
  createdAt: NOW,
  acceptedAt: null,
  declinedAt: null,
  expiredAt: null,
  completedAt: null,
  cancelledAt: null,
  result: null,
  ...extra,
});

const completedDetail = invitation({
  status: "COMPLETED",
  acceptedAt: NOW,
  completedAt: NOW,
  consentedAt: NOW,
  conditions: { questionCount: 13, durationMinutes: 20 },
  result: {
    overallScore: 84,
    passed: true,
    skills: [
      { skillId: JS, name: "JavaScript", status: "verified", level: "EXPERT", medal: "gold" },
      { skillId: REACT, name: "React", status: "pending", level: null, medal: null },
    ],
    completedAt: NOW,
  },
});

const assessment = { id: ASSESSMENT, title: "JavaScript dhe React", language: "sq", difficulty: "INTERMEDIATE", assessmentType: "KNOWLEDGE", status: "PUBLISHED", version: 1, creationSource: "HUMAN", questionCount: 13, updatedAt: NOW };

type Handler = (route: Route, body: unknown, search: URLSearchParams) => unknown;

async function mockApi(page: Page, handlers: Record<string, Handler>) {
  const requests: { method: string; path: string; search: URLSearchParams; body: unknown }[] = [];
  await page.route("http://localhost:4100/api/v1/**", async (route) => {
    const request = route.request();
    const cors = { "access-control-allow-origin": "http://localhost:3100", "access-control-allow-headers": "Authorization, Content-Type, Accept, Idempotency-Key", "access-control-allow-methods": "GET, POST, PUT, DELETE" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const url = new URL(request.url());
    const path = url.pathname.replace("/api/v1", "");
    const body: unknown = request.postData() ? JSON.parse(request.postData() ?? "null") : undefined;
    requests.push({ method: request.method(), path, search: url.searchParams, body });
    const handler = handlers[`${request.method()} ${path}`];
    if (!handler) return route.fulfill({ status: 404, headers: cors, json: { success: false, error: { code: "NOT_FOUND", message: "Not found." } } });
    const result = (await handler(route, body, url.searchParams)) as { status?: number; json: unknown };
    await route.fulfill({ status: result.status ?? 200, headers: cors, json: result.json });
  });
  return requests;
}

const C = `/companies/${COMPANY}`;
const companyApi = (role = "RECRUITER", verificationStatus = "VERIFIED", extra: Record<string, Handler> = {}): Record<string, Handler> => ({
  "GET /me": () => okJson({ id: ME, email: "rekrutuesi@teknika.example", status: "ACTIVE", locale: "sq", hasCandidateProfile: false, isPlatformAdmin: false, companies: [{ companyId: COMPANY, role }] }),
  "GET /me/companies": () => okJson({ items: [{ companyId: COMPANY, name: "Teknika Prishtina", slug: "teknika-prishtina", role, verificationStatus }] }),
  [`GET ${C}/jobs`]: () => okJson({ items: [job] }),
  // Refuses a query the real API would refuse, such as a page larger than it allows.
  [`GET ${C}/assessments`]: (_r, _b, search) =>
    assessmentListQuerySchema.safeParse(Object.fromEntries(search)).success ? okJson({ items: [assessment], page: 1, pageSize: 50, total: 1 }) : failJson("BAD_REQUEST", 400),
  [`GET ${C}/discovery`]: () => okJson({ items: [summary(), summary({ id: PROFILE_2, fullName: "Blerim Gashi", headline: null, location: null, verifiedSkills: null, saved: true })], page: 1, pageSize: 20, total: 2, truncated: false }),
  [`GET ${C}/discovery/${PROFILE}`]: () => okJson({ candidate: view, saved: false, fit: null }),
  [`GET ${C}/saved-candidates`]: () => okJson({ items: [{ ...summary({ saved: true }), savedAt: NOW }] }),
  [`GET ${C}/assessment-invitations`]: () => okJson({ items: [] }),
  [`GET ${C}/assessment-invitations/${INVITATION}`]: () => okJson(completedDetail),
  "GET /skills": () => okJson({ items: [{ id: REACT, slug: "react", name: "React", category: "Zhvillim web" }], nextCursor: null }),
  ...extra,
});

const t = createTranslator("sq");
const en = createTranslator("en");

async function setLocale(page: Page, locale: "sq" | "en", width = 1280) {
  await page.context().addCookies([{ name: "sp-locale", value: locale, url: "http://localhost:3100" }]);
  await page.setViewportSize({ width, height: 900 });
}

const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

test.describe("candidate screens", () => {
  test.beforeEach(async ({ page }) => setLocale(page, "sq"));

  test("filters go into the request and the address, survive a reload, and clear", async ({ page }) => {
    const requests = await mockApi(page, companyApi());
    await page.goto(`${HARNESS}?screen=discover`);
    await expect(page.getByRole("link", { name: "Arta Krasniqi" })).toBeVisible();
    // Hidden verified skills are never shown; shown ones carry their level.
    await expect(page.getByText(t("discovery.skillVerified", { name: "JavaScript", level: t("passport.levels.EXPERT") })).first()).toBeVisible();

    const filters = page.getByRole("complementary", { name: t("discovery.filters.title") });
    await filters.getByLabel(t("discovery.filters.skills")).fill("rea");
    await filters.getByRole("button", { name: t("discovery.filters.addSkill", { name: "React" }) }).click();
    await filters.getByLabel(t("discovery.filters.city")).fill("Prishtinë");
    await filters.getByLabel(t("workMode.REMOTE")).check();
    await filters.getByRole("button", { name: t("discovery.filters.apply") }).click();

    await expect.poll(() => requests.filter((r) => r.path === `${C}/discovery`).at(-1)?.search.get("city")).toBe("Prishtinë");
    const last = requests.filter((r) => r.path === `${C}/discovery`).at(-1)!;
    expect(last.search.get("skillIds")).toBe(REACT);
    expect(last.search.get("workModes")).toBe("REMOTE");
    expect(page.url()).toContain("city=Prishtin");

    await page.reload();
    await expect(page.getByRole("button", { name: t("discovery.filters.remove", { name: "React" }) }).first()).toBeVisible();
    await page.getByRole("button", { name: t("discovery.filters.clear") }).first().click();
    await expect.poll(() => requests.filter((r) => r.path === `${C}/discovery`).at(-1)?.search.get("city")).toBeNull();
    expect(page.url()).not.toContain("city=");
  });

  test("ranks by a job, says when results were capped, and pages", async ({ page }) => {
    const requests = await mockApi(
      page,
      companyApi("RECRUITER", "VERIFIED", {
        [`GET ${C}/discovery`]: (_r, _b, search) =>
          okJson({ items: [summary({ fit: search.get("jobId") ? fit : null })], page: Number(search.get("page") ?? 1), pageSize: 20, total: 45, truncated: search.get("jobId") !== null }),
      }),
    );
    await page.goto(`${HARNESS}?screen=discover`);
    await page.getByLabel(t("discovery.job")).selectOption(JOB);
    await expect(page.getByText(t("discovery.truncated", { total: 45 }))).toBeVisible();
    await expect(page.getByRole("progressbar", { name: t("jobFeed.fitAria", { fit: 78 }) })).toBeVisible();
    await page.getByRole("button", { name: t("components.page", { page: 2 }) }).click();
    await expect.poll(() => requests.filter((r) => r.path === `${C}/discovery`).at(-1)?.search.get("page")).toBe("2");
    expect(requests.filter((r) => r.path === `${C}/discovery`).at(-1)?.search.get("jobId")).toBe(JOB);
  });

  test("asks an unverified company to verify on every tab, without searching", async ({ page }) => {
    const requests = await mockApi(page, companyApi("OWNER", "PENDING"));
    for (const screen of ["discover", "saved", "invitations"]) {
      await page.goto(`${HARNESS}?screen=${screen}`);
      await expect(page.getByTestId("unverified-notice")).toContainText(t("discovery.unverified"));
      await expect(page.getByRole("link", { name: t("discovery.unverifiedLink") })).toHaveAttribute("href", "/company/verification");
    }
    expect(requests.some((r) => r.path.includes("/discovery") || r.path.includes("/saved-candidates") || r.path.includes("/assessment-invitations"))).toBe(false);
  });

  test("tells reviewers and viewers they cannot use it", async ({ page }) => {
    const requests = await mockApi(page, companyApi("REVIEWER"));
    await page.goto(`${HARNESS}?screen=discover`);
    await expect(page.getByText(t("discovery.noPermission"))).toBeVisible();
    expect(requests.some((r) => r.path.includes("/discovery"))).toBe(false);
  });

  test("explains a search rate limit", async ({ page }) => {
    await mockApi(page, companyApi("RECRUITER", "VERIFIED", { [`GET ${C}/discovery`]: () => failJson("RATE_LIMITED", 429) }));
    await page.goto(`${HARNESS}?screen=discover`);
    await expect(page.getByText(t("discovery.rateLimited"))).toBeVisible();
  });

  test("saves and unsaves from a candidate's page, and lists earlier invitations through the API's profile filter", async ({ page }) => {
    let saved = false;
    const requests = await mockApi(
      page,
      companyApi("RECRUITER", "VERIFIED", {
        [`GET ${C}/discovery/${PROFILE}`]: () => okJson({ candidate: view, saved, fit: null }),
        [`PUT ${C}/saved-candidates/${PROFILE}`]: () => ((saved = true), okJson({ saved: true })),
        [`DELETE ${C}/saved-candidates/${PROFILE}`]: () => ((saved = false), okJson({ saved: false })),
        [`GET ${C}/assessment-invitations`]: (_r, _b, search) => okJson({ items: search.get("profileId") === PROFILE ? [invitation({ status: "DECLINED", declinedAt: NOW })] : [] }),
      }),
    );
    await page.goto(`${HARNESS}?screen=candidate`);
    await expect(page.getByRole("heading", { name: "Arta Krasniqi" })).toBeVisible();
    await page.getByRole("button", { name: t("discovery.saveFor", { name: "Arta Krasniqi" }) }).click();
    await expect(page.getByRole("button", { name: t("discovery.unsaveFor", { name: "Arta Krasniqi" }) })).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: t("discovery.unsaveFor", { name: "Arta Krasniqi" }) }).click();
    await expect(page.getByRole("button", { name: t("discovery.saveFor", { name: "Arta Krasniqi" }) })).toHaveAttribute("aria-pressed", "false");
    expect(requests.filter((r) => r.path === `${C}/saved-candidates/${PROFILE}`).map((r) => r.method)).toEqual(["PUT", "DELETE"]);
    await expect(page.getByRole("link", { name: "JavaScript dhe React" })).toHaveAttribute("href", `/candidates/invitations/${INVITATION}`);
    expect(requests.find((r) => r.path === `${C}/assessment-invitations`)?.search.get("profileId")).toBe(PROFILE);
  });

  test("shows one neutral message for a candidate the company may not see", async ({ page }) => {
    await mockApi(page, companyApi("RECRUITER", "VERIFIED", { [`GET ${C}/discovery/${PROFILE}`]: () => failJson("NOT_FOUND", 404) }));
    await page.goto(`${HARNESS}?screen=candidate`);
    await expect(page.getByText(t("discovery.notAvailable"))).toBeVisible();
  });

  test("invites with a 14-day default, checks the fields before sending, and confirms with a link", async ({ page }) => {
    const requests = await mockApi(page, companyApi("RECRUITER", "VERIFIED", { [`POST ${C}/assessment-invitations`]: () => okJson(invitation(), 201) }));
    await page.goto(`${HARNESS}?screen=candidate`);
    await page.getByRole("button", { name: t("invite.open") }).click();
    const dialog = page.getByRole("dialog", { name: t("invite.title", { name: "Arta Krasniqi" }) });
    await expect(dialog.getByLabel(t("invite.deadlineDays"))).toHaveValue("14");
    await expect(dialog.getByText(/^Afati: /)).toBeVisible();
    await expect(dialog.getByText(t("invite.sharesNoAnswers"))).toBeVisible();

    // Nothing is sent while a field is wrong: no assessment, 2 days, 31 days, a passing score over 100.
    const send = dialog.getByRole("button", { name: t("invite.send") });
    await send.click();
    await expect(dialog.getByLabel(t("invite.assessment"))).toHaveAttribute("aria-invalid", "true");
    await dialog.getByLabel(t("invite.assessment")).selectOption(ASSESSMENT);
    for (const days of ["2", "31"]) {
      await dialog.getByLabel(t("invite.deadlineDays")).fill(days);
      await send.click();
      await expect(dialog.getByText(t("invite.deadlineInvalid", { min: 3, max: 30 }))).toBeVisible();
    }
    await dialog.getByLabel(t("invite.deadlineDays")).fill("10");
    await dialog.getByLabel(t("invite.passingScore")).fill("101");
    await send.click();
    await expect(dialog.getByText(t("invite.passingInvalid"))).toBeVisible();
    expect(requests.some((r) => r.method === "POST")).toBe(false);

    await dialog.getByLabel(t("invite.passingScore")).fill("60");
    await expect(dialog.getByText(t("invite.sharesPass"))).toBeVisible();
    await send.click();
    await expect(page.getByText(t("invite.sent", { name: "Arta Krasniqi", title: "JavaScript dhe React" }))).toBeVisible();
    await expect(page.getByRole("link", { name: t("invite.view") })).toHaveAttribute("href", `/candidates/invitations/${INVITATION}`);
    expect(requests.find((r) => r.method === "POST")?.body).toEqual({ assessmentId: ASSESSMENT, profileId: PROFILE, deadlineDays: 10, passingScore: 60 });
  });

  for (const locale of ["sq", "en"] as const) {
    test(`explains each refusal when inviting (${locale})`, async ({ page }) => {
      const tr = locale === "sq" ? t : en;
      await setLocale(page, locale);
      let answer: { status: number; json: unknown } = failJson("INVITATION_OPEN", 409);
      await mockApi(page, companyApi("RECRUITER", "VERIFIED", { [`POST ${C}/assessment-invitations`]: () => answer }));
      await page.goto(`${HARNESS}?screen=candidate`);
      await page.getByRole("button", { name: tr("invite.open") }).click();
      const dialog = page.getByRole("dialog");
      await dialog.getByLabel(tr("invite.assessment")).selectOption(ASSESSMENT);
      const send = dialog.getByRole("button", { name: tr("invite.send") });
      await send.click();
      await expect(dialog.getByText(tr("invite.errors.open", { name: "Arta Krasniqi" }))).toBeVisible();
      answer = failJson("INVITATION_WAIT", 409, { waitUntil: "2027-01-05T10:00:00.000Z" });
      await send.click();
      await expect(dialog.getByText(tr("invite.errors.waitUntil", { date: formatDate(locale, new Date("2027-01-05T10:00:00.000Z")) }))).toBeVisible();
      answer = failJson("RATE_LIMITED", 429);
      await send.click();
      await expect(dialog.getByText(tr("invite.errors.limit", { max: 30 }))).toBeVisible();
      answer = failJson("NOT_FOUND", 404);
      await send.click();
      await expect(dialog.getByText(tr("invite.errors.notFound", { name: "Arta Krasniqi" }))).toBeVisible();
    });
  }

  test("lists invitations with hidden profiles, consented results only, and cancel on pending rows", async ({ page }) => {
    let cancel: { status: number; json: unknown } = okJson(invitation({ status: "CANCELLED", cancelledAt: NOW }));
    const requests = await mockApi(
      page,
      companyApi("RECRUITER", "VERIFIED", {
        [`GET ${C}/assessment-invitations`]: () =>
          okJson({
            items: [
              invitation(),
              invitation({ id: "70000000-0000-4000-8000-000000000002", status: "COMPLETED", candidate: { profileId: null, fullName: null }, completedAt: NOW, result: { overallScore: 71 } }),
              invitation({ id: "70000000-0000-4000-8000-000000000003", status: "DECLINED", candidate: { profileId: PROFILE_2, fullName: "Blerim Gashi" }, declinedAt: NOW }),
            ],
          }),
        [`POST ${C}/assessment-invitations/${INVITATION}/cancel`]: () => cancel,
      }),
    );
    await page.goto(`${HARNESS}?screen=invitations`);
    await expect(page.getByRole("link", { name: t("companyInvitations.open", { name: t("companyInvitations.hiddenProfile"), title: "JavaScript dhe React" }) })).toBeVisible();
    // The score the candidate consented to, and no pass or fail (the consent did not show it).
    const results = page.getByTestId("compact-result");
    await expect(results).toHaveCount(1);
    await expect(results).toContainText(t("companyInvitations.score", { score: 71 }));
    await expect(results).not.toContainText(t("companyInvitations.passed"));
    await expect(page.getByRole("listitem").getByRole("button", { name: t("companyInvitations.cancel") })).toHaveCount(1);
    // Each row's second date is what happened last, or the deadline while it is open.
    const day = formatDate("sq", new Date(NOW));
    const rows = page.getByRole("listitem").filter({ hasText: "JavaScript dhe React" });
    await expect(rows.nth(0)).toContainText(t("companyInvitations.dueOn", { date: formatDate("sq", new Date(invitation().deadline)) }));
    await expect(rows.nth(1)).toContainText(t("companyInvitations.completedOn", { date: day }));
    await expect(rows.nth(2)).toContainText(t("companyInvitations.declinedOn", { date: day }));
    // At desktop width the cancel button sits clear of the dates column.
    await page.setViewportSize({ width: 1280, height: 900 });
    const dueBox = await rows.nth(0).getByText(t("companyInvitations.dueOn", { date: formatDate("sq", new Date(invitation().deadline)) })).boundingBox();
    const cancelBox = await rows.nth(0).getByRole("button", { name: t("companyInvitations.cancel") }).boundingBox();
    expect(dueBox && cancelBox && dueBox.x + dueBox.width <= cancelBox.x).toBe(true);

    await page.getByRole("listitem").getByRole("button", { name: t("companyInvitations.cancel") }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: t("companyInvitations.cancel") }).click();
    await expect(page.getByText(t("companyInvitations.cancelled"))).toBeVisible();
    expect(requests.filter((r) => r.method === "POST").map((r) => r.path)).toEqual([`${C}/assessment-invitations/${INVITATION}/cancel`]);

    // Answered meanwhile: INVITATION_FINAL says so, and the list is read again.
    cancel = failJson("INVITATION_FINAL", 409);
    const reads = requests.filter((r) => r.path === `${C}/assessment-invitations`).length;
    await expect(page.getByRole("alertdialog")).toBeHidden();
    await page.getByRole("listitem").getByRole("button", { name: t("companyInvitations.cancel") }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: t("companyInvitations.cancel") }).click();
    await expect(page.getByText(t("companyInvitations.cancelFinal"))).toBeVisible();
    await expect.poll(() => requests.filter((r) => r.path === `${C}/assessment-invitations`).length).toBeGreaterThan(reads);
  });

  test("shows a completed result with only its consented parts, a pending skill, and what is never shared", async ({ page }) => {
    await mockApi(page, companyApi());
    await page.goto(`${HARNESS}?screen=invitation`);
    const result = page.getByTestId("invitation-result");
    await expect(result).toContainText("84");
    await expect(result).toContainText(t("companyInvitations.passed"));
    await expect(result.getByRole("img", { name: t("medals.gold") })).toBeVisible();
    await expect(result).toContainText(t("companyInvitations.skillPending"));
    await expect(result).toContainText(t("companyInvitations.resultFixed"));
    await expect(result).toContainText(t("companyInvitations.noAnswers"));
    await expect(result).toContainText(t("companyInvitations.viewsLogged"));
    // How this score was produced: the test's conditions and the advice to confirm it.
    const produced = result.getByTestId("score-produced");
    await expect(produced).toContainText(t("companyInvitations.produced.title"));
    await expect(produced).toContainText(t("companyInvitations.produced.conditions", { count: 13, minutes: 20 }));
    await expect(produced).toContainText(t("companyInvitations.produced.confirm"));
  });

  test("shows no result before completion, and none of a part the consent left out", async ({ page }) => {
    let detail: object = invitation();
    await mockApi(page, companyApi("RECRUITER", "VERIFIED", { [`GET ${C}/assessment-invitations/${INVITATION}`]: () => okJson({ ...detail, consentedAt: null, conditions: { questionCount: 13, durationMinutes: 20 } }) }));
    for (const status of ["PENDING", "ACCEPTED", "DECLINED", "EXPIRED", "CANCELLED"]) {
      detail = invitation({ status });
      await page.goto(`${HARNESS}?screen=invitation`);
      await expect(page.getByText(t(`companyInvitations.next.${status as "PENDING"}`, { name: "Arta Krasniqi" }))).toBeVisible();
      await expect(page.getByTestId("invitation-result")).toHaveCount(0);
    }
    detail = invitation({ status: "COMPLETED", completedAt: NOW, result: { skills: [], completedAt: NOW } });
    await page.goto(`${HARNESS}?screen=invitation`);
    const result = page.getByTestId("invitation-result");
    await expect(result).toBeVisible();
    await expect(result).not.toContainText(t("companyInvitations.overallScore"));
    await expect(result).not.toContainText(t("companyInvitations.passed"));
  });

  test("on a phone: no sideways scrolling, filters in a sheet, and a full-screen invite dialog", async ({ page }) => {
    await setLocale(page, "sq", 375);
    const requests = await mockApi(page, companyApi());
    for (const screen of ["discover", "candidate", "saved", "invitations", "invitation"]) {
      await page.goto(`${HARNESS}?screen=${screen}`);
      await page.waitForLoadState("networkidle");
      expect(await noOverflow(page), screen).toBe(true);
    }
    await page.goto(`${HARNESS}?screen=discover`);
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("complementary", { name: t("discovery.filters.title") })).toBeHidden();
    await page.getByRole("button", { name: t("discovery.filters.open") }).click();
    const sheet = page.getByRole("dialog", { name: t("discovery.filters.title") });
    await expect(sheet).toHaveCSS("opacity", "1");
    const lookingBox = sheet.getByLabel(t("availability.statuses.ACTIVELY_LOOKING"));
    await lookingBox.check();
    await expect(lookingBox).toBeChecked();
    await sheet.getByRole("button", { name: t("discovery.filters.apply") }).click();
    await expect(sheet).toBeHidden();
    await expect.poll(() => requests.filter((r) => r.path === `${C}/discovery`).at(-1)?.search.get("availabilityStatuses")).toBe("ACTIVELY_LOOKING");
    await expect(page.getByRole("button", { name: t("discovery.filters.openCount", { count: 1 }) })).toBeVisible();

    await page.goto(`${HARNESS}?screen=candidate`);
    await page.getByRole("button", { name: t("invite.open") }).click();
    // Once the fade-in has finished: the whole width of the page (the viewport less any scrollbar).
    await expect.poll(() => page.getByRole("dialog").evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
    const box = await page.getByRole("dialog").boundingBox();
    const pageWidth = await page.evaluate(() => document.documentElement.clientWidth);
    expect(Math.round(box?.width ?? 0)).toBeGreaterThanOrEqual(pageWidth - 1);
    await expect(page.getByRole("dialog").getByRole("button", { name: t("invite.send") })).toBeInViewport();
  });
});

// Screenshots for review, only when asked: SCREENSHOT_DIR=<folder> pnpm exec playwright test discovery.spec.ts -g "candidate screenshots"
const SCREENSHOT_DIR = process.env.SCREENSHOT_DIR;
test.describe("candidate screenshots", () => {
  test.skip(!SCREENSHOT_DIR, "Set SCREENSHOT_DIR to take screenshots.");
  const screens = ["discover", "candidate", "saved", "invite", "invitations", "invitation"] as const;
  for (const name of screens) {
    for (const [theme, width] of [["light", 1280], ["dark", 1280], ["light", 360], ["dark", 360]] as const) {
      test(`${name} ${theme} ${width}`, async ({ page }) => {
        await page.context().addCookies([
          { name: "sp-locale", value: "sq", url: "http://localhost:3100" },
          { name: "sp-theme", value: theme, url: "http://localhost:3100" },
        ]);
        await page.setViewportSize({ width, height: 900 });
        await mockApi(
          page,
          companyApi("RECRUITER", "VERIFIED", {
            [`GET ${C}/discovery`]: () =>
              okJson({
                items: [
                  summary({ fit: { ...fit, fit: 86 } }),
                  summary({ id: PROFILE_2, fullName: "Blerim Gashi", headline: "Zhvillues backend (Node.js)", location: { city: "Ferizaj", countryCode: "XK" }, saved: true, fit: { ...fit, fit: 64 }, selfReportedSkills: [{ skill: { id: REACT, slug: "react", name: "React" }, level: "INTERMEDIATE", yearsOfExperience: 1 }] }),
                ],
                page: 1,
                pageSize: 20,
                total: 2,
                truncated: false,
              }),
            [`GET ${C}/discovery/${PROFILE}`]: () => okJson({ candidate: view, saved: true, fit }),
            [`GET ${C}/assessment-invitations`]: (_r, _b, search) =>
              okJson({
                items: search.get("profileId")
                  ? [invitation({ status: "COMPLETED", completedAt: NOW, result: { overallScore: 84, passed: true } })]
                  : [
                      invitation({ status: "COMPLETED", completedAt: NOW, result: { overallScore: 84, passed: true } }),
                      invitation({ id: "70000000-0000-4000-8000-000000000002", candidate: { profileId: PROFILE_2, fullName: "Blerim Gashi" }, passingScore: 70 }),
                      invitation({ id: "70000000-0000-4000-8000-000000000003", status: "DECLINED", candidate: { profileId: null, fullName: null }, declinedAt: NOW }),
                    ],
              }),
          }),
        );
        await page.goto(`${HARNESS}?screen=${name === "invite" ? "candidate" : name}${name === "discover" ? `&job=${JOB}` : ""}`);
        await page.waitForLoadState("networkidle");
        if (name === "invite") {
          await page.getByRole("button", { name: createTranslator("sq")("invite.open") }).click();
          await page.getByRole("dialog").getByLabel(createTranslator("sq")("invite.assessment")).selectOption(ASSESSMENT);
          await page.getByRole("dialog").getByLabel(createTranslator("sq")("invite.passingScore")).fill("60");
          // The dialog fades in; wait until it is fully shown.
          await expect.poll(() => page.getByRole("dialog").evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
          await page.screenshot({ path: `${SCREENSHOT_DIR}/candidates-${name}-${theme}-${width}.png` });
          return;
        }
        await page.screenshot({ path: `${SCREENSHOT_DIR}/candidates-${name}-${theme}-${width}.png`, fullPage: true });
      });
    }
  }
});
