import { expect, test, type Page, type Route } from "@playwright/test";
import { verifiedSkillLevel } from "@skillprove/shared";
import { createTranslator } from "@skillprove/shared/i18n";
import type { OwnProfile, ProfilePreview, SkillPassport } from "@skillprove/validation";

const t = createTranslator("sq");
const HARNESS = "/design-system/candidate";
const NOW = "2026-11-04T10:00:00.000Z";

const ownProfile = (overrides: Partial<OwnProfile> = {}): OwnProfile => ({
  id: "0f1e2d3c-4b5a-4968-8776-655443322110",
  fullName: "Arta Krasniqi",
  headline: "Analiste e të dhënave",
  biography: null,
  city: "Prishtinë",
  countryCode: "XK",
  phoneNumber: null,
  contactEmail: null,
  linkedinUrl: null,
  githubUrl: null,
  websiteUrl: null,
  interests: ["Të dhënat"],
  createdAt: NOW,
  updatedAt: NOW,
  availability: { status: "OPEN_TO_OFFERS", employmentTypes: [], workModes: ["REMOTE"], availableFrom: null, updatedAt: NOW },
  privacy: {
    visibility: "PRIVATE",
    isDiscoverable: false,
    showContactEmail: false,
    showPhoneNumber: false,
    showLocation: false,
    showExperience: false,
    showEducation: false,
    showVerifiedSkills: false,
    updatedAt: NOW,
  },
  experiences: [],
  education: [],
  certificates: [],
  portfolio: [],
  languages: [],
  ...overrides,
});

const skill = (id: string, name: string) => ({ id, slug: name.toLowerCase(), name });

const passport: SkillPassport = {
  verified: [
    {
      skill: skill("11111111-1111-4111-8111-111111111111", "SQL"),
      score: 72,
      confidence: 64,
      assessmentCount: 1,
      highestDifficulty: "INTERMEDIATE",
      lastVerifiedAt: NOW,
      evidenceStatus: "OUTDATED",
      formulaVersion: "v1",
      evidence: [{ evaluationId: "22222222-2222-4222-8222-222222222222", assessmentTitle: "Vlerësim SQL", completedAt: NOW, reviewStatus: "APPROVED", superseded: true }],
    },
  ],
  inAssessment: [
    {
      skill: skill("33333333-3333-4333-8333-333333333333", "Python"),
      attempts: [{ attemptId: "44444444-4444-4444-8444-444444444444", assessmentTitle: "Python bazë", stage: "AWAITING_EVALUATION", startedAt: NOW, submittedAt: NOW }],
    },
  ],
  selfReported: [
    { skill: skill("11111111-1111-4111-8111-111111111111", "SQL"), level: "EXPERT", yearsOfExperience: 4, updatedAt: NOW },
    { skill: skill("55555555-5555-4555-8555-555555555555", "Excel"), level: "ADVANCED", yearsOfExperience: null, updatedAt: NOW },
  ],
};

const preview = (profile: OwnProfile): ProfilePreview => ({
  visibility: profile.privacy.visibility,
  view: {
    id: profile.id,
    fullName: profile.fullName,
    headline: profile.headline,
    biography: profile.biography,
    interests: profile.interests,
    location: profile.privacy.showLocation ? { city: profile.city, countryCode: profile.countryCode } : null,
    contact: null,
    availability: { status: "OPEN_TO_OFFERS", employmentTypes: [], workModes: ["REMOTE"], availableFrom: null },
    languages: [],
    experiences: profile.privacy.showExperience ? [] : null,
    education: null,
    certificates: null,
    portfolio: [],
    selfReportedSkills: [],
    verifiedSkills: null,
  },
});

