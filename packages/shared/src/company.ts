/** Limits for company profiles, shared by validation, the API and the forms. */
export const COMPANY_LIMITS = {
  nameMax: 120,
  descriptionMax: 2000,
  legalNameMax: 200,
  /** Kosovo business numbers (NUI) are digits; the length is left loose and checked by hand at verification. */
  registrationNumberMax: 20,
  slugMax: 60,
  /** Companies one user may create per 24 hours. */
  createPerDay: 3,
} as const;

/** The format the database requires: lowercase words joined by single hyphens. */
export const COMPANY_SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/**
 * A slug from a company name: Albanian letters lose their marks ("ë" → "e", "ç" → "c"), anything
 * else becomes a hyphen. The repository adds "-2", "-3" … when the slug is taken.
 */
export function companySlugBase(name: string): string {
  const slug = name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, COMPANY_LIMITS.slugMax - 4)
    .replace(/-+$/g, "");
  return slug || "company";
}
