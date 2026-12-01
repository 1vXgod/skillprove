import type { MessageKey } from "@skillprove/shared/i18n";
import type { SFSymbolIcon } from "expo-router/native-tabs";

/** An SF Symbol name, checked by the compiler. */
type SFSymbolName = Extract<SFSymbolIcon["sf"], string>;

/** Route names inside app/(tabs), in tab bar order. */
export type TabName = "index" | "jobs" | "skills" | "profile" | "company";

export interface TabSpec {
  name: TabName;
  label: MessageKey;
  /** A Feather icon name, for today's tab bar (Android and iOS before 26). */
  icon: "home" | "briefcase" | "award" | "user" | "users";
  /** An SF Symbol, plain and selected, for the native tab bar on iOS 26 and later. */
  sf: { default: SFSymbolName; selected: SFSymbolName };
  /** Hidden tabs keep their route but get no button. */
  visible: boolean;
}

/** iOS puts any tab after the fifth into an automatic "More" tab, so there are never more than five. */
export const MAX_TABS = 5;

/**
 * The bottom tabs (Milestone 11a): Home, Jobs, Skills (the Skill Passport and taking assessments),
 * Profile, and Company for company members. Settings opens from Profile. Company shows only for
 * members; this only decides what is shown, and the API still checks membership on every request.
 */
export function tabsFor({ isCompanyMember }: { isCompanyMember: boolean }): TabSpec[] {
  return [
    { name: "index", label: "nav.home", icon: "home", sf: { default: "house", selected: "house.fill" }, visible: true },
    { name: "jobs", label: "nav.jobs", icon: "briefcase", sf: { default: "briefcase", selected: "briefcase.fill" }, visible: true },
    { name: "skills", label: "nav.skills", icon: "award", sf: { default: "rosette", selected: "rosette" }, visible: true },
    { name: "profile", label: "nav.profile", icon: "user", sf: { default: "person.crop.circle", selected: "person.crop.circle.fill" }, visible: true },
    { name: "company", label: "nav.company", icon: "users", sf: { default: "person.2", selected: "person.2.fill" }, visible: isCompanyMember },
  ];
}

/** The two views of the Skills tab. */
export type SkillsView = "passport" | "take";

/** The view a `?view=` parameter asks for; anything else opens the Passport. */
export const skillsView = (param: string | undefined): SkillsView => (param === "take" ? "take" : "passport");
