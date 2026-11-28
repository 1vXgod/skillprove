import type { MessageKey } from "@skillprove/shared/i18n";
/** Icon names; the shell maps them to components, so this module stays free of JSX. */
export type NavIcon = "home" | "user" | "passport" | "assessments" | "account" | "candidates" | "jobs" | "designSystem";

export interface NavItem {
  label: MessageKey;
  icon: NavIcon;
  /** No href: the section is not built yet, and is shown as such rather than linked. */
  href?: string;
}

export interface NavSection {
  /** Shown above the section's items. The first section has none. */
  heading?: MessageKey;
  items: NavItem[];
}

/** The tabs under the single Profile sidebar entry, in order. */
export const PROFILE_TABS = [
  { key: "profile", href: "/profile", label: "nav.profile" },
  { key: "privacy", href: "/profile/privacy", label: "nav.privacy" },
  // Short, so all three tabs fit a phone; the page keeps the full title.
  { key: "account", href: "/profile/account", label: "nav.accountTab" },
] as const satisfies readonly { key: string; href: string; label: MessageKey }[];
export type ProfileTabKey = (typeof PROFILE_TABS)[number]["key"];

/** The tab for a path: the longest matching href wins, so /profile/privacy is not "profile". */
export function profileTabFor(pathname: string): ProfileTabKey {
  const match = [...PROFILE_TABS].reverse().find((tab) => isNavActive(pathname, tab.href));
  return match?.key ?? "profile";
}

/**
 * Whether a nav item is the current section. Sub-pages count, so the Profile tabs
 * (/profile/privacy, /profile/account) keep Profile highlighted.
 */
export function isNavActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * Candidate items first; company authoring only for company members, under its own heading, so
 * a candidate never meets "You are not a member of a company yet". This decides what is shown
 * only: the API checks membership and role on every request.
 */
export function navSections({ isCompanyMember, showDesignSystem }: { isCompanyMember: boolean; showDesignSystem: boolean }): NavSection[] {
  const sections: NavSection[] = [
    {
      items: [
        { label: "nav.home", icon: "home", href: "/home" },
        { label: "nav.profile", icon: "user", href: "/profile" },
        { label: "nav.skillPassport", icon: "passport", href: "/skill-passport" },
        // Browse and take: assessments a candidate can take (company authoring is under Company).
        { label: "nav.assessments", icon: "assessments", href: "/take" },
      ],
    },
  ];
  if (isCompanyMember) {
    sections.push({
      heading: "nav.company",
      items: [
        { label: "nav.assessments", icon: "assessments", href: "/assessments" },
        { label: "nav.candidates", icon: "candidates" },
        { label: "nav.jobs", icon: "jobs" },
      ],
    });
  }
  if (showDesignSystem) sections.push({ items: [{ label: "nav.designSystem", icon: "designSystem", href: "/design-system" }] });
  return sections;
}
