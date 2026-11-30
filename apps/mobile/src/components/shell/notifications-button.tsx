import { useAuth } from "@clerk/expo";
import { Feather } from "@expo/vector-icons";
import { unreadBadge } from "@skillprove/shared";
import { controlHeights, radius, spacing } from "@skillprove/shared/design";
import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import { queryKeys, useApiClient } from "../../lib/use-api";
import { useI18n, useTheme } from "../../theme/preferences-provider";
import { AppText, LiquidGlass } from "../ui";

/** Unread notifications are checked this often while the app is open. Push comes in Milestone 11. */
const REFRESH_MS = 60_000;

/**
 * The header's way to Notifications on every tab screen, with the unread count. Tab screens are
 * only shown signed in (inside ClerkProvider). If the count cannot be loaded the bell still opens
 * the list, without a number. 44pt, glass like the Profile button.
 */
export function NotificationsButton() {
  const { t } = useI18n();
  const { colors } = useTheme();
  const { isSignedIn } = useAuth();
  const client = useApiClient();
  const count = useQuery({
    queryKey: queryKeys.notificationCount,
    queryFn: () => client.listNotifications({ limit: 1 }),
    select: (list) => list.unreadCount,
    enabled: isSignedIn === true,
    retry: false,
    refetchInterval: REFRESH_MS,
  });
  const unread = count.data ?? 0;
  const badge = unreadBadge(unread);
  return (
    <LiquidGlass interactive style={styles.glass}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={badge ? t("notificationCenter.openUnread", { count: unread }) : t("notificationCenter.open")}
        onPress={() => router.push("/notifications")}
        style={styles.press}
      >
        <Feather name="bell" size={20} color={colors.foreground} />
        {badge && (
          <View style={[styles.badge, { backgroundColor: colors.destructive }]} accessibilityElementsHidden importantForAccessibility="no">
            <AppText variant="caption" style={{ color: colors.destructiveForeground }} maxFontSizeMultiplier={1.2}>
              {badge}
            </AppText>
          </View>
        )}
      </Pressable>
    </LiquidGlass>
  );
}

const styles = StyleSheet.create({
  glass: { width: controlHeights.touch, height: controlHeights.touch, borderRadius: radius.full },
  press: { flex: 1, alignItems: "center", justifyContent: "center" },
  badge: {
    position: "absolute",
    top: spacing[0.5],
    right: spacing[0.5],
    minWidth: spacing[4],
    height: spacing[4],
    paddingHorizontal: spacing[1],
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
  },
});
