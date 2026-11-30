import { useAuth } from "@clerk/expo";
import { Feather } from "@expo/vector-icons";
import { fontFamilies } from "@skillprove/shared/design";
import { useQuery } from "@tanstack/react-query";
import { Redirect } from "expo-router";
import { Tabs } from "expo-router/js-tabs";
import { NativeTabs } from "expo-router/native-tabs";
import { StyleSheet, View } from "react-native";
import { Spinner } from "../../components/ui";
import { clerkPublishableKey } from "../../lib/auth-config";
import { tabBarKind } from "../../lib/glass";
import { tabsFor, type TabSpec } from "../../lib/tabs";
import { queryKeys, useApiClient } from "../../lib/use-api";
import { GLASS_SUPPORT } from "../../lib/use-glass";
import { usePreferences } from "../../theme/preferences-provider";
import { textStyle } from "../../theme/styles";

/** Native tabs with Liquid Glass on iOS 26 and later, today's tab bar elsewhere. Fixed for the session. */
const TAB_BAR = tabBarKind(GLASS_SUPPORT);

/**
 * The signed-in app: a bottom tab bar over the main screens. Detail screens (an attempt, profile
 * editing, settings) are pushed on top from the root stack, so the tab bar is out of the way there.
 * Signed out, or without sign-in configured, the welcome screen shows instead.
 */
export default function TabsLayout() {
  if (!clerkPublishableKey) return <Redirect href="/welcome" />;
  return <SignedInTabs />;
}

function Loading() {
  const { colors } = usePreferences();
  return (
    <View style={[styles.loading, { backgroundColor: colors.background }]}>
      <Spinner />
    </View>
  );
}

function SignedInTabs() {
  const { isLoaded, isSignedIn } = useAuth();
  if (!isLoaded) return <Loading />;
  if (!isSignedIn) return <Redirect href="/welcome" />;
  return <TabBar />;
}

/**
 * The tab list is decided once, from the first answer of `/me`: native tabs rebuild themselves
 * (and return to Home) whenever a tab is hidden or shown, so the Company tab must not appear a
 * moment after launch. Offline the request waits, so the tabs open without Company rather than
 * keep a spinner up. After that the list changes only when the user joins or leaves a company.
 * Membership decides only what is shown; the API checks it on every request.
 */
function TabBar() {
  const client = useApiClient();
  const me = useQuery({ queryKey: queryKeys.me, queryFn: client.getCurrentUser, retry: false });
  if (me.isPending && me.fetchStatus === "fetching") return <Loading />;
  const tabs = tabsFor({ isCompanyMember: (me.data?.companies.length ?? 0) > 0 });
  return TAB_BAR === "native" ? <NativeTabBar tabs={tabs} /> : <ClassicTabBar tabs={tabs} />;
}

/**
 * iOS draws it, with Liquid Glass, in the system font. It stays full size while scrolling: we could
 * not make it shrink in Expo Go. iOS shrinks the bar only when it knows which scroll view to watch;
 * the one way to tell it in react-native-screens 4.30 (`ScrollViewMarker`) is left out of Expo Go,
 * and without it the bar did not shrink in any test on an iPhone (2026-11-30), not even for a bare
 * ScrollView. A development build made with RNS_GAMMA_ENABLED=1 could wrap tab scroll views in the
 * marker; see docs/design-system.md, "Liquid Glass (iOS)".
 */
function NativeTabBar({ tabs }: { tabs: TabSpec[] }) {
  const { t, colors } = usePreferences();
  return (
    <NativeTabs tintColor={colors.primary} minimizeBehavior="never">
      {tabs.map((tab) => (
        <NativeTabs.Trigger key={tab.name} name={tab.name} hidden={!tab.visible}>
          <NativeTabs.Trigger.Icon sf={tab.sf} />
          <NativeTabs.Trigger.Label>{t(tab.label)}</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
      ))}
    </NativeTabs>
  );
}

/** Today's tab bar, unchanged, for Android and iOS before 26. */
function ClassicTabBar({ tabs }: { tabs: TabSpec[] }) {
  const { t, colors } = usePreferences();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.mutedForeground,
        tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.border },
        tabBarLabelStyle: { ...textStyle("caption"), fontFamily: fontFamilies.native.sans[500] },
        sceneStyle: { backgroundColor: colors.background },
      }}
    >
      {tabs.map((tab) => (
        <Tabs.Screen
          key={tab.name}
          name={tab.name}
          options={{
            title: t(tab.label),
            href: tab.visible ? undefined : null,
            tabBarIcon: ({ color, size }) => <Feather name={tab.icon} color={color as string} size={size - 2} />,
          }}
        />
      ))}
    </Tabs>
  );
}

const styles = StyleSheet.create({
  loading: { flex: 1, alignItems: "center", justifyContent: "center" },
});
