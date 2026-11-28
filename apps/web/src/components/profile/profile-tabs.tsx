"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "../../lib/cn";
import { useI18n } from "../../lib/i18n";
import { LockIcon, SettingsIcon, UserIcon } from "../icons";
import { PROFILE_TABS, profileTabFor, type ProfileTabKey } from "../shell/nav";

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
    <nav aria-label={t("nav.profileSections")} className="border-b border-border">
      <ul className="flex gap-1 overflow-x-auto">
        {PROFILE_TABS.map(({ key, href, label }) => {
          const selected = key === active;
          const Icon = ICONS[key];
          return (
            <li key={key} className="shrink-0">
              <Link
                href={href}
                aria-current={selected ? "page" : undefined}
                className={cn(
                  "-mb-px inline-flex h-11 items-center gap-2 border-b-2 px-3 type-label transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-ring",
                  selected ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
                )}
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
