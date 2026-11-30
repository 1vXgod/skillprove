import { Feather } from "@expo/vector-icons";
import { controlHeights, radius } from "@skillprove/shared/design";
import { router } from "expo-router";
import { Pressable, StyleSheet } from "react-native";
import { useI18n, useTheme } from "../../theme/preferences-provider";
import { LiquidGlass } from "../ui";

/**
 * The header's way to Profile, on every tab screen: Profile is a pushed screen, not a tab, so the
 * tab bar stays at five. Settings is reached from Profile. Regular Liquid Glass on iOS 26 and
 * later, the solid surface elsewhere and with Reduce Transparency or Increase Contrast. 44pt.
 */
export function ProfileButton() {
  const { t } = useI18n();
  const { colors } = useTheme();
  return (
    <LiquidGlass interactive style={styles.glass}>
      <Pressable accessibilityRole="button" accessibilityLabel={t("shell.openProfile")} onPress={() => router.push("/profile")} style={styles.press}>
        <Feather name="user" size={20} color={colors.foreground} />
      </Pressable>
    </LiquidGlass>
  );
}

const styles = StyleSheet.create({
  glass: { width: controlHeights.touch, height: controlHeights.touch, borderRadius: radius.full },
  press: { flex: 1, alignItems: "center", justifyContent: "center" },
});
