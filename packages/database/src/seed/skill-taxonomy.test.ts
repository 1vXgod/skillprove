import { foldSearchText } from "@skillprove/shared";
import { describe, expect, it } from "vitest";
import { searchAliases } from "./skill-taxonomy";
import { SKILL_CATEGORIES, SKILLS } from "./skill-taxonomy-data";

/** The 35 slugs seeded before 2026-11-29. Verified scores point at them, so they never change. */
const ORIGINAL_SLUGS = [
  "javascript", "typescript", "react", "nextjs", "html-css", "nodejs", "python", "java", "csharp", "php",
  "react-native", "flutter", "swift", "kotlin", "sql", "data-analysis", "machine-learning", "docker", "aws", "linux",
  "software-testing", "ui-design", "ux-design", "graphic-design", "digital-marketing", "seo", "content-writing",
  "project-management", "sales", "customer-support", "accounting", "financial-analysis", "english-language",
  "albanian-language", "business-writing",
];
const ORIGINAL_CATEGORIES = [
  "technology", "software-development", "web-development", "mobile-development", "data", "infrastructure",
  "quality-assurance", "design", "marketing", "business", "finance", "communication",
];

describe("skill catalogue data", () => {
  it("keeps every original slug and category, in their original order", () => {
    expect(SKILLS.slice(0, ORIGINAL_SLUGS.length).map((s) => s.slug)).toEqual(ORIGINAL_SLUGS);
    // Category sort order is the array position, so new categories only go at the end.
    expect(SKILL_CATEGORIES.slice(0, ORIGINAL_CATEGORIES.length).map((c) => c.slug)).toEqual(ORIGINAL_CATEGORIES);
  });

  it("has about 120 skills with unique slugs, in known categories, named in both languages", () => {
    expect(SKILLS.length).toBeGreaterThanOrEqual(115);
    expect(new Set(SKILLS.map((s) => s.slug)).size).toBe(SKILLS.length);
    expect(new Set(SKILL_CATEGORIES.map((c) => c.slug)).size).toBe(SKILL_CATEGORIES.length);
    const categories = new Set(SKILL_CATEGORIES.map((c) => c.slug));
    for (const skill of SKILLS) {
      expect(categories.has(skill.category), skill.slug).toBe(true);
      expect(skill.name.sq.trim() && skill.name.en.trim(), skill.slug).toBeTruthy();
      expect(skill.slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    }
    // Every category is used, or is the parent of one that is.
    const used = new Set(SKILLS.map((s) => s.category));
    for (const c of SKILL_CATEGORIES) {
      if (!used.has(c.slug)) expect(SKILL_CATEGORIES.some((child) => child.parent === c.slug), c.slug).toBe(true);
    }
  });

  it("never gives two skills the same folded alias, since an alias resolves to one skill", () => {
    const owner = new Map<string, string>();
    for (const skill of SKILLS) {
      for (const { alias } of searchAliases(skill.name, skill.aliases ?? [])) {
        const key = foldSearchText(alias);
        expect(owner.get(key) ?? skill.slug, `${key}: ${owner.get(key)} and ${skill.slug}`).toBe(skill.slug);
        owner.set(key, skill.slug);
      }
    }
  });
});

describe("searchAliases", () => {
  it("adds names with Albanian marks, once, and leaves plain names out", () => {
    expect(searchAliases({ sq: "Analizë e të dhënave", en: "Data analysis" }, ["Analizë të dhënash"])).toEqual([
      { alias: "Analizë të dhënash", locale: null },
      { alias: "Analizë e të dhënave", locale: "sq" },
    ]);
    expect(searchAliases({ sq: "Python", en: "Python" }, ["Py"])).toEqual([{ alias: "Py", locale: null }]);
    expect(searchAliases({ sq: "Përkthim", en: "Translation" }, ["perkthim"])).toEqual([{ alias: "perkthim", locale: null }]);
  });
});