/** Answers API calls in the browser. Records requests so tests can check what was sent. */
async function mockApi(page: Page, handlers: Record<string, (route: Route, body: unknown) => unknown>) {
  const requests: { method: string; path: string; body: unknown }[] = [];
  await page.route("http://localhost:4100/api/v1/**", async (route) => {
    const request = route.request();
    const cors = { "access-control-allow-origin": "http://localhost:3100", "access-control-allow-headers": "Authorization, Content-Type, Accept", "access-control-allow-methods": "GET, POST, PUT, DELETE" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const path = new URL(request.url()).pathname.replace("/api/v1", "");
    const body: unknown = request.postData() ? JSON.parse(request.postData() ?? "null") : undefined;
    requests.push({ method: request.method(), path, body });
    const handler = handlers[`${request.method()} ${path}`];
    if (!handler) return route.fulfill({ status: 404, headers: cors, json: { success: false, error: { code: "NOT_FOUND", message: "Not found." } } });
    const result = (await handler(route, body)) as { status?: number; json: unknown } | undefined;
    if (result) await route.fulfill({ status: result.status ?? 200, headers: cors, json: result.json });
  });
  return requests;
}

const okJson = (data: unknown, status = 200) => ({ status, json: { success: true, data } });

async function hydrated(page: Page) {
  await page.waitForFunction(() => {
    const main = document.querySelector("#main");
    return main !== null && Object.keys(main).some((key) => key.startsWith("__react"));
  });
}

test.describe("signed-out access", () => {
  for (const path of ["/home", "/profile", "/skill-passport", "/profile/privacy", "/take"]) {
    test(`${path} is not shown without a session`, async ({ page }) => {
      const response = await page.goto(path);
      const url = page.url();
      // With Clerk keys this redirects to sign-in; without them the page says sign-in is unavailable.
      if (url.includes("/sign-in")) expect(url).toContain(`redirect_url=`);
      else await expect(page.getByTestId("auth-not-configured")).toBeVisible();
      expect(response?.status()).toBeLessThan(500);
    });
  }
});

test.describe("profile screens", () => {
  test("creates a profile, checking input before it is sent", async ({ page }) => {
    let created: OwnProfile | null = null;
    const requests = await mockApi(page, {
      "GET /me/profile": () => (created ? okJson(created) : { status: 404, json: { success: false, error: { code: "NOT_FOUND", message: "Not found." } } }),
      "POST /me/profile": (_route, body) => {
        created = ownProfile({ fullName: (body as { fullName: string }).fullName });
        return okJson(created, 201);
      },
    });
    await page.goto(HARNESS);
    await hydrated(page);
    await expect(page.getByRole("heading", { name: t("profile.createTitle") })).toBeVisible();

    await page.getByLabel(t("profile.linkedinUrl")).fill("javascript:alert(1)");
    await page.getByRole("button", { name: t("profile.createAction") }).click();
    await expect(page.getByLabel(t("profile.fullName"))).toHaveAccessibleDescription(t("validation.required"));
    await expect(page.getByLabel(t("profile.linkedinUrl"))).toHaveAccessibleDescription(t("validation.invalidUrl"));
    expect(requests.filter((r) => r.method === "POST")).toHaveLength(0);

    await page.getByLabel(t("profile.fullName")).fill("Arta Krasniqi");
    await page.getByLabel(t("profile.linkedinUrl")).fill("");
    await page.getByRole("button", { name: t("profile.createAction") }).click();
    await expect(page.getByRole("heading", { name: "Arta Krasniqi" })).toBeVisible();
    expect(requests.find((r) => r.method === "POST")?.body).toMatchObject({ fullName: "Arta Krasniqi", countryCode: "XK" });
    await expect(page.getByText(t("experiences.empty"))).toBeVisible();
    await expect(page.getByText(t("profile.photoUnavailable"))).toBeVisible();
  });

  test("edits and deletes entries from a keyboard menu, and still asks before deleting", async ({ page }) => {
    const requests = await mockApi(page, {
      "GET /me/profile": () =>
        okJson(ownProfile({ languages: [{ id: "11111111-1111-4111-8111-111111111111", languageCode: "en", proficiency: "C1", updatedAt: NOW }] })),
      "DELETE /me/profile/languages/11111111-1111-4111-8111-111111111111": () => okJson({ deleted: true }),
    });
    await page.goto(HARNESS);
    await hydrated(page);
    const language = t("languages.names.en");
    // Edit and Delete are no longer loose buttons on the row.
    await expect(page.getByRole("button", { name: `${t("common.delete")}: ${language}` })).toHaveCount(0);

    const menu = page.getByRole("button", { name: t("profile.moreActions", { title: language }) });
    await menu.focus();
    await page.keyboard.press("ArrowDown");
    await expect(page.getByRole("menuitem", { name: t("common.edit") })).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    const confirm = page.getByRole("alertdialog");
    await expect(confirm).toBeVisible();
    expect(requests.filter((r) => r.method === "DELETE")).toHaveLength(0);
    await confirm.getByRole("button", { name: t("common.delete") }).click();
    await expect.poll(() => requests.filter((r) => r.method === "DELETE").length).toBe(1);
  });

  test("validates experience dates and reports a conflicting edit", async ({ page }) => {
    const requests = await mockApi(page, {
      "GET /me/profile": () => okJson(ownProfile()),
      "POST /me/profile/experiences": () => ({ status: 409, json: { success: false, error: { code: "CONFLICT", message: "Changed elsewhere." } } }),
    });
    await page.goto(HARNESS);
    await hydrated(page);
    await page.getByRole("button", { name: t("experiences.add") }).click();
    const dialog = page.getByRole("dialog", { name: t("experiences.add") });
    await dialog.getByLabel(t("experiences.jobTitle")).fill("Analiste");
    await dialog.getByLabel(t("experiences.company")).fill("Kompania");
    await dialog.getByLabel(t("experiences.startDate")).fill("2022-01-01");
    await dialog.getByLabel(t("experiences.endDate")).fill("2021-01-01");
    await dialog.getByRole("button", { name: t("common.save") }).click();
    await expect(dialog.getByLabel(t("experiences.endDate"))).toHaveAccessibleDescription(t("validation.endBeforeStart"));
    expect(requests.filter((r) => r.method === "POST")).toHaveLength(0);

    await dialog.getByLabel(t("experiences.isCurrent")).check();
    await expect(dialog.getByLabel(t("experiences.endDate"))).toBeDisabled();
    await dialog.getByRole("button", { name: t("common.save") }).click();
    await expect(dialog.getByRole("alert")).toHaveText(t("errors.conflict"));
    expect(requests.find((r) => r.method === "POST")?.body).toMatchObject({ isCurrent: true, endDate: null });
  });

  test("shows field errors returned by the API", async ({ page }) => {
    await mockApi(page, {
      "GET /me/profile": () => okJson(ownProfile()),
      "POST /me/profile/languages": () => ({ status: 409, json: { success: false, error: { code: "CONFLICT", message: "Exists.", fields: { languageCode: "duplicate" } } } }),
    });
    await page.goto(HARNESS);
    await hydrated(page);
    await page.getByRole("button", { name: t("languages.add") }).click();
    const dialog = page.getByRole("dialog", { name: t("languages.add") });
    await dialog.getByLabel(t("languages.language")).selectOption("en");
    await dialog.getByLabel(t("languages.proficiency")).selectOption("C1");
    await dialog.getByRole("button", { name: t("common.save") }).click();
    await expect(dialog.getByLabel(t("languages.language"))).toHaveAccessibleDescription(t("validation.duplicate"));
  });
});

test.describe("skill passport", () => {
  test("keeps verified, in-assessment and self-reported skills apart", async ({ page }) => {
    await mockApi(page, { "GET /me/skill-passport": () => okJson(passport) });
    await page.goto(`${HARNESS}?screen=passport`);
    await hydrated(page);

    const verified = page.getByTestId("verified-skills");
    await expect(verified.getByText("SQL", { exact: true })).toBeVisible();
    await expect(verified.getByText(t("passport.scoreOutOf", { score: "72" }))).toBeVisible();
    await expect(verified.getByText(t("passport.outdated"))).toBeVisible();
    await expect(verified.getByText(t("passport.outdatedBody"))).toBeVisible();
    // Score 72 at confidence 64 is high enough to name a level.
    await expect(verified.getByText(t("passport.verifiedLevel"))).toBeVisible();
    await expect(verified.getByText(t("passport.levels.ADVANCED"))).toBeVisible();
    // Score 72 at confidence 64 earns silver, faded because the evidence is outdated.
    await expect(verified.getByRole("img", { name: `${t("medals.silver")}, ${t("passport.outdated")}` })).toBeVisible();
    // A verified result has no controls: it cannot be edited or removed by the candidate.
    await expect(verified.getByRole("button")).toHaveCount(0);

    await expect(page.getByTestId("skills-in-assessment").getByText(t("passport.stage.AWAITING_EVALUATION"))).toBeVisible();

    const selfReported = page.getByTestId("self-reported-skills");
    await expect(selfReported.getByText(t("passport.selfReported"), { exact: true })).toHaveCount(2);
    await expect(selfReported.getByText(t("passport.alsoVerified"))).toHaveCount(1);
    await expect(selfReported.getByText(t("passport.levels.EXPERT"))).toBeVisible();
    await expect(selfReported.getByRole("button", { name: `${t("common.edit")}: Excel` })).toBeVisible();
  });

  test("never offers a score field when editing a self-reported skill", async ({ page }) => {
    await mockApi(page, { "GET /me/skill-passport": () => okJson(passport) });
    await page.goto(`${HARNESS}?screen=passport`);
    await hydrated(page);
    await page.getByRole("button", { name: `${t("common.edit")}: SQL` }).click();
    const dialog = page.getByRole("dialog", { name: t("passport.editSkill") });
    await expect(dialog.getByLabel(t("passport.level"))).toBeVisible();
    await expect(dialog.getByLabel(t("passport.score"))).toHaveCount(0);
  });
});

test.describe("privacy settings", () => {
  test("saves the full choice with the version it edited, and previews the server's view", async ({ page }) => {
    let profile = ownProfile();
    const requests = await mockApi(page, {
      "GET /me/profile": () => okJson(profile),
      "GET /me/profile/preview": () => okJson(preview(profile)),
      "PUT /me/profile/privacy": (_route, body) => {
        // The extra expectedUpdatedAt key is dropped by the client's response schema.
        profile = ownProfile({ privacy: { ...profile.privacy, ...(body as Partial<OwnProfile["privacy"]>), updatedAt: "2026-11-04T11:00:00.000Z" } });
        return okJson(profile);
      },
    });
    await page.goto(`${HARNESS}?screen=privacy`);
    await hydrated(page);

    const previewCard = page.getByTestId("privacy-preview");
    await expect(previewCard.getByText(t("privacy.previewPrivate"))).toBeVisible();
    await expect(previewCard.getByText(t("common.hidden")).first()).toBeVisible();

    // The save bar appears only once something changed, and Discard puts the stored values back.
    const save = page.getByRole("button", { name: t("common.save") });
    await expect(save).toHaveCount(0);
    await page.getByRole("switch", { name: t("privacy.showPhoneNumber") }).check();
    await expect(page.getByText(t("privacy.unsaved"))).toBeVisible();
    await page.getByRole("button", { name: t("privacy.discard") }).click();
    await expect(page.getByRole("switch", { name: t("privacy.showPhoneNumber") })).not.toBeChecked();
    await expect(save).toHaveCount(0);
    expect(requests.filter((r) => r.method === "PUT")).toHaveLength(0);

    await page.getByRole("radio", { name: t("privacy.visibilities.VERIFIED_COMPANIES") }).check();
    await page.getByRole("switch", { name: t("privacy.showExperience") }).check();
    await save.click();
    await expect(page.getByText(t("privacy.saved"))).toBeVisible();

    const sent = requests.find((r) => r.method === "PUT")?.body;
    expect(sent).toMatchObject({ visibility: "VERIFIED_COMPANIES", showExperience: true, showContactEmail: false, expectedUpdatedAt: NOW });
    await expect(previewCard.getByText(t("privacy.previewPrivate"))).toHaveCount(0);
  });

  test("shows medals on the owner's profile, and to companies only when verified skills are shown", async ({ page }) => {
    let profile = ownProfile();
    const verifiedView = passport.verified.map(({ evidence: _evidence, formulaVersion: _formula, ...v }) => v);
    await mockApi(page, {
      "GET /me/profile": () => okJson(profile),
      "GET /me/skill-passport": () => okJson(passport),
      "GET /me/profile/preview": () => okJson({ ...preview(profile), view: { ...preview(profile).view, verifiedSkills: profile.privacy.showVerifiedSkills ? verifiedView : null } }),
    });
    const medal = { name: `${t("medals.silver")}, ${t("passport.outdated")}` };

    // The owner always sees their medals; the note says companies do not.
    await page.goto(HARNESS);
    await hydrated(page);
    await expect(page.getByTestId("profile-verified-skills").getByRole("img", medal)).toBeVisible();
    await expect(page.getByText(t("profile.verifiedHidden"))).toBeVisible();

    // The company view has no verified skills, so no medals.
    await page.goto(`${HARNESS}?screen=privacy`);
    await hydrated(page);
    await expect(page.getByTestId("privacy-preview").getByRole("img", medal)).toHaveCount(0);

    profile = ownProfile({ privacy: { ...profile.privacy, showVerifiedSkills: true } });
    await page.goto(`${HARNESS}?screen=privacy`);
    await hydrated(page);
    await expect(page.getByTestId("privacy-preview").getByRole("img", medal)).toBeVisible();
    await page.goto(HARNESS);
    await hydrated(page);
    await expect(page.getByTestId("profile-verified-skills")).toBeVisible();
    await expect(page.getByText(t("profile.verifiedHidden"))).toHaveCount(0);
  });

  test("candidate screens fit a phone without horizontal scrolling", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await mockApi(page, { "GET /me/profile": () => okJson(ownProfile()), "GET /me/profile/preview": () => okJson(preview(ownProfile())), "GET /me/skill-passport": () => okJson(passport) });
    for (const screen of ["", "?screen=passport", "?screen=privacy"]) {
      await page.goto(`${HARNESS}${screen}`);
      await hydrated(page);
      await page.waitForLoadState("networkidle");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    }
  });
});

