import { describe, expect, it } from "vitest";
import { COMPANY_LIMITS, COMPANY_SLUG_PATTERN, companySlugBase, isCompanyDomainEmail } from "./company";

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

describe("isCompanyDomainEmail", () => {
  it("accepts the website's domain and its subdomains, either way round", () => {
    expect(isCompanyDomainEmail("hr@example.com", "https://www.example.com")).toBe(true);
    expect(isCompanyDomainEmail("HR@Mail.Example.com", "https://example.com/about")).toBe(true);
    expect(isCompanyDomainEmail("hr@example.com", "https://jobs.example.com")).toBe(true);
  });

  it("refuses other domains, look-alikes and free providers", () => {
    expect(isCompanyDomainEmail("hr@other.com", "https://example.com")).toBe(false);
    expect(isCompanyDomainEmail("hr@notexample.com", "https://example.com")).toBe(false);
    expect(isCompanyDomainEmail("boss@gmail.com", "https://gmail.com")).toBe(false);
    expect(isCompanyDomainEmail("no-at-sign", "https://example.com")).toBe(false);
    expect(isCompanyDomainEmail("hr@example.com", "not a url")).toBe(false);
  });
});
