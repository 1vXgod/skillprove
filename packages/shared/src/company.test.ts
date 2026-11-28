import { describe, expect, it } from "vitest";
import { COMPANY_LIMITS, COMPANY_SLUG_PATTERN, companySlugBase } from "./company";

describe("companySlugBase", () => {
  it("drops Albanian marks and joins words with hyphens", () => {
    expect(companySlugBase("Shoqëria Çeliku SH.P.K.")).toBe("shoqeria-celiku-sh-p-k");
    expect(companySlugBase("  Tech   Prishtina  ")).toBe("tech-prishtina");
  });

  it("always returns a slug the database accepts, leaving room for a suffix", () => {
    for (const name of ["Ëë", "!!!", "A".repeat(200), "Kompania — Më e Mira 2026"]) {
      const slug = companySlugBase(name);
      expect(slug).toMatch(COMPANY_SLUG_PATTERN);
      expect(slug.length).toBeLessThanOrEqual(COMPANY_LIMITS.slugMax - 4);
    }
    expect(companySlugBase("!!!")).toBe("company");
  });
});
