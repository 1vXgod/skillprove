"use client";

import { unreadBadge } from "@skillprove/shared";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useI18n } from "../../lib/i18n";
import { queryKeys, useApiClient } from "../../lib/use-api";
import { BellIcon } from "../icons";
import { isNavActive } from "../shell/nav";

/**
 * An icon button as a link. Not `buttonClasses`, whose size padding (px-4) left the 40px link 8px of
 * content and squashed the icon to a dot.
 */
const BELL =
  "relative inline-flex size-10 shrink-0 items-center justify-center rounded-md text-foreground transition-colors duration-150 ease-standard hover:bg-muted active:bg-muted aria-[current=page]:bg-muted";

/** Unread notifications are checked this often while a page is open, besides on focus. Push comes in Milestone 11. */
const REFRESH_MS = 60_000;

/**
 * The header's way to Notifications, with the unread count. If the count cannot be loaded the
 * bell still links there, without a number.
 */
export function NotificationBell() {
  const { t } = useI18n();
  const client = useApiClient();
  const pathname = usePathname();
  const count = useQuery({
    queryKey: queryKeys.notificationCount,
    queryFn: () => client.listNotifications({ limit: 1 }),
    select: (list) => list.unreadCount,
    retry: false,
    refetchInterval: REFRESH_MS,
  });
  const unread = count.data ?? 0;
  const badge = unreadBadge(unread);
  const label = badge ? t("notificationCenter.openUnread", { count: unread }) : t("notificationCenter.open");
  const active = isNavActive(pathname, "/notifications");
  return (
    <Link href="/notifications" aria-label={label} title={label} aria-current={active ? "page" : undefined} className={BELL}>
      <BellIcon size={20} className="shrink-0" />
      {badge && (
        <span aria-hidden="true" className="absolute right-0.5 top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 type-caption leading-none text-destructive-foreground">
          {badge}
        </span>
      )}
    </Link>
  );
}
