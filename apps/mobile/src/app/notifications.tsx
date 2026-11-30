import { Feather } from "@expo/vector-icons";
import { radius, spacing } from "@skillprove/shared/design";
import { formatDate } from "@skillprove/shared/i18n";
import type { Notification } from "@skillprove/validation";
import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import { QueryState } from "../components/query-state";
import { Screen } from "../components/shell/screen";
import { SignedInGate } from "../components/shell/signed-in-gate";
import { Alert, AppText, Button, Card, EmptyState, Separator } from "../components/ui";
import { mobileDestination } from "../lib/notifications";
import { errorMessage, queryKeys, useApiClient } from "../lib/use-api";
import { useI18n, useTheme } from "../theme/preferences-provider";

const PAGE_SIZE = 20;

export default function NotificationsScreen() {
  return (
    <Screen showBack>
      <SignedInGate>
        <NotificationsContent />
      </SignedInGate>
    </Screen>
  );
}

/**
 * The signed-in user's notifications, newest first (Milestone 10, slice 5). Tapping one marks it
 * read and opens its screen; one with no screen can be marked read on its own.
 */
function NotificationsContent() {
  const { t } = useI18n();
  const client = useApiClient();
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
    const destination = mobileDestination(notification.target);
    if (!destination) return;
    // Opening matters more than the read mark, so a failed mark does not block it.
    if (!notification.readAt) markOne.mutate(notification.id);
    router.push(destination);
  }

  const header = (
    <View style={styles.gap}>
      <AppText variant="h1" accessibilityRole="header">
        {t("notificationCenter.title")}
      </AppText>
      <AppText tone="mutedForeground">{t("notificationCenter.description")}</AppText>
    </View>
  );
  if (!list.isSuccess) return <QueryState query={list} skeleton={[64, 64, 64]} header={header} />;

  const items = list.data.pages.flatMap((page) => page.items);
  const unreadCount = list.data.pages[0]?.unreadCount ?? 0;
  const failure = markAll.error ?? markOne.error;
  return (
    <View style={styles.gap}>
      {header}
      {failure && <Alert tone="error" message={errorMessage(t, failure)} />}
      {items.length === 0 ? (
        <EmptyState icon="bell" title={t("notificationCenter.empty")} description={t("notificationCenter.emptyBody")} />
      ) : (
        <>
          {unreadCount > 0 && <Button label={t("notificationCenter.markAllRead")} variant="outline" loading={markAll.isPending} onPress={() => markAll.mutate()} />}
          <Card style={styles.list}>
            {items.map((notification, index) => (
              <View key={notification.id}>
                {index > 0 && <Separator />}
                <NotificationRow
                  notification={notification}
                  onOpen={() => open(notification)}
                  onMarkRead={() => markOne.mutate(notification.id)}
                  marking={markOne.isPending && markOne.variables === notification.id}
                />
              </View>
            ))}
          </Card>
          {list.hasNextPage && <Button label={t("notificationCenter.loadMore")} variant="outline" loading={list.isFetchingNextPage} onPress={() => void list.fetchNextPage()} />}
        </>
      )}
    </View>
  );
}

function NotificationRow({ notification, onOpen, onMarkRead, marking }: { notification: Notification; onOpen: () => void; onMarkRead: () => void; marking: boolean }) {
  const { t, locale } = useI18n();
  const { colors } = useTheme();
  const unread = notification.readAt === null;
  const text = notification.message ? t(`notifications.${notification.message}`) : t("notifications.generic");
  const date = formatDate(locale, new Date(notification.createdAt));
  const hasScreen = mobileDestination(notification.target) !== null;
  const body = (
    <>
      {/* A dot marks unread rows, besides the bolder text and the spoken label. */}
      <View style={[styles.dot, { backgroundColor: unread ? colors.primary : "transparent" }]} />
      <View style={styles.flex}>
        <AppText variant={unread ? "label" : "body"}>{text}</AppText>
        <AppText variant="caption" tone="mutedForeground">
          {date}
        </AppText>
      </View>
    </>
  );

  if (hasScreen) {
    return (
      <Pressable accessibilityRole="button" accessibilityLabel={`${unread ? `${t("notificationCenter.unread")}. ` : ""}${text}. ${date}`} onPress={onOpen}>
        {({ pressed }) => (
          <View style={[styles.row, pressed && { backgroundColor: colors.muted }]}>
            {body}
            <Feather name="chevron-right" size={18} color={colors.mutedForeground} />
          </View>
        )}
      </Pressable>
    );
  }
  return (
    <View style={styles.row}>
      {body}
      {unread && <Button label={t("notificationCenter.markRead")} variant="ghost" size="sm" loading={marking} onPress={onMarkRead} />}
    </View>
  );
}

const styles = StyleSheet.create({
  gap: { gap: spacing[4] },
  list: { padding: 0, gap: 0, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: spacing[3], paddingHorizontal: spacing[4], paddingVertical: spacing[3], minHeight: spacing[12] },
  dot: { width: spacing[2], height: spacing[2], borderRadius: radius.full },
  flex: { flex: 1, gap: spacing[1] },
});