test.describe("offline", () => {
  test("says so while offline instead of loading forever, and loads by itself once back online", async ({ page, context }) => {
    let calls = 0;
    await mockApi(page, {
      // The first load fails, so there is something to retry.
      "GET /me/skill-passport": () => (calls++ === 0 ? { status: 503, json: { success: false, error: { code: "SERVICE_UNAVAILABLE", message: "Down." } } } : okJson(passport)),
    });
    await page.goto(`${HARNESS}?screen=passport`);
    await hydrated(page);
    await expect(page.getByRole("button", { name: t("common.tryAgain") })).toBeVisible();

    await context.setOffline(true);
    await expect(page.getByText(t("errors.offline"))).toBeVisible();
    // Retrying offline waits instead of failing.
    await page.getByRole("button", { name: t("common.tryAgain") }).click();
    expect(calls).toBe(1);

    await context.setOffline(false);
    await expect(page.getByText(t("errors.offline"))).toHaveCount(0);
    await expect(page.getByText("SQL").first()).toBeVisible();
    expect(calls).toBe(2);
  });
});

test.describe("home", () => {
  const takeableItem = (overrides: Record<string, unknown>) => ({
    assessmentId: "66666666-6666-4666-8666-666666666666",
    versionId: "77777777-7777-4777-8777-777777777777",
    title: "JavaScript basics",
    description: null,
    language: "sq",
    difficulty: "BEGINNER",
    durationMinutes: 10,
    questionCount: 5,
    skills: [],
    maxAttempts: 3,
    attemptsUsed: 0,
    openAttemptId: null,
    ...overrides,
  });
  const steps = (items: unknown[]) => () => okJson({ items });

  test("greets by first name and shows real numbers, the Skill Passport, activity, completeness and the way to assessments", async ({ page }) => {
    const openAttemptId = "99999999-9999-4999-8999-999999999999";
    await mockApi(page, {
      "GET /me/profile": () => okJson(ownProfile()),
      "GET /me/skill-passport": () => okJson(passport),
      "GET /me/assessments": () =>
        okJson({ items: [takeableItem({}), takeableItem({ assessmentId: "88888888-8888-4888-8888-888888888888", title: "Pyetje SQL", attemptsUsed: 1, openAttemptId }), takeableItem({ assessmentId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", attemptsUsed: 3 })] }),
      "GET /me/next-steps": steps([{ kind: "continueAttempt", attemptId: openAttemptId, title: "Pyetje SQL" }, { kind: "finishProfile", item: "experience", percent: 56 }]),
    });
    await page.goto(`${HARNESS}?screen=home`);
    await hydrated(page);

    await expect(page.getByRole("heading", { level: 1, name: t("home.greeting", { name: "Arta" }) })).toBeVisible();
    // The attempt in progress is the first thing to do, with a way back into it.
    await expect(page.getByRole("link", { name: new RegExp(t("nextSteps.continueTitle")) })).toHaveAttribute("href", `/take/${openAttemptId}`);
    await expect(page.getByText(t("nextSteps.continueBody", { title: "Pyetje SQL" }))).toBeVisible();
    // Real numbers: one verified skill, 5 of 9 profile items (56%), one assessment that can be started.
    const stats = page.getByRole("region", { name: t("home.title") });
    await expect(stats.getByText(t("home.statVerified"))).toBeVisible();
    await expect(stats.getByText("56", { exact: false })).toBeVisible();
    await expect(stats.getByText(t("home.statAvailable"))).toBeVisible();
    // The Skill Passport row: score and the same level the Skill Passport shows.
    const level = verifiedSkillLevel(72, 64);
    await expect(page.getByText(`${t("passport.scoreOutOf", { score: "72" })} · ${level ? t(`passport.levels.${level}`) : t("passport.moreAssessmentsNeeded")}`)).toBeVisible();
    // Activity: only real events. The SQL result was corrected (superseded), so only the submitted Python attempt shows.
    await expect(page.getByText(t("home.activity.submitted", { title: "Python bazë" }))).toBeVisible();
    await expect(page.getByText(t("home.activity.verified", { title: "Vlerësim SQL" }))).toHaveCount(0);
    // Completeness points at the next missing item.
    await expect(page.getByRole("link", { name: t("completeness.items.experience"), exact: true })).toHaveAttribute("href", "/profile");
    await expect(page.getByText(t("home.availableOne"))).toBeVisible();
  });

  test("welcomes a new candidate with empty states and asks for a profile first", async ({ page }) => {
    await mockApi(page, {
      "GET /me/profile": () => ({ status: 404, json: { success: false, error: { code: "NOT_FOUND", message: "No profile." } } }),
      "GET /me/skill-passport": () => okJson({ verified: [], inAssessment: [], selfReported: [] }),
      "GET /me/assessments": () => okJson({ items: [] }),
      "GET /me/next-steps": steps([{ kind: "finishProfile", item: "profile", percent: 0 }]),
    });
    await page.goto(`${HARNESS}?screen=home`);
    await hydrated(page);
    await expect(page.getByRole("heading", { level: 1, name: t("home.greetingNoName") })).toBeVisible();
    await expect(page.getByText(t("nextSteps.welcomeTitle"))).toBeVisible();
    await expect(page.getByText(t("nextSteps.welcomeBody"))).toBeVisible();
    await expect(page.getByText(t("home.passportEmpty"))).toBeVisible();
    await expect(page.getByText(t("home.activityEmpty"))).toBeVisible();
    // The welcome and the completeness card both lead to the profile ("Create profile").
    for (const link of await page.getByRole("link", { name: t("completeness.items.profile"), exact: true }).all()) await expect(link).toHaveAttribute("href", "/profile");
    await expect(page.getByText(t("home.takeEmpty"))).toBeVisible();
  });

  test("keeps the other cards working when one request fails, and retries it", async ({ page }) => {
    let passportCalls = 0;
    await mockApi(page, {
      "GET /me/profile": () => okJson(ownProfile()),
      "GET /me/skill-passport": () => (passportCalls++ === 0 ? { status: 503, json: { success: false, error: { code: "SERVICE_UNAVAILABLE", message: "Down." } } } : okJson(passport)),
      "GET /me/assessments": () => okJson({ items: [takeableItem({})] }),
      "GET /me/next-steps": steps([]),
    });
    await page.goto(`${HARNESS}?screen=home`);
    await hydrated(page);
    await expect(page.getByText(t("home.availableOne"))).toBeVisible();
    const retry = page.getByRole("button", { name: t("common.tryAgain") }).first();
    await expect(retry).toBeVisible();
    await retry.click();
    await expect(page.getByText(t("home.activity.submitted", { title: "Python bazë" }))).toBeVisible();
  });

  test("fits a 360 px phone without horizontal scrolling", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await mockApi(page, {
      "GET /me/profile": () => okJson(ownProfile()),
      "GET /me/skill-passport": () => okJson(passport),
      "GET /me/assessments": () => okJson({ items: [takeableItem({ openAttemptId: "99999999-9999-4999-8999-999999999999", attemptsUsed: 1 })] }),
      "GET /me/next-steps": steps(everyStep),
    });
    await page.goto(`${HARNESS}?screen=home`);
    await hydrated(page);
    await page.waitForLoadState("networkidle");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  });
});

const everyStep = [
  { kind: "continueAttempt", attemptId: "99999999-9999-4999-8999-999999999999", title: "Pyetje SQL" },
  { kind: "applicationUpdate", notificationId: "a1111111-1111-4111-8111-111111111111", applicationId: "a2222222-2222-4222-8222-222222222222", status: "SHORTLISTED" },
  { kind: "companyInvitations", count: 2 },
  { kind: "finishProfile", item: "experience", percent: 56 },
  { kind: "jobFit", jobId: "a3333333-3333-4333-8333-333333333333", title: "Zhvillues/e backend", companyName: "Teknika", fit: 82 },
  { kind: "raiseFit", assessmentId: "a4444444-4444-4444-8444-444444444444", assessmentTitle: "SQL në praktikë", skillName: "SQL", gain: 12, jobId: "a3333333-3333-4333-8333-333333333333", jobTitle: "Zhvillues/e backend" },
];
const homeBasics = {
  "GET /me/profile": () => okJson(ownProfile()),
  "GET /me/skill-passport": () => okJson(passport),
  "GET /me/assessments": () => okJson({ items: [] }),
};

test.describe("what to do next", () => {
  test("lists every kind of item, links those with a page here and points jobs and applications to the app", async ({ page }) => {
    const requests = await mockApi(page, {
      ...homeBasics,
      "GET /me/next-steps": () => okJson({ items: everyStep }),
      "POST /me/notifications/a1111111-1111-4111-8111-111111111111/read": () => okJson({ id: "a1111111-1111-4111-8111-111111111111", message: "applicationShortlisted", target: null, readAt: NOW, createdAt: NOW }),
    });
    await page.goto(`${HARNESS}?screen=home`);
    await hydrated(page);
    await expect(page.getByRole("heading", { name: t("nextSteps.title") })).toBeVisible();
    await expect(page.getByRole("link", { name: new RegExp(t("nextSteps.continueTitle")) })).toHaveAttribute("href", "/take/99999999-9999-4999-8999-999999999999");
    await expect(page.getByRole("link", { name: new RegExp(t("nextSteps.invitationsTitle", { count: 2 })) })).toHaveAttribute("href", "/company");
    await expect(page.getByRole("link", { name: new RegExp(t("nextSteps.profileTitle", { percent: 56 })) })).toHaveAttribute("href", "/profile");
    await expect(page.getByRole("link", { name: new RegExp(t("nextSteps.raiseTitle", { gain: 12 })) })).toHaveAttribute("href", "/take");
    await expect(page.getByText(t("nextSteps.raiseBody", { assessment: "SQL në praktikë", skill: "SQL", job: "Zhvillues/e backend" }))).toBeVisible();
    // Jobs and applications live in the app: no link, a note instead.
    await expect(page.getByText(t("nextSteps.jobFitBodyWeb", { company: "Teknika", fit: 82 }))).toBeVisible();
    await expect(page.getByRole("link").filter({ hasText: t("nextSteps.jobFitBodyWeb", { company: "Teknika", fit: 82 }) })).toHaveCount(0);
    await expect(page.getByText(t("nextSteps.shortlistedTitle"))).toBeVisible();
    await page.getByRole("button", { name: t("notificationCenter.markRead") }).click();
    await expect.poll(() => requests.some((r) => r.method === "POST" && r.path === "/me/notifications/a1111111-1111-4111-8111-111111111111/read")).toBe(true);
  });

  test("says when there is nothing to do", async ({ page }) => {
    await mockApi(page, { ...homeBasics, "GET /me/next-steps": () => okJson({ items: [] }) });
    await page.goto(`${HARNESS}?screen=home`);
    await hydrated(page);
    await expect(page.getByText(t("nextSteps.emptyTitle"))).toBeVisible();
    await expect(page.getByText(t("nextSteps.emptyBodyWeb"))).toBeVisible();
  });

  test("keeps the rest of Home working when the list cannot load", async ({ page }) => {
    await mockApi(page, { ...homeBasics, "GET /me/next-steps": () => ({ status: 503, json: { success: false, error: { code: "SERVICE_UNAVAILABLE", message: "Down." } } }) });
    await page.goto(`${HARNESS}?screen=home`);
    await hydrated(page);
    await expect(page.getByText(t("errors.loadFailed"))).toBeVisible();
    await expect(page.getByText(t("home.passportTitle"))).toBeVisible();
  });
});

// Screenshots for review, only when asked: SCREENSHOT_DIR=<folder> pnpm exec playwright test candidate.spec.ts -g "home screenshots"
const SCREENSHOT_DIR = process.env.SCREENSHOT_DIR;
test.describe("home screenshots", () => {
  test.skip(!SCREENSHOT_DIR, "Set SCREENSHOT_DIR to take screenshots.");
  const screens = {
    list: { items: everyStep, profile: () => okJson(ownProfile()) },
    welcome: { items: [{ kind: "finishProfile", item: "profile", percent: 0 }], profile: () => ({ status: 404, json: { success: false, error: { code: "NOT_FOUND", message: "No profile." } } }) },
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
          "GET /me/profile": setup.profile,
          "GET /me/skill-passport": () => okJson(name === "welcome" ? { verified: [], inAssessment: [], selfReported: [] } : passport),
          "GET /me/assessments": () => okJson({ items: [] }),
          "GET /me/next-steps": () => okJson({ items: setup.items }),
        });
        await page.goto(`${HARNESS}?screen=home`);
        await hydrated(page);
        await page.waitForLoadState("networkidle");
        await page.screenshot({ path: `${SCREENSHOT_DIR}/home-${name}-${theme}-${width}.png`, fullPage: true });
      });
    }
  }
});

