"use client";

import { formatDate } from "@skillprove/shared/i18n";
import type { Notification } from "@skillprove/validation";
import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { rememberCompany } from "../../lib/company";
import { cn } from "../../lib/cn";
import { useI18n } from "../../lib/i18n";
import { webDestination } from "../../lib/notifications";
import { errorMessage, queryKeys, useApiClient } from "../../lib/use-api";
import { BellIcon, ChevronRightIcon } from "../icons";
import { Alert, Button, Card, EmptyState, Separator, Skeleton } from "../ui";

const PAGE_SIZE = 20;

/**
 * The signed-in user's notifications, newest first (Milestone 10, slice 5). Opening one marks it
 * read and goes to its page, switching to its company first; one with no page on the website can
 * be marked read on its own.
 */
export function NotificationList() {
  const { t } = useI18n();
  const client = useApiClient();
  const router = useRouter();
  const queryClient = useQueryClient();
  const list = useInfiniteQuery({
    queryKey: queryKeys.notificationList,
    queryFn: ({ pageParam }) => client.listNotifications({ cursor: pageParam, limit: PAGE_SIZE }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    retry: false,
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.notifications });
  const markOne = useMutation({ mutationFn: (id: string) => client.markNotificationRead(id), onSettled: refresh });
  const markAll = useMutation({ mutationFn: () => client.markAllNotificationsRead(), onSettled: refresh });

  function open(notification: Notification) {
    const destination = webDestination(notification.target);
    if (!destination) return;
    // Opening matters more than the read mark, so a failed mark does not block it.
    if (!notification.readAt) markOne.mutate(notification.id);
    if (destination.companyId) rememberCompany(destination.companyId);
    router.push(destination.href);
  }

  if (list.isPending) {
    return (
      <div aria-busy="true" aria-label={t("common.loading")} className="flex flex-col gap-3">
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-16 w-full" />
      </div>
    );
  }
  if (list.isError) {
    return (
      <Alert tone="error" title={t("errors.loadFailed")}>
        <div className="flex flex-col items-start gap-2">
          {errorMessage(t, list.error)}
          <Button size="sm" variant="outline" onClick={() => void list.refetch()}>
            {t("common.tryAgain")}
          </Button>
        </div>
      </Alert>
    );
  }

  const items = list.data.pages.flatMap((page) => page.items);
  const unreadCount = list.data.pages[0]?.unreadCount ?? 0;
  if (items.length === 0) return <EmptyState icon={<BellIcon size={20} />} title={t("notificationCenter.empty")} description={t("notificationCenter.emptyBody")} />;

  const failure = markAll.error ?? markOne.error;
  return (
    <div className="flex flex-col gap-4">
      {failure && <Alert tone="error">{errorMessage(t, failure)}</Alert>}
      {unreadCount > 0 && (
        <div className="flex justify-end">
          <Button variant="outline" size="sm" loading={markAll.isPending} onClick={() => markAll.mutate()}>
            {t("notificationCenter.markAllRead")}
          </Button>
        </div>
      )}
      <Card>
        <ul>
          {items.map((notification, index) => (
            <li key={notification.id}>
              {index > 0 && <Separator />}
              <NotificationRow
                notification={notification}
                onOpen={() => open(notification)}
                onMarkRead={() => markOne.mutate(notification.id)}
                marking={markOne.isPending && markOne.variables === notification.id}
              />
            </li>
          ))}
        </ul>
      </Card>
      {list.hasNextPage && (
        <div className="flex justify-center">
          <Button variant="outline" loading={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
            {t("notificationCenter.loadMore")}
          </Button>
        </div>
      )}
    </div>
  );
}

function NotificationRow({ notification, onOpen, onMarkRead, marking }: { notification: Notification; onOpen: () => void; onMarkRead: () => void; marking: boolean }) {
  const { t, locale } = useI18n();
  const unread = notification.readAt === null;
  const text = notification.message ? t(`notifications.${notification.message}`) : t("notifications.generic");
  const destination = webDestination(notification.target);
  const body = (
    <>
      {/* A dot marks unread rows, besides the bolder text and the screen-reader label. */}
      <span aria-hidden="true" className={cn("mt-2 size-2 shrink-0 rounded-full", unread ? "bg-primary" : "bg-transparent")} />
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        {unread && <span className="sr-only">{t("notificationCenter.unread")}</span>}
        <span className={cn("type-body break-words text-foreground", unread && "font-semibold")}>{text}</span>
        <span className="type-caption text-muted-foreground">{formatDate(locale, new Date(notification.createdAt))}</span>
        {notification.target?.kind === "myApplication" && <span className="type-caption text-muted-foreground">{t("notificationCenter.seeInApp")}</span>}
      </span>
    </>
  );

  if (destination) {
    return (
      <button type="button" onClick={onOpen} className="flex w-full items-start gap-3 px-5 py-4 text-left transition-colors duration-150 hover:bg-muted/60 sm:px-6">
        {body}
        <ChevronRightIcon size={18} className="mt-1 shrink-0 text-muted-foreground" />
      </button>
    );
  }
  return (
    <div className="flex items-start gap-3 px-5 py-4 sm:px-6">
      {body}
      {unread && (
        <Button variant="ghost" size="sm" loading={marking} onClick={onMarkRead}>
          {t("notificationCenter.markRead")}
        </Button>
      )}
    </div>
  );
}
