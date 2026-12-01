import { expect, test, type Page, type Route } from "@playwright/test";
import { createTranslator } from "@skillprove/shared/i18n";

const HARNESS = "/design-system/jobs";
const NOW = "2026-11-29T10:00:00.000Z";
const LATER = "2026-11-29T11:00:00.000Z";
const COMPANY = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ME = "11111111-2222-4333-8444-555555555555";
const JOB = "30000000-0000-4000-8000-000000000001";
const SQL = "40000000-0000-4000-8000-000000000001";
const REACT = "40000000-0000-4000-8000-000000000002";

const okJson = (data: unknown, status = 200) => ({ status, json: { success: true, data } });
const failJson = (code: string, status: number) => ({ status, json: { success: false, error: { code, message: "x" } } });

const job = (extra: object = {}) => ({
  id: JOB,
  companyId: COMPANY,
  title: "Zhvillues/e backend",
  description: "Ndërto API-të e platformës sonë të logjistikës.",
  workMode: "HYBRID",
  city: "Prishtinë",
  countryCode: "XK",
  employmentType: "FULL_TIME",
  language: "sq",
  salaryMin: 1200,
  salaryMax: 1800,
  salaryCurrency: "EUR",
  salaryPeriod: "MONTH",
  status: "DRAFT",
  skills: [{ skillId: SQL, name: "SQL", isRequired: false, minimumLevel: "INTERMEDIATE" }],
  publishedAt: null,
  pausedAt: null,
  closedAt: null,
  createdAt: NOW,
  updatedAt: NOW,
  applicants: { total: 0, new: 0 },
  ...extra,
});
const required = [{ skillId: SQL, name: "SQL", isRequired: true, minimumLevel: "INTERMEDIATE" }];
const list = [
  job({ id: "30000000-0000-4000-8000-000000000002", title: "Inxhinier/e i të dhënave", status: "OPEN", workMode: "REMOTE", city: null, countryCode: null, skills: required, publishedAt: NOW }),
  job(),
  job({ id: "30000000-0000-4000-8000-000000000003", title: "Analist/e QA", status: "PAUSED", skills: required, publishedAt: NOW, pausedAt: LATER }),
  job({ id: "30000000-0000-4000-8000-000000000004", title: "Praktikant/e frontend", status: "CLOSED", employmentType: "INTERNSHIP", skills: required, publishedAt: NOW, closedAt: LATER }),
];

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

const jobsApi = (role: string, verificationStatus: string, extra: Record<string, Handler> = {}) => ({
  "GET /me": () => okJson({ id: ME, email: "arta@teknika.example", status: "ACTIVE", locale: "sq", hasCandidateProfile: false, isPlatformAdmin: false, companies: [{ companyId: COMPANY, role }] }),
  "GET /me/companies": () => okJson({ items: [{ companyId: COMPANY, name: "Teknika Prishtina", slug: "teknika-prishtina", role, verificationStatus }] }),
  [`GET /companies/${COMPANY}/jobs`]: () => okJson({ items: list }),
  [`GET /companies/${COMPANY}/jobs/${JOB}`]: () => okJson(job()),
  "GET /skills": () =>
    okJson({
      items: [
        { id: SQL, name: "SQL", slug: "sql", category: "Të dhëna" },
        { id: REACT, name: "React", slug: "react", category: "Zhvillim web" },
      ],
      nextCursor: null,
    }),
  ...extra,
});

const t = createTranslator("sq");