test.describe("assessments to take", () => {
  const choices = [
    { id: "A", text: "3" },
    { id: "B", text: "4" },
    { id: "C", text: "5" },
  ];
  const result = (attemptId: string, overrides: Record<string, unknown>) => ({
    attemptId,
    state: "scored",
    submittedAt: NOW,
    scoredAt: NOW,
    questionCount: 3,
    percent: 67,
    skills: [
      { skillId: "11111111-1111-4111-8111-111111111111", name: "SQL", questionCount: 2, answeredCount: 2, percent: 100 },
      { skillId: "99999999-9999-4999-8999-999999999999", name: "JavaScript", questionCount: 1, answeredCount: 0, percent: 0 },
    ],
    ...overrides,
  });
  const attempt = (overrides: Record<string, unknown>) => ({
    id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    assessmentId: "66666666-6666-4666-8666-666666666666",
    title: "JavaScript basics",
    instructions: null,
    language: "sq",
    difficulty: "BEGINNER",
    status: "IN_PROGRESS",
    attemptNumber: 1,
    maxAttempts: 3,
    startedAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
    submittedAt: null,
    questions: [
      { id: "dddddddd-dddd-4ddd-8ddd-ddddddddddd1", position: 1, kind: "multiple_choice", prompt: "Cili është rezultati i 2 + 2?", choices },
      { id: "dddddddd-dddd-4ddd-8ddd-ddddddddddd2", position: 2, kind: "true_false", prompt: "JavaScript është i njëjtë me Java." },
      { id: "dddddddd-dddd-4ddd-8ddd-ddddddddddd3", position: 3, kind: "multiple_select", prompt: "Cilat janë numra çift?", choices },
    ],
    ...overrides,
  });
  const item = (overrides: Record<string, unknown>) => ({
    assessmentId: "66666666-6666-4666-8666-666666666666",
    versionId: "77777777-7777-4777-8777-777777777777",
    title: "JavaScript basics",
    description: "Variables, types, arrays and functions.",
    language: "en",
    difficulty: "BEGINNER",
    durationMinutes: 10,
    questionCount: 5,
    skills: [{ skillId: "11111111-1111-4111-8111-111111111111", name: "JavaScript" }],
    maxAttempts: 3,
    attemptsUsed: 0,
    openAttemptId: null,
    ...overrides,
  });

  test("lists each assessment with its details and whether it can be taken", async ({ page }) => {
    await mockApi(page, {
      "GET /me/assessments": () =>
        okJson({
          items: [
            item({}),
            item({ assessmentId: "88888888-8888-4888-8888-888888888888", title: "Pyetje SQL", attemptsUsed: 1, openAttemptId: "99999999-9999-4999-8999-999999999999" }),
            item({ assessmentId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", title: "React", durationMinutes: null, attemptsUsed: 2, maxAttempts: 2 }),
          ],
        }),
    });
    await page.goto(`${HARNESS}?screen=take`);
    await hydrated(page);

    const card = (title: string) => page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: title }) });
    await expect(card("JavaScript basics").getByText(t("passport.difficulty.BEGINNER"))).toBeVisible();
    await expect(card("JavaScript basics").getByText("JavaScript", { exact: true })).toBeVisible();
    await expect(card("JavaScript basics").getByText(t("take.attempts", { used: 0, max: 3 }), { exact: false })).toBeVisible();
    await expect(card("Pyetje SQL").getByText(t("take.inProgress"))).toBeVisible();
    await expect(card("React").getByText(t("take.noAttemptsLeft"))).toBeVisible();
    await expect(card("React").getByText(t("take.noTimeLimit"), { exact: false })).toBeVisible();
    // An open attempt continues, a used-up assessment offers nothing.
    await expect(card("Pyetje SQL").getByRole("button", { name: new RegExp(t("take.continue")) })).toBeVisible();
    await expect(card("React").getByRole("button")).toHaveCount(0);
  });

  test("asks before starting, then starts the attempt", async ({ page }) => {
    const attemptId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
    const requests = await mockApi(page, {
      "GET /me/assessments": () => okJson({ items: [item({})] }),
      "POST /me/assessments/66666666-6666-4666-8666-666666666666/attempts": () => ({ status: 201, json: { success: true, data: attempt({ id: attemptId }) } }),
    });
    await page.goto(`${HARNESS}?screen=take`);
    await hydrated(page);
    await page.getByRole("button", { name: `${t("take.start")}: JavaScript basics` }).click();

    const dialog = page.getByRole("dialog", { name: t("take.confirmTitle") });
    await expect(dialog.getByText(t("take.confirmBody", { max: 3 }))).toBeVisible();
    await expect(dialog.getByText(t("take.confirmDuration", { minutes: 10 }))).toBeVisible();
    await expect(dialog.getByText(t("take.confirmKeepsRunning"))).toBeVisible();
    // Cancelling starts nothing.
    await dialog.getByRole("button", { name: t("common.cancel") }).click();
    expect(requests.some((r) => r.method === "POST")).toBe(false);

    await page.getByRole("button", { name: `${t("take.start")}: JavaScript basics` }).click();
    // The attempt page needs a real session, so only the navigation to it is checked.
    const opened = page.waitForRequest((request) => new URL(request.url()).pathname === `/take/${attemptId}`);
    await dialog.getByRole("button", { name: t("take.start"), exact: true }).click();
    await opened;
    expect(requests.filter((r) => r.method === "POST")).toHaveLength(1);
  });

  test("takes an attempt one question at a time and submits with a warning", async ({ page }) => {
    const id = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
    const requests = await mockApi(page, {
      [`GET /me/attempts/${id}`]: () => okJson(attempt({ id })),
      [`POST /me/attempts/${id}/submit`]: () => okJson(attempt({ id, status: "SUBMITTED", submittedAt: new Date().toISOString() })),
      [`GET /me/attempts/${id}/result`]: () => okJson(result(id, { state: "pending", scoredAt: null, percent: null, skills: [] })),
    });
    await page.goto(`${HARNESS}?screen=attempt&id=${id}`);
    await hydrated(page);

    await expect(page.getByRole("timer")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Cili është rezultati i 2 + 2?" })).toBeVisible();
    await page.getByLabel("4", { exact: true }).check();
    await page.getByRole("button", { name: t("take.next") }).click();
    await page.getByLabel(t("take.answerFalse")).check();
    await page.getByRole("button", { name: t("take.next") }).click();
    // Answers survive a reload: they are kept in the browser until submit.
    await page.reload();
    await hydrated(page);
    await page.getByRole("button", { name: t("take.next") }).click();
    await expect(page.getByLabel(t("take.answerFalse"))).toBeChecked();
    await page.getByRole("button", { name: t("take.next") }).click();
    await page.getByRole("button", { name: t("take.review") }).click();

    const rows = page.getByRole("main").getByRole("listitem");
    await expect(rows.nth(0).getByText(t("take.answered"))).toBeVisible();
    await expect(rows.nth(2).getByText(t("take.notAnswered"))).toBeVisible();
    await page.getByRole("button", { name: t("take.submit") }).click();
    const dialog = page.getByRole("dialog", { name: t("take.submitConfirmTitle") });
    await expect(dialog.getByText(t("take.submitUnanswered", { count: 1 }))).toBeVisible();
    await dialog.getByRole("button", { name: t("take.submit") }).click();

    await expect(page.getByText(t("take.calculating"))).toBeVisible();
    const submit = requests.find((r) => r.method === "POST");
    expect(submit?.body).toEqual({ answers: { "dddddddd-dddd-4ddd-8ddd-ddddddddddd1": "B", "dddddddd-dddd-4ddd-8ddd-ddddddddddd2": false } });
    expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("sp-attempt-answers.")))).toEqual([]);
  });

  test("submits by itself when the time is up", async ({ page }) => {
    const id = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
    const requests = await mockApi(page, {
      [`GET /me/attempts/${id}`]: () => okJson(attempt({ id, expiresAt: new Date(Date.now() + 2000).toISOString() })),
      [`POST /me/attempts/${id}/submit`]: () => okJson(attempt({ id, status: "SUBMITTED", submittedAt: new Date().toISOString() })),
      [`GET /me/attempts/${id}/result`]: () => okJson(result(id, { state: "pending", scoredAt: null, percent: null, skills: [] })),
    });
    await page.goto(`${HARNESS}?screen=attempt&id=${id}`);
    await hydrated(page);
    await expect(page.getByText(t("take.calculating"))).toBeVisible({ timeout: 10_000 });
    expect(requests.filter((r) => r.method === "POST")).toHaveLength(1);
  });

  test("shows the result once scored: overall, per skill and Passport level, never which answers were right", async ({ page }) => {
    const id = "f0f0f0f0-f0f0-4f0f-8f0f-f0f0f0f0f0f0";
    let polls = 0;
    await mockApi(page, {
      [`GET /me/attempts/${id}`]: () => okJson(attempt({ id, status: "SUBMITTED", submittedAt: NOW })),
      // Pending first, then scored: the screen polls.
      [`GET /me/attempts/${id}/result`]: () => okJson(polls++ === 0 ? result(id, { state: "pending", scoredAt: null, percent: null, skills: [] }) : result(id, {})),
      "GET /me/skill-passport": () => okJson(passport),
    });
    await page.goto(`${HARNESS}?screen=attempt&id=${id}`);
    await hydrated(page);
    await expect(page.getByText(t("take.calculating"))).toBeVisible();

    await expect(page.getByText(t("take.overall"))).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText("67%")).toBeVisible();
    const sql = page.getByRole("main").getByRole("listitem").filter({ has: page.getByRole("heading", { name: "SQL" }) });
    await expect(sql.getByText("100%")).toBeVisible();
    const level = verifiedSkillLevel(72, 64);
    await expect(sql.getByText(level ? t(`passport.levels.${level}`) : t("passport.moreAssessmentsNeeded"))).toBeVisible();
    // A skill with no verified score shows no level row.
    const js = page.getByRole("main").getByRole("listitem").filter({ has: page.getByRole("heading", { name: "JavaScript" }) });
    await expect(js.getByText(t("take.passportLevel"))).toHaveCount(0);
    // Questions and choices are not repeated here.
    await expect(page.getByText("Cili është rezultati i 2 + 2?")).toHaveCount(0);
    await expect(page.getByRole("link", { name: t("take.openPassport") })).toHaveAttribute("href", "/skill-passport");
  });

  test("says when a result could not be calculated", async ({ page }) => {
    const id = "f1f1f1f1-f1f1-4f1f-8f1f-f1f1f1f1f1f1";
    await mockApi(page, {
      [`GET /me/attempts/${id}`]: () => okJson(attempt({ id, status: "SUBMITTED", submittedAt: NOW })),
      [`GET /me/attempts/${id}/result`]: () => okJson(result(id, { state: "failed", scoredAt: null, percent: null, skills: [] })),
    });
    await page.goto(`${HARNESS}?screen=attempt&id=${id}`);
    await hydrated(page);
    await expect(page.getByText(t("take.failedTitle"))).toBeVisible();
    await expect(page.getByText(t("take.failedBody"))).toBeVisible();
  });

  // Milestone 13, slice 3: written questions.
  const SHORT = "dddddddd-dddd-4ddd-8ddd-ddddddddddd4";
  const SCENARIO = "dddddddd-dddd-4ddd-8ddd-ddddddddddd5";
  const writtenAttempt = (id: string, overrides: Record<string, unknown> = {}) =>
    attempt({
      id,
      questions: [
        { id: "dddddddd-dddd-4ddd-8ddd-ddddddddddd2", position: 1, kind: "true_false", prompt: "JavaScript është i njëjtë me Java." },
        { id: SHORT, position: 2, kind: "short_answer", prompt: "Çfarë bën një indeks në bazë të dhënash?", maxChars: 1500 },
        { id: SCENARIO, position: 3, kind: "scenario", scenario: "Një klient shkruan se porosia është vonuar një javë.", prompt: "Shkruaj përgjigjen që do t'i dërgoje.", maxChars: 4000 },
      ],
      ...overrides,
    });

  test("says before starting that reviewers at the company read written answers", async ({ page }) => {
    await mockApi(page, { "GET /me/assessments": () => okJson({ items: [item({ writtenQuestionCount: 2, ownerCompanyName: "Teknika" })] }) });
    await page.goto(`${HARNESS}?screen=take`);
    await hydrated(page);
    await page.getByRole("button", { name: `${t("take.start")}: JavaScript basics` }).click();
    await expect(page.getByRole("dialog").getByText(t("take.writtenNotice", { company: "Teknika" }))).toBeVisible();
  });

  test("takes written questions: counter, draft kept on reload, a warning for the empty one, then awaiting review", async ({ page }) => {
    const id = "c2c2c2c2-c2c2-4c2c-8c2c-c2c2c2c2c2c2";
    const requests = await mockApi(page, {
      [`GET /me/attempts/${id}`]: () => okJson(writtenAttempt(id)),
      [`POST /me/attempts/${id}/submit`]: () => okJson(writtenAttempt(id, { status: "SUBMITTED", submittedAt: new Date().toISOString(), questions: [] })),
      [`GET /me/attempts/${id}/result`]: () =>
        okJson(result(id, { state: "awaitingReview", scoredAt: null, percent: null, skills: [], written: { questionCount: 2, answeredCount: 1 }, companyName: "Teknika" })),
      "GET /me/skill-passport": () => okJson(passport),
    });
    await page.goto(`${HARNESS}?screen=attempt&id=${id}`);
    await hydrated(page);
    await page.getByLabel(t("take.answerFalse")).check();
    await page.getByRole("button", { name: t("take.next") }).click();
    await page.getByRole("button", { name: t("take.next") }).click();

    // The scenario, the task and a box that counts as the server does.
    await expect(page.getByText(t("take.writtenScenario"))).toBeVisible();
    const box = page.getByLabel(t("take.writtenLabel"));
    const answer = "Më vjen keq për vonesën.\nPorosia niset nesër.";
    await box.fill(`  ${answer}  `);
    // Counted after cleaning: the spaces around the answer do not count. The number format is the browser's.
    const counter = page.getByTestId("written-counter");
    await expect(counter).toHaveText(new RegExp(`^${answer.length} nga 4\\D?000$`));
    await expect(box).toHaveAttribute("maxlength", "4000");
    await expect(page.getByText(t("take.draftSaved"))).toBeVisible();

    // The draft survives a reload.
    await page.reload();
    await hydrated(page);
    await page.getByRole("button", { name: t("take.next") }).click();
    await page.getByRole("button", { name: t("take.next") }).click();
    await expect(page.getByLabel(t("take.writtenLabel"))).toHaveValue(`  ${answer}  `);
    await expect(page.getByText(t("take.answeredProgress", { answered: 2, total: 3 }))).toBeVisible();

    await page.getByRole("button", { name: t("take.review") }).click();
    await page.getByRole("button", { name: t("take.submit") }).click();
    const dialog = page.getByRole("dialog", { name: t("take.submitConfirmTitle") });
    await expect(dialog.getByText(t("take.submitUnansweredWritten", { count: 1 }))).toBeVisible();
    await expect(dialog.getByText(t("take.submitUnanswered", { count: 1 }))).toHaveCount(0);
    await dialog.getByRole("button", { name: t("take.submit") }).click();

    await expect(page.getByText(t("take.awaitingReviewTitle"))).toBeVisible();
    await expect(page.getByText(t("take.awaitingReviewBody"))).toBeVisible();
    await expect(page.getByText(t("take.awaitingReviewInvitation", { company: "Teknika" }))).toBeVisible();
    await expect(page.getByText(t("take.awaitingReviewPassport"))).toBeVisible();
    await expect(page.getByText(t("take.overall"))).toHaveCount(0);
    const submit = requests.find((r) => r.method === "POST");
    expect(submit?.body).toEqual({ answers: { "dddddddd-dddd-4ddd-8ddd-ddddddddddd2": false, [SCENARIO]: `  ${answer}  ` } });
    // The draft is deleted after submit.
    expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("sp-attempt-answers.")))).toEqual([]);
  });

  test("fits a written question on a 360 px screen without sideways scrolling", async ({ page }) => {
    const id = "c3c3c3c3-c3c3-4c3c-8c3c-c3c3c3c3c3c3";
    await page.setViewportSize({ width: 360, height: 780 });
    await mockApi(page, { [`GET /me/attempts/${id}`]: () => okJson(writtenAttempt(id)) });
    await page.goto(`${HARNESS}?screen=attempt&id=${id}`);
    await hydrated(page);
    await page.getByRole("button", { name: t("take.next") }).click();
    await page.getByRole("button", { name: t("take.next") }).click();
    await page.getByLabel(t("take.writtenLabel")).fill("Një përgjigje e gjatë. ".repeat(40));
    await expect(page.getByText(t("take.writtenScenario"))).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    if (SCREENSHOT_DIR) await page.screenshot({ path: `${SCREENSHOT_DIR}/take-written-360.png`, fullPage: true });
  });

  test("says so when there is nothing to take", async ({ page }) => {
    await mockApi(page, { "GET /me/assessments": () => okJson({ items: [] }) });
    await page.goto(`${HARNESS}?screen=take`);
    await hydrated(page);
    await expect(page.getByText(t("take.empty"))).toBeVisible();
  });
});

