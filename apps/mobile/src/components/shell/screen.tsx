import { breakpoints, controlHeights, layout, spacing } from "@skillprove/shared/design";
import { LOCALES } from "@skillprove/shared/i18n";
import { router } from "expo-router";
import type { ReactNode } from "react";
import { KeyboardAvoidingView, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { TAB_BAR_KIND } from "../../lib/use-glass";
import { usePreferences } from "../../theme/preferences-provider";
import { AppText, IconButton, Logo } from "../ui";
import { ProfileButton } from "./profile-button";

function AppHeader({ showBack, settings, profile }: { showBack: boolean; settings: boolean; profile: boolean }) {
  const { t, locale, setLocale, colors } = usePreferences();
  const nextLocale = LOCALES.find((l) => l !== locale) ?? locale;
  return (
    <View style={[styles.header, { borderColor: colors.border, backgroundColor: colors.surface }]}>
      {showBack ? (
        <IconButton label={t("shell.back")} icon="arrow-left" onPress={() => router.back()} />
      ) : (
        <View style={styles.brand}>
          <Logo size="sm" />
        </View>
      )}
      <View style={styles.actions}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${t("language.label")}: ${t(`language.${locale}`)}`}
          accessibilityHint={t(`language.${nextLocale}`)}
          onPress={() => setLocale(nextLocale)}
          style={styles.locale}
        >
          <AppText variant="label" tone="mutedForeground">
            {locale.toUpperCase()}
          </AppText>
        </Pressable>
        {profile && <ProfileButton />}
        {settings && <IconButton label={t("nav.account")} icon="settings" onPress={() => router.push("/settings")} />}
      </View>
    </View>
  );
}

/**
 * Every screen's frame: safe areas, the app header, keyboard avoidance and a scrolling body
 * capped at a readable width on tablets. Tab screens show the logo; pushed screens a back button.
 *
 * - `tab`: a tab's own screen. Adds the Profile button to the header.
 * - `settings`: adds the gear that opens Settings (on Profile).
 * - `footer`: stays fixed below the scrolling body, above the keyboard, such as a save bar.
 * - `refresh`: adds pull to refresh.
 *
 * With the native iOS tab bar, iOS looks for a tab's scroll view by following each view's first
 * child; it needs it for shrinking the tab bar on scroll and for scrolling to the top when the tab
 * is tapped again. So on those tab screens the scrolling body comes first and `column-reverse`
 * still draws the header on top. A body that fits on screen does not bounce, so the bar could only
 * shrink where the screen really scrolls (pull to refresh needs the bounce, so it keeps it). In Expo
 * Go on the iPhone the bar does not shrink yet. Elsewhere nothing changes.
 */
export function Screen({
  children,
  showBack = false,
  settings = false,
  tab = false,
  footer,
  refresh,
}: {
  children: ReactNode;
  showBack?: boolean;
  settings?: boolean;
  tab?: boolean;
  footer?: ReactNode;
  refresh?: { refreshing: boolean; onRefresh: () => void };
}) {
  const { colors } = usePreferences();
  const nativeTab = tab && TAB_BAR_KIND === "native";
  const header = <AppHeader showBack={showBack} settings={settings} profile={tab} />;
  const body = (
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={[styles.flex, { backgroundColor: colors.background }]}>
      <ScrollView
        contentContainerStyle={styles.body}
        keyboardShouldPersistTaps="handled"
        alwaysBounceVertical={nativeTab && !refresh ? false : undefined}
        refreshControl={refresh ? <RefreshControl refreshing={refresh.refreshing} onRefresh={refresh.onRefresh} tintColor={colors.primary} colors={[colors.primary]} /> : undefined}
      >
        <SafeAreaView edges={["bottom"]} style={styles.column}>
          {children}
        </SafeAreaView>
      </ScrollView>
      {footer && (
        <SafeAreaView edges={["bottom"]} style={[styles.footer, { borderColor: colors.border, backgroundColor: colors.surface }]}>
          <View style={styles.column}>{footer}</View>
        </SafeAreaView>
      )}
    </KeyboardAvoidingView>
  );
  return (
    <SafeAreaView edges={["top", "left", "right"]} style={[styles.flex, nativeTab && styles.scrollFirst, { backgroundColor: colors.surface }]}>
      {nativeTab ? body : header}
      {nativeTab ? header : body}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  scrollFirst: { flexDirection: "column-reverse" },
  header: {
    height: layout.headerHeight,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing[2],
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  brand: { flexDirection: "row", alignItems: "center", gap: spacing[2], paddingHorizontal: spacing[2] },
  actions: { flexDirection: "row", alignItems: "center", gap: spacing[1] },
  locale: { minWidth: controlHeights.touch, height: controlHeights.touch, alignItems: "center", justifyContent: "center" },
  body: { flexGrow: 1, paddingHorizontal: spacing[5], paddingVertical: spacing[6] },
  footer: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: spacing[5], paddingTop: spacing[3], paddingBottom: spacing[3] },
  column: { width: "100%", maxWidth: breakpoints.sm, alignSelf: "center", gap: spacing[4] },
});
