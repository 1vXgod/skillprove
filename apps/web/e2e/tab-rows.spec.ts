// Regression: tab rows showed a small vertical scrollbar with arrows, because a 1 px overlap made them scroll.
import { expect, test, type Page } from "@playwright/test";

const COMPANY = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const SKILL = "11111111-1111-4111-8111-111111111111";
const ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const NOW = "2026-11-05T10:00:00.000Z";
const cors = { "access-control-allow-origin": "http://localhost:3100", "access-control-allow-headers": "Authorization, Content-Type, Accept, Idempotency-Key" };
const me = { id: "11111111-2222-4333-8444-555555555555", email: "arta@example.com", status: "ACTIVE", locale: "sq", hasCandidateProfile: true, isPlatformAdmin: false, companies: [{ companyId: COMPANY, role: "OWNER" }] };
const detail = {
  id: ID, companyId: COMPANY, creationSource: "HUMAN", title: "Bazat e SQL", description: null, instructions: "Përgjigju.", language: "sq", difficulty: "INTERMEDIATE", assessmentType: "KNOWLEDGE", durationMinutes: 20,
  version: { id: "ffffffff-ffff-4fff-8fff-ffffffffffff", version: 1, status: "DRAFT", publishedAt: null, createdAt: NOW, updatedAt: NOW },
  hasOpenDraft: true, hasPublishedVersion: false, skills: [{ skillId: SKILL, name: "SQL", weight: 100 }],
  questions: [{ id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd", position: 1, kind: "multiple_choice", skillId: SKILL, difficulty: "BEGINNER", prompt: "Cila komandë lexon?", choices: [{ id: "A", text: "SELECT" }, { id: "B", text: "INSERT" }], correctChoiceId: "A", explanation: "SELECT lexon.", estimatedMinutes: 2 }],
  rubric: { id: "99999999-9999-4999-8999-999999999999", version: 1, published: false, criteria: [{ id: "88888888-8888-4888-8888-888888888888", key: "sql", title: "SQL", description: "Saktësia.", maxScore: 10, weight: 100, scoringGuidance: "Automatik.", skillId: SKILL }] },
  aiJobId: null, publishIssues: [],
};

async function mock(page: Page) {
  await page.route("http://localhost:4100/api/v1/**", (r) => {
    if (r.request().method() === "OPTIONS") return r.fulfill({ status: 204, headers: cors });
    const path = new URL(r.request().url()).pathname.replace("/api/v1", "");
    const data = path === "/me" ? me : path === "/skills" ? { items: [], nextCursor: null } : path.endsWith("/versions") ? { items: [detail.version] } : detail;
    return r.fulfill({ headers: cors, json: { success: true, data } });
  });
}

/** No vertical scrolling and no visible scrollbar in a tab row. */
async function checkRow(page: Page, selector: string) {
  const row = page.locator(selector).first();
  const m = await row.evaluate((el) => ({ sh: el.scrollHeight, ch: el.clientHeight, oy: getComputedStyle(el).overflowY, sw: getComputedStyle(el).scrollbarWidth, overflowsX: el.scrollWidth > el.clientWidth }));
  expect(m.sh, "no vertical overflow").toBeLessThanOrEqual(m.ch);
  expect(m.oy).toBe("hidden");
  expect(m.sw).toBe("none");
  return m.overflowsX;
}

for (const theme of ["light", "dark"]) {
  for (const width of [1280, 768, 360]) {
    test(`tab rows ${theme} ${width}`, async ({ page }) => {
      await page.context().addCookies([{ name: "sp-theme", value: theme, url: "http://localhost:3100" }]);
      await page.setViewportSize({ width, height: 800 });
      await mock(page);

      await page.goto("/design-system/candidate?screen=account");
      await page.getByRole("navigation", { name: "Seksionet e profilit" }).waitFor();
      await checkRow(page, 'nav[aria-label="Seksionet e profilit"] ul');

      await page.goto(`/design-system/assessments?screen=editor&id=${ID}`);
      await page.getByRole("tablist").waitFor();
      const overflows = await checkRow(page, '[role="tablist"]');
      // Keyboard focus: the ring is drawn inside the tab, so the row cannot clip it.
      const tab = page.getByRole("tab", { selected: true });
      await tab.focus();
      await page.keyboard.press("ArrowRight");
      const focused = page.getByRole("tab", { selected: true });
      await expect(focused).toBeFocused();
      const ring = await focused.evaluate((el) => ({ style: getComputedStyle(el).outlineStyle, offset: parseFloat(getComputedStyle(el).outlineOffset) }));
      expect(ring.style).not.toBe("none");
      expect(ring.offset).toBeLessThan(0);
      if (width === 360) {
        expect(overflows, "five editor tabs overflow a phone").toBe(true);
        // Still scrollable sideways (keyboard focus scrolls the focused tab into view).
        await page.keyboard.press("End");
        const scrolled = await page.locator('[role="tablist"]').evaluate((el) => el.scrollLeft);
        expect(scrolled).toBeGreaterThan(0);
      }
    });
  }
}
