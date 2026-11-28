import { describe, expect, it } from "vitest";
import { companyCreateSchema, companyUpdateSchema } from "./company";
import { fieldErrors } from "./index";

const base = { name: "Tech Prishtina", slug: "tech-prishtina", expectedUpdatedAt: "2026-11-28T10:00:00.000Z" };

describe("company schemas", () => {
  it("creates with a name, defaulting the country to Kosovo and blanks to null", () => {
    expect(companyCreateSchema.parse({ name: "  Tech Prishtina ", description: "", websiteUrl: "" })).toEqual({ name: "Tech Prishtina", description: null, websiteUrl: null, countryCode: "XK" });
  });

  it("refuses a missing name and a website that is not http(s)", () => {
    const result = companyCreateSchema.safeParse({ name: " ", websiteUrl: "javascript:alert(1)" });
    expect(result.success).toBe(false);
    if (!result.success) expect(fieldErrors(result.error)).toMatchObject({ name: "required", websiteUrl: "invalidUrl" });
  });

  it("keeps the registration number to digits, removing spaces", () => {
    expect(companyUpdateSchema.parse({ ...base, registrationNumber: "811 234 567" }).registrationNumber).toBe("811234567");
    const letters = companyUpdateSchema.safeParse({ ...base, registrationNumber: "NUI-81" });
    expect(letters.success).toBe(false);
  });

  it("accepts only slugs the database accepts", () => {
    expect(companyUpdateSchema.parse({ ...base, slug: "Tech-Prishtina" }).slug).toBe("tech-prishtina");
    for (const bad of ["tech--prishtina", "-tech", "tech_prishtina", "shoqëria"]) {
      expect(companyUpdateSchema.safeParse({ ...base, slug: bad }).success, bad).toBe(false);
    }
  });

  it("never lets a client set the verification status", () => {
    const parsed = companyUpdateSchema.parse({ ...base, verificationStatus: "VERIFIED" } as never);
    expect(parsed).not.toHaveProperty("verificationStatus");
  });
});