test.describe("job screens", () => {
  test.beforeEach(async ({ page }) => {
    await page.context().addCookies([{ name: "sp-locale", value: "sq", url: "http://localhost:3100" }]);
  });

  test("lists jobs with a status filter, explains paused jobs and says publishing waits for verification", async ({ page }) => {
    await mockApi(page, jobsApi("OWNER", "PENDING"));
    await page.goto(`${HARNESS}?screen=list`);
    await expect(page.getByTestId("verification-notice")).toContainText(t("jobs.notice.PENDING"));
    await expect(page.getByRole("link", { name: t("jobs.notice.link") })).toHaveAttribute("href", "/company/verification");
    await expect(page.getByText(t("jobs.notice.paused"))).toBeVisible();
    await expect(page.getByRole("link", { name: "Zhvillues/e backend" })).toBeVisible();
    await page.getByText(t("jobs.status.CLOSED"), { exact: true }).first().click();
    await expect(page.getByRole("link", { name: "Praktikant/e frontend" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Zhvillues/e backend" })).toHaveCount(0);
  });

  test("hides the notice once verified, and the create button from viewers", async ({ page }) => {
    await mockApi(page, jobsApi("VIEWER", "VERIFIED"));
    await page.goto(`${HARNESS}?screen=list`);
    await expect(page.getByRole("link", { name: "Zhvillues/e backend" })).toBeVisible();
    await expect(page.getByTestId("verification-notice")).toHaveCount(0);
    await expect(page.getByText(t("jobs.noPermission"))).toBeVisible();
    await expect(page.getByRole("link", { name: t("jobs.create") })).toHaveCount(0);
  });

  test("saves a new draft with no default work arrangement, and skills from the catalogue", async ({ page }) => {
    const requests = await mockApi(page, jobsApi("RECRUITER", "UNVERIFIED", { [`POST /companies/${COMPANY}/jobs`]: (_r, body) => okJson(job({ ...(body as object), skills: required }), 201) }));
    await page.goto(`${HARNESS}?screen=new`);
    await page.getByLabel(t("jobs.fields.title")).fill("Zhvillues/e backend");
    await page.getByLabel(t("jobs.fields.description")).fill("Ndërto API-të.");
    await page.getByLabel(t("jobs.fields.employmentType")).selectOption("FULL_TIME");
    await page.getByRole("button", { name: t("jobs.editor.saveDraft") }).click();
    // Nothing is sent until the work arrangement is chosen.
    await expect(page.getByLabel(t("jobs.fields.workMode"))).toHaveAttribute("aria-invalid", "true");
    expect(requests.some((r) => r.method === "POST")).toBe(false);

    await page.getByLabel(t("jobs.fields.workMode")).selectOption("REMOTE");
    await expect(page.getByText("Zhvillim web")).toBeVisible();
    await page.getByRole("button", { name: t("jobs.skills.add", { name: "SQL" }) }).click();
    await page.getByLabel(t("jobs.skills.minimumLevelFor", { name: "SQL" })).selectOption("ADVANCED");
    await page.getByRole("button", { name: t("jobs.editor.saveDraft") }).click();
    await expect.poll(() => requests.find((r) => r.method === "POST")?.body).toEqual({
      title: "Zhvillues/e backend",
      description: "Ndërto API-të.",
      workMode: "REMOTE",
      city: null,
      countryCode: null,
      employmentType: "FULL_TIME",
      language: "sq",
      salaryMin: null,
      salaryMax: null,
      salaryCurrency: null,
      salaryPeriod: null,
      skills: [{ skillId: SQL, isRequired: true, minimumLevel: "ADVANCED" }],
    });
  });

  test("asks for a currency and period once a salary amount is given", async ({ page }) => {
    const requests = await mockApi(page, jobsApi("OWNER", "VERIFIED"));
    await page.goto(`${HARNESS}?screen=edit`);
    await page.getByLabel(t("jobs.fields.salaryCurrency")).selectOption("");
    await page.getByRole("button", { name: t("jobs.editor.save") }).click();
    await expect(page.getByLabel(t("jobs.fields.salaryCurrency"))).toHaveAttribute("aria-invalid", "true");
    expect(requests.some((r) => r.method === "PUT")).toBe(false);
  });

  test("shows the publish checklist, saves with the version it read, then publishes after confirming", async ({ page }) => {
    let current = job();
    const requests = await mockApi(
      page,
      jobsApi("OWNER", "VERIFIED", {
        [`GET /companies/${COMPANY}/jobs/${JOB}`]: () => okJson(current),
        [`PUT /companies/${COMPANY}/jobs/${JOB}`]: () => okJson((current = job({ skills: required, updatedAt: LATER }))),
        [`POST /companies/${COMPANY}/jobs/${JOB}/publish`]: () => okJson((current = job({ skills: required, status: "OPEN", publishedAt: LATER, updatedAt: LATER }))),
      }),
    );
    await page.goto(`${HARNESS}?screen=edit`);
    const publish = page.getByRole("button", { name: t("jobs.editor.publish"), exact: true });
    await expect(page.getByTestId("publish-checklist")).toContainText(t("jobs.editor.missing"));
    await expect(publish).toBeDisabled();

    await page.getByRole("switch", { name: t("jobs.skills.requiredFor", { name: "SQL" }) }).check();
    await expect(page.getByText(t("jobs.editor.unsaved"))).toBeVisible();
    await page.getByRole("button", { name: t("jobs.editor.save") }).click();
    await expect(page.getByText(t("jobs.editor.saved"))).toBeVisible();
    expect(requests.find((r) => r.method === "PUT")?.body).toMatchObject({ expectedUpdatedAt: NOW, skills: [{ skillId: SQL, isRequired: true }] });

    await publish.click();
    await page.getByRole("alertdialog").getByRole("button", { name: t("jobs.editor.publish") }).click();
    await expect(page.getByText(t("jobs.editor.published"))).toBeVisible();
    await expect(page.getByTestId("job-editor")).toHaveAttribute("data-status", "OPEN");
    await expect(page.getByText(t("jobs.editor.liveNote"))).toBeVisible();
  });

  test("keeps Publish off until the company is verified", async ({ page }) => {
    await mockApi(page, jobsApi("OWNER", "UNVERIFIED", { [`GET /companies/${COMPANY}/jobs/${JOB}`]: () => okJson(job({ skills: required })) }));
    await page.goto(`${HARNESS}?screen=edit`);
    await expect(page.getByTestId("verification-notice")).toContainText(t("jobs.notice.UNVERIFIED"));
    await expect(page.getByRole("button", { name: t("jobs.editor.publish"), exact: true })).toBeDisabled();
  });

  test("lets recruiters edit but not publish or close", async ({ page }) => {
    await mockApi(page, jobsApi("RECRUITER", "VERIFIED"));
    await page.goto(`${HARNESS}?screen=edit`);
    await expect(page.getByText(t("jobs.editor.recruiterNote"))).toBeVisible();
    await expect(page.getByLabel(t("jobs.fields.title"))).toBeEnabled();
    await expect(page.getByRole("button", { name: t("jobs.editor.publish"), exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: t("jobs.editor.close") })).toHaveCount(0);
  });

  test("shows viewers the job read-only", async ({ page }) => {
    await mockApi(page, jobsApi("VIEWER", "VERIFIED"));
    await page.goto(`${HARNESS}?screen=edit`);
    await expect(page.getByText(t("jobs.editor.readOnly"))).toBeVisible();
    await expect(page.getByLabel(t("jobs.fields.title"))).toBeDisabled();
    await expect(page.getByRole("button", { name: t("jobs.editor.save") })).toHaveCount(0);
    await expect(page.getByLabel(t("jobs.skills.search"))).toHaveCount(0);
  });

  test("closes an open job after confirming, and then nothing can change", async ({ page }) => {
    let current: Record<string, unknown> = job({ status: "OPEN", skills: required, publishedAt: NOW });
    await mockApi(
      page,
      jobsApi("ADMIN", "VERIFIED", {
        [`GET /companies/${COMPANY}/jobs/${JOB}`]: () => okJson(current),
        [`POST /companies/${COMPANY}/jobs/${JOB}/close`]: () => okJson((current = { ...current, status: "CLOSED", closedAt: LATER, updatedAt: LATER })),
      }),
    );
    await page.goto(`${HARNESS}?screen=edit`);
    await page.getByRole("button", { name: t("jobs.editor.close") }).click();
    await expect(page.getByRole("alertdialog")).toContainText(t("jobs.editor.closeBody"));
    await page.getByRole("alertdialog").getByRole("button", { name: t("jobs.editor.close") }).click();
    await expect(page.getByText(t("jobs.editor.closedNote"))).toBeVisible();
    await expect(page.getByLabel(t("jobs.fields.title"))).toBeDisabled();
    await expect(page.getByRole("button", { name: t("jobs.editor.close") })).toHaveCount(0);
  });

  test("shows the API's message when someone else saved first", async ({ page }) => {
    await mockApi(page, jobsApi("OWNER", "VERIFIED", { [`PUT /companies/${COMPANY}/jobs/${JOB}`]: () => failJson("CONFLICT", 409) }));
    await page.goto(`${HARNESS}?screen=edit`);
    await page.getByLabel(t("jobs.fields.title")).fill("Zhvillues/e backend (senior)");
    await page.getByRole("button", { name: t("jobs.editor.save") }).click();
    await expect(page.getByText(t("errors.conflict"))).toBeVisible();
  });
});

// ---------------------------------------------------------------------------
// Applicants (Milestone 10, slice 7)
// ---------------------------------------------------------------------------

const APP = "50000000-0000-4000-8000-000000000001";
const appId = (n: number) => `50000000-0000-4000-8000-00000000000${n}`;
const applicant = (extra: object = {}) => ({
  id: APP,
  jobId: JOB,
  status: "VIEWED",
  name: "Arta Krasniqi",
  fit: 72,
  fitVersion: "fit-v1",
  createdAt: NOW,
  viewedAt: LATER,
  shortlistedAt: null,
  declinedAt: null,
  withdrawnAt: null,
  ...extra,
});
const applicants = [
  applicant({ id: appId(2), status: "SUBMITTED", name: "Blerim Gashi", fit: 81, viewedAt: null }),
  applicant(),
  applicant({ id: appId(3), status: "SHORTLISTED", name: "Drita Berisha", fit: 64, shortlistedAt: LATER }),
  applicant({ id: appId(4), status: "WITHDRAWN", name: null, fit: null, fitVersion: null, withdrawnAt: LATER }),
  applicant({ id: appId(5), status: "DECLINED", name: "Ilir Hoxha", fit: 37, declinedAt: LATER }),
];
const sharedProfile = {
  id: "60000000-0000-4000-8000-000000000001",
  fullName: "Arta Krasniqi",
  headline: "Zhvilluese backend",
  biography: "Ndërtoj API të qëndrueshme për logjistikë.",
  interests: ["API", "Të dhëna"],
  location: null,
  contact: { email: "arta@example.com", phoneNumber: null, linkedinUrl: "https://linkedin.com/in/arta", githubUrl: null, websiteUrl: null },
  availability: { status: "ACTIVELY_LOOKING", employmentTypes: ["FULL_TIME"], workModes: ["HYBRID", "REMOTE"], availableFrom: null },
  languages: [
    { languageCode: "sq", proficiency: "NATIVE" },
    { languageCode: "en", proficiency: "C1" },
  ],
  experiences: [
    {
      id: "61000000-0000-4000-8000-000000000001",
      title: "Zhvilluese",
      companyName: "Dyqani Online",
      employmentType: "FULL_TIME",
      location: "Prishtinë",
      description: "Mirëmbajta e API-së së porosive.",
      startDate: "2022-01-01",
      endDate: null,
      isCurrent: true,
    },
  ],
  education: null,
  certificates: [],
  portfolio: [{ id: "62000000-0000-4000-8000-000000000001", title: "Aplikacioni i dyqanit", description: null, technologies: ["Node.js", "SQL"], projectUrl: "https://shop.example", repositoryUrl: null, completedOn: "2024-06-01" }],
  selfReportedSkills: [{ skill: { id: SQL, slug: "sql", name: "SQL" }, level: "ADVANCED", yearsOfExperience: 3 }],
  verifiedSkills: null,
};
const detail = (extra: object = {}) => ({
  ...applicant(),
  shared: { consentedAt: NOW, profile: sharedProfile },
  fitSnapshot: {
    version: "fit-v1",
    fit: 72,
    parts: { required: 0.8, optional: null, logistics: 0.5 },
    weights: { required: 70, optional: 0, logistics: 30 },
    takenAt: NOW,
    logistics: { workMode: 1, employmentType: 1, location: null },
    skills: [
      { skillId: SQL, name: "SQL", isRequired: true, minimumLevel: "INTERMEDIATE", evidence: "self_reported", candidateLevel: "ADVANCED", credit: 0.8 },
      { skillId: REACT, name: "React", isRequired: true, minimumLevel: "BEGINNER", evidence: null, candidateLevel: null, credit: null },
    ],
  },
  ...extra,
});
const openJob = job({ status: "OPEN", skills: required, publishedAt: NOW, applicants: { total: 5, new: 1 } });
const applicantsApi = (role: string, extra: Record<string, Handler> = {}) =>
  jobsApi(role, "VERIFIED", {
    [`GET /companies/${COMPANY}/jobs`]: () => okJson({ items: [openJob] }),
    [`GET /companies/${COMPANY}/jobs/${JOB}`]: () => okJson(openJob),
    [`GET /companies/${COMPANY}/jobs/${JOB}/applications`]: () => okJson({ items: applicants }),
    [`GET /companies/${COMPANY}/applications/${APP}`]: () => okJson(detail()),
    ...extra,
  });
const openLink = (page: Page, name: string) => page.getByRole("link", { name: t("applicants.open", { name }) });

test.describe("applicants", () => {
  test.beforeEach(async ({ page }) => {
    await page.context().addCookies([{ name: "sp-locale", value: "sq", url: "http://localhost:3100" }]);
  });

  test("lists applicants with their dated fit, says fit is a guide, and filters by status", async ({ page }) => {
    await mockApi(page, applicantsApi("RECRUITER"));
    await page.goto(`${HARNESS}?screen=applicants`);
    await expect(page.getByText(t("applicants.advisory"))).toBeVisible();
    await expect(page.getByText(t("applicants.count", { total: 5, new: 1 }))).toBeVisible();
    for (const name of ["Blerim Gashi", "Arta Krasniqi", "Drita Berisha", "Ilir Hoxha"]) await expect(openLink(page, name)).toBeVisible();
    // A withdrawn applicant shows only status and dates.
    await expect(openLink(page, t("applicants.withdrawnName"))).toBeVisible();
    await expect(openLink(page, "Arta Krasniqi")).toHaveAttribute("href", `/jobs/${JOB}/applications/${APP}`);

    await page.getByText(t("applicants.status.SHORTLISTED"), { exact: true }).first().click();
    await expect(openLink(page, "Drita Berisha")).toBeVisible();
    await expect(openLink(page, "Blerim Gashi")).toHaveCount(0);
  });

  test("says when nobody has applied yet", async ({ page }) => {
    await mockApi(page, applicantsApi("OWNER", { [`GET /companies/${COMPANY}/jobs/${JOB}/applications`]: () => okJson({ items: [] }) }));
    await page.goto(`${HARNESS}?screen=applicants`);
    await expect(page.getByText(t("applicants.empty"))).toBeVisible();
  });

  for (const role of ["VIEWER", "REVIEWER"]) {
    test(`keeps applicants from a ${role.toLowerCase()}, without asking the API`, async ({ page }) => {
      const requests = await mockApi(page, applicantsApi(role));
      await page.goto(`${HARNESS}?screen=applicants`);
      await expect(page.getByText(t("applicants.noPermission"))).toBeVisible();
      await page.goto(`${HARNESS}?screen=application`);
      await expect(page.getByText(t("applicants.noPermission"))).toBeVisible();
      await page.goto(`${HARNESS}?screen=edit`);
      await expect(page.getByRole("link", { name: t("applicants.tabApplicants") })).toHaveCount(0);
      expect(requests.filter((r) => r.path.includes("/applications"))).toEqual([]);
    });
  }

  test("shows what was shared and the dated fit, marks what is not shared, and shortlists", async ({ page }) => {
    const requests = await mockApi(page, applicantsApi("RECRUITER", { [`POST /companies/${COMPANY}/applications/${APP}/shortlist`]: () => okJson(detail({ status: "SHORTLISTED", shortlistedAt: LATER })) }));
    await page.goto(`${HARNESS}?screen=application`);
    await expect(page.getByRole("heading", { name: "Arta Krasniqi" })).toBeVisible();
    await expect(page.getByText(t("applicants.sharedOn", { date: "29 nëntor 2026" }))).toBeVisible();
    await expect(page.getByText("Zhvilluese · Dyqani Online")).toBeVisible();
    await expect(page.getByRole("link", { name: "arta@example.com" })).toHaveAttribute("href", "mailto:arta@example.com");
    await expect(page.getByRole("link", { name: "https://shop.example" })).toHaveAttribute("rel", "noopener noreferrer nofollow");
    // Location, education and verified skills are not shared; the React evidence and the location match were hidden since.
    await expect(page.getByText(t("applications.notShared"))).toHaveCount(3);
    await expect(page.getByText(t("applicants.hiddenSince"))).toHaveCount(2);
    await expect(page.getByText(t("applicants.fitTaken", { date: "29 nëntor 2026", version: "fit-v1" }))).toBeVisible();

    await page.getByRole("button", { name: t("applicants.shortlist") }).click();
    await expect(page.getByText(t("applicants.shortlisted"))).toBeVisible();
    expect(requests.filter((r) => r.method === "POST").map((r) => r.path)).toEqual([`/companies/${COMPANY}/applications/${APP}/shortlist`]);
    await expect(page.getByRole("button", { name: t("applicants.shortlist") })).toHaveCount(0);
    await expect(page.getByRole("button", { name: t("applicants.decline") })).toBeVisible();
  });

  test("asks before declining, and then offers no more actions", async ({ page }) => {
    const requests = await mockApi(page, applicantsApi("OWNER", { [`POST /companies/${COMPANY}/applications/${APP}/decline`]: () => okJson(detail({ status: "DECLINED", declinedAt: LATER })) }));
    await page.goto(`${HARNESS}?screen=application`);
    await page.getByRole("button", { name: t("applicants.decline") }).click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toContainText(t("applicants.declineBody"));
    await dialog.getByRole("button", { name: t("common.cancel") }).click();
    await expect(dialog).toBeHidden();
    expect(requests.some((r) => r.method === "POST")).toBe(false);

    await page.getByRole("button", { name: t("applicants.decline") }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: t("applicants.decline") }).click();
    await expect(page.getByText(t("applicants.declined"))).toBeVisible();
    await expect(page.getByText(t("applicants.final"))).toBeVisible();
    await expect(page.getByRole("button", { name: t("applicants.shortlist") })).toHaveCount(0);
  });

  test("shows a withdrawn application as status and dates only", async ({ page }) => {
    const withdrawn = { ...applicant({ status: "WITHDRAWN", name: null, fit: null, fitVersion: null, withdrawnAt: LATER }), shared: null, fitSnapshot: null };
    await mockApi(page, applicantsApi("ADMIN", { [`GET /companies/${COMPANY}/applications/${APP}`]: () => okJson(withdrawn) }));
    await page.goto(`${HARNESS}?screen=application`);
    await expect(page.getByText(t("applicants.withdrawn", { date: "29 nëntor 2026" }))).toBeVisible();
    await expect(page.getByText(t("applicants.sharedTitle"))).toHaveCount(0);
    await expect(page.getByRole("button", { name: t("applicants.decline") })).toHaveCount(0);
  });

  test("links each job to its applicants, and the job page to its applicants tab", async ({ page }) => {
    await mockApi(page, applicantsApi("RECRUITER"));
    await page.goto(`${HARNESS}?screen=list`);
    await expect(page.getByRole("link", { name: t("applicants.count", { total: 5, new: 1 }) })).toHaveAttribute("href", `/jobs/${JOB}/applications`);
    await page.goto(`${HARNESS}?screen=edit`);
    await expect(page.getByRole("link", { name: t("applicants.tabApplicants") })).toHaveAttribute("href", `/jobs/${JOB}/applications`);
  });

  test("fits a 360 px phone", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await mockApi(page, applicantsApi("RECRUITER"));
    for (const screen of ["applicants", "application"]) {
      await page.goto(`${HARNESS}?screen=${screen}`);
      await page.waitForLoadState("networkidle");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    }
  });
});

// Screenshots for review, only when asked: SCREENSHOT_DIR=<folder> pnpm test:e2e jobs
const SCREENSHOT_DIR = process.env.SCREENSHOT_DIR;
test.describe("job screenshots", () => {
  test.skip(!SCREENSHOT_DIR, "Set SCREENSHOT_DIR to take screenshots.");
  const screens = {
    list: { screen: "list", status: "PENDING", job: job() },
    new: { screen: "new", status: "UNVERIFIED", job: job() },
    draft: { screen: "edit", status: "UNVERIFIED", job: job() },
    open: { screen: "edit", status: "VERIFIED", job: job({ status: "OPEN", skills: [...required, { skillId: REACT, name: "React", isRequired: false, minimumLevel: "BEGINNER" }], publishedAt: NOW }) },
    applicants: { screen: "applicants", status: "VERIFIED", job: openJob },
    application: { screen: "application", status: "VERIFIED", job: openJob },
  } as const;
  for (const [name, setup] of Object.entries(screens)) {
    for (const [theme, width] of [["light", 1280], ["dark", 1280], ["light", 360]] as const) {
      test(`${name} ${theme} ${width}`, async ({ page }) => {
        await page.context().addCookies([
          { name: "sp-locale", value: "sq", url: "http://localhost:3100" },
          { name: "sp-theme", value: theme, url: "http://localhost:3100" },
        ]);
        await page.setViewportSize({ width, height: 900 });
        await mockApi(page, {
          ...jobsApi("OWNER", setup.status, { [`GET /companies/${COMPANY}/jobs/${JOB}`]: () => okJson(setup.job) }),
          [`GET /companies/${COMPANY}/jobs/${JOB}/applications`]: () => okJson({ items: applicants }),
          [`GET /companies/${COMPANY}/applications/${APP}`]: () => okJson(detail()),
        });
        await page.goto(`${HARNESS}?screen=${setup.screen}`);
        await page.waitForLoadState("networkidle");
        if (name === "new") {
          await page.getByLabel(t("jobs.fields.title")).fill("Zhvillues/e backend");
          await page.getByRole("button", { name: t("jobs.skills.add", { name: "SQL" }) }).click();
          await page.getByLabel(t("jobs.fields.title")).blur();
        }
        // Typing scrolls the page; a full-page shot taken scrolled draws the fixed sidebar mid-page.
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.screenshot({ path: `${SCREENSHOT_DIR}/jobs-${name}-${theme}-${width}.png`, fullPage: true });
      });
    }
  }
});
