"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useI18n } from "../../lib/i18n";
import { LockIcon, SettingsIcon, UserIcon } from "../icons";
import { PROFILE_TABS, profileTabFor, type ProfileTabKey } from "../shell/nav";
import { TAB_ROW, tabItemClasses } from "../ui/tabs";

const ICONS = { profile: UserIcon, privacy: LockIcon, account: SettingsIcon } as const;

/**
 * Links that look like tabs: each section is its own page and URL, so this is navigation (with
 * aria-current), not an ARIA tablist. `current` is for the design-system harness, whose URL is
 * not a profile URL.
 */
export function ProfileTabs({ current }: { current?: ProfileTabKey }) {
  const { t } = useI18n();
  const pathname = usePathname();
  const active = current ?? profileTabFor(pathname);
  return (
    <nav aria-label={t("nav.profileSections")}>
      <ul className={TAB_ROW}>
        {PROFILE_TABS.map(({ key, href, label }) => {
          const selected = key === active;
          const Icon = ICONS[key];
          return (
            <li key={key} className="shrink-0">
              <Link
                href={href}
                aria-current={selected ? "page" : undefined}
                className={tabItemClasses(selected)}
              >
                <Icon size={16} />
                {t(label)}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