test.describe("profile tabs", () => {
  for (const [screen, current] of [["profile", "nav.profile"], ["privacy", "nav.privacy"], ["account", "nav.accountTab"]] as const) {
    test(`${screen} marks its own tab and links to the other two`, async ({ page }) => {
      await page.goto(`${HARNESS}?screen=${screen}`);
      const tabs = page.getByRole("navigation", { name: t("nav.profileSections") });
      await expect(tabs.getByRole("link", { name: t(current) })).toHaveAttribute("aria-current", "page");
      await expect(tabs.locator('[aria-current="page"]')).toHaveCount(1);
      await expect(tabs.getByRole("link", { name: t("nav.profile") })).toHaveAttribute("href", "/profile");
      await expect(tabs.getByRole("link", { name: t("nav.privacy") })).toHaveAttribute("href", "/profile/privacy");
      await expect(tabs.getByRole("link", { name: t("nav.accountTab") })).toHaveAttribute("href", "/profile/account");
    });
  }
});

test.describe("account and settings", () => {
  const me = { id: "5a4b3c2d-1e0f-4a9b-8c7d-6e5f4a3b2c1d", email: "arta@example.com", status: "ACTIVE", locale: "sq", hasCandidateProfile: true, isPlatformAdmin: false, companies: [] };

  test("shows the account from the API and changes theme and language in place", async ({ page }) => {
    await mockApi(page, { "GET /me": () => okJson(me) });
    await page.goto(`${HARNESS}?screen=account`);
    await hydrated(page);
    const settings = page.getByTestId("account-settings");
    await expect(settings.getByRole("heading", { name: "Arta Krasniqi" })).toBeVisible();
    await expect(settings.getByText(t("account.emailVerified"))).toBeVisible();
    await expect(settings.getByText(t("account.userStatus.ACTIVE")).first()).toBeVisible();
    await expect(settings.getByRole("link", { name: new RegExp(t("account.manageSecurity")) })).toHaveAttribute("target", "_blank");
    await expect(settings.getByRole("link", { name: t("account.goToProfile") })).toHaveAttribute("href", "/profile");

    await settings.getByRole("radio", { name: t("theme.dark") }).check();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    expect((await page.context().cookies()).find((c) => c.name === "sp-theme")?.value).toBe("dark");

    await // The language reloads the page in English, so click rather than check (which waits for the old radio).
    await settings.getByRole("radio", { name: "English" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Account and settings" })).toBeVisible();
  });

  test("says when the API does not confirm the account", async ({ page }) => {
    await mockApi(page, { "GET /me": () => ({ status: 500, json: { success: false, error: { code: "INTERNAL_ERROR", message: "Down." } } }) });
    await page.goto(`${HARNESS}?screen=account`);
    await expect(page.getByText(t("account.loadFailed"))).toBeVisible();
  });
});

test.describe("notifications", () => {
  const COMPANY = "66666666-6666-4666-8666-666666666666";
  const JOB = "77777777-7777-4777-8777-777777777777";
  const APPLICATION = "88888888-8888-4888-8888-888888888888";
  const ids = ["a1111111-1111-4111-8111-111111111111", "a2222222-2222-4222-8222-222222222222", "a3333333-3333-4333-8333-333333333333", "a4444444-4444-4444-8444-444444444444"] as const;
  const items = [
    { id: ids[0], message: "applicationReceived", target: { kind: "applicant", companyId: COMPANY, jobPostId: JOB, applicationId: APPLICATION }, readAt: null, createdAt: NOW },
    { id: ids[1], message: "applicationShortlisted", target: { kind: "myApplication", jobPostId: JOB, applicationId: APPLICATION }, readAt: null, createdAt: NOW },
    { id: ids[2], message: "companyVerified", target: { kind: "companyVerification", companyId: COMPANY }, readAt: NOW, createdAt: NOW },
    { id: ids[3], message: null, target: null, readAt: null, createdAt: NOW },
  ];
  const list = (unreadCount = 3) => okJson({ items, nextCursor: null, unreadCount });

  test("shows the unread count, each message with no raw keys, and marks one or all read", async ({ page }) => {
    const requests = await mockApi(page, {
      "GET /me/notifications": () => list(),
      [`POST /me/notifications/${ids[1]}/read`]: () => okJson({ ...items[1], readAt: NOW }),
      "POST /me/notifications/read-all": () => okJson({ unreadCount: 0 }),
    });
    await page.goto(`${HARNESS}?screen=notifications`);
    await hydrated(page);

    await expect(page.getByRole("link", { name: t("notificationCenter.openUnread", { count: 3 }) })).toBeVisible();
    for (const key of ["notifications.applicationReceived", "notifications.applicationShortlisted", "notifications.companyVerified", "notifications.generic"] as const) {
      await expect(page.getByText(t(key))).toBeVisible();
    }
    await expect(page.getByText(t("notificationCenter.seeInApp"))).toBeVisible();
    await expect(page.locator("#main")).not.toContainText("notifications.");

    // The candidate's own application has no page on the website: it is marked read on its own.
    await page.getByRole("button", { name: t("notificationCenter.markRead") }).first().click();
    await expect.poll(() => requests.some((r) => r.method === "POST" && r.path === `/me/notifications/${ids[1]}/read`)).toBe(true);

    await page.getByRole("button", { name: t("notificationCenter.markAllRead") }).click();
    await expect.poll(() => requests.some((r) => r.method === "POST" && r.path === "/me/notifications/read-all")).toBe(true);
  });

  test("opens a new application on its job, switching to the job's company and marking it read", async ({ page }) => {
    const requests = await mockApi(page, { "GET /me/notifications": () => list(), [`POST /me/notifications/${ids[0]}/read`]: () => okJson({ ...items[0], readAt: NOW }) });
    await page.goto(`${HARNESS}?screen=notifications`);
    await hydrated(page);
    await page.getByRole("button", { name: new RegExp(t("notifications.applicationReceived")) }).click();
    await expect.poll(() => decodeURIComponent(page.url())).toContain(`/jobs/${JOB}`);
    expect(requests.some((r) => r.method === "POST" && r.path === `/me/notifications/${ids[0]}/read`)).toBe(true);
    expect(await page.evaluate(() => window.localStorage.getItem("skillprove.company"))).toBe(COMPANY);
  });

  test("says when there are none, and the bell then shows no number", async ({ page }) => {
    await mockApi(page, { "GET /me/notifications": () => okJson({ items: [], nextCursor: null, unreadCount: 0 }) });
    await page.goto(`${HARNESS}?screen=notifications`);
    await hydrated(page);
    await expect(page.getByText(t("notificationCenter.empty"))).toBeVisible();
    await expect(page.getByRole("link", { name: t("notificationCenter.open"), exact: true })).toBeVisible();
  });

  test("fits a 360 px phone with the bell and a large count", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await mockApi(page, { "GET /me/notifications": () => list(120) });
    await page.goto(`${HARNESS}?screen=notifications`);
    await hydrated(page);
    await expect(page.getByRole("link", { name: t("notificationCenter.openUnread", { count: 120 }) })).toContainText("99+");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  });
});
