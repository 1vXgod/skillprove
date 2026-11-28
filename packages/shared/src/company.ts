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

/** Free email providers: an address there says nothing about the company, so it never counts as a company-domain email. */
export const FREE_EMAIL_DOMAINS = ["gmail.com", "googlemail.com", "yahoo.com", "hotmail.com", "outlook.com", "live.com", "msn.com", "icloud.com", "me.com", "aol.com", "proton.me", "protonmail.com", "gmx.com", "gmx.net", "mail.com", "yandex.com", "zoho.com"] as const;

/** `URL` exists in browsers, Node and Hermes, but not in every TypeScript lib setting. */
declare const URL: new (url: string) => { hostname: string };

/** The website's host without "www.", or null for an invalid URL. */
function websiteHost(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
}

/**
 * Whether an email is on the company's own domain: the same domain as the website, or one of
 * them a subdomain of the other ("hr@mail.example.com" for "https://www.example.com"). Free
 * providers never count. The team still checks by hand; this only catches obvious mismatches.
 */
export function isCompanyDomainEmail(email: string, websiteUrl: string): boolean {
  const domain = email.trim().toLowerCase().split("@")[1];
  const host = websiteHost(websiteUrl);
  if (!domain || !host) return false;
  if ((FREE_EMAIL_DOMAINS as readonly string[]).includes(domain)) return false;
  return domain === host || domain.endsWith(`.${host}`) || host.endsWith(`.${domain}`);
}
